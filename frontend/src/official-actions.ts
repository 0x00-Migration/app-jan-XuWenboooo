import { host, request, threadPath, type ModelState, type Parameters, type ThreadDetail } from './host'
import { checkPollCursor, type PollBatch } from './custom-chat-transport'

async function loadModel(args: { modelId: string }, signal: AbortSignal) {
  const result = await request<Awaited<ReturnType<typeof host.loadModel>>>('/models/load', 'POST', args, signal)
  if (result.state !== 'ready') throw new Error('Model did not reach ready state.')
  return { modelId: args.modelId, state: result.state }
}

async function chat(args: { threadId: string; message: string }, signal: AbortSignal, report: (value: string) => void) {
  const path = threadPath(args.threadId)
  const run = await request<{ generationId: string }>(path + '/chat?transport=poll', 'POST', { content: args.message }, signal)
  let cursor = 0
  let updates = 0
  const abort = () => { void host.stop(args.threadId).catch(() => {}) }
  signal.addEventListener('abort', abort, { once: true })
  try {
    for (;;) {
      signal.throwIfAborted()
      const batch = await request<PollBatch>(
        path + '/chat/' + encodeURIComponent(run.generationId) + '?cursor=' + cursor, 'GET', undefined, signal)
      checkPollCursor(batch, cursor)
      cursor = batch.cursor
      for (const frame of batch.events) {
        if (frame === '[DONE]') continue
        const event = JSON.parse(frame)
        if (event.error) throw new Error(event.error.message)
        if (event.choices?.[0]?.delta?.content) updates++
      }
      if (updates) report(`Received ${updates} local model updates`)
      if (batch.done || batch.events.includes('[DONE]')) break
    }
    const saved = (await host.thread(args.threadId)).messages.find(item => item.id === run.generationId)
    if (saved?.status !== 'completed') throw new Error('Local generation did not complete.')
    return { threadId: args.threadId, response: saved.content, updates }
  } finally {
    if (signal.aborted) abort()
    signal.removeEventListener('abort', abort)
  }
}

export async function registerOfficialActions() {
  const moduleId = ['acde', 'actions'].join(':')
  const { actions } = await import(/* @vite-ignore */ moduleId)
  if (typeof actions?.handle !== 'function') throw new Error('The desktop does not expose actions.handle.')
  const handlers = {
    list_models: async (_args: object, call: { signal: AbortSignal }) => {
      const { models } = await request<ModelState>('/models', 'GET', undefined, call.signal)
      return { models: models.map(({ id, name, loaded }) => ({ modelId: id, name, loaded })) }
    },
    load_model: (args: { modelId: string }, call: { signal: AbortSignal }) => loadModel(args, call.signal),
    create_conversation: (args: { title: string }, call: { signal: AbortSignal }) =>
      request<ThreadDetail>('/threads', 'POST', args, call.signal).then(t => ({ threadId: t.id, title: t.title })),
    rename_conversation: (args: { threadId: string; title: string }, call: { signal: AbortSignal }) =>
      request<ThreadDetail>(threadPath(args.threadId), 'PATCH', { title: args.title }, call.signal).then(t => ({ threadId: t.id, title: t.title })),
    delete_conversation: async (args: { threadId: string }, call: { signal: AbortSignal }) => {
      await request<void>(threadPath(args.threadId), 'DELETE', undefined, call.signal)
      return { threadId: args.threadId, deleted: true }
    },
    read_conversation: async (args: { threadId: string }, call: { signal: AbortSignal }) => {
      const [thread, parameters] = await Promise.all([
        request<ThreadDetail>(threadPath(args.threadId), 'GET', undefined, call.signal),
        request<Parameters>('/settings', 'GET', undefined, call.signal),
      ])
      return {
        threadId: thread.id,
        title: thread.title,
        messages: thread.messages.map(({ role, content }) => ({ role, content })),
        temperature: parameters.temperature,
        max_tokens: parameters.max_tokens,
      }
    },
    set_sampling: (args: { temperature: number; max_tokens: number }, call: { signal: AbortSignal }) =>
      request<typeof args>('/settings', 'PATCH', args, call.signal).then(({ temperature, max_tokens }) => ({ temperature, max_tokens })),
    send_message: (args: { threadId: string; message: string }, call: { signal: AbortSignal; progress?: (done: number, text?: string) => void }) =>
      chat(args, call.signal, message => call.progress?.(0, message)),
  }
  for (const [name, handler] of Object.entries(handlers)) {
    actions.handle(name, async (input, call) => {
      try {
        call.signal.throwIfAborted()
        const invoke = handler as (input: unknown, call: { signal: AbortSignal }) => Promise<object>
        return { ok: true, output: await invoke(input, call) }
      } catch (error) {
        return { error: { code: call.signal.aborted ? 'cancelled' : 'jan_action_failed', message: error instanceof Error ? error.message : String(error) } }
      }
    })
  }
  document.documentElement.dataset.officialActions = 'registered'
}
