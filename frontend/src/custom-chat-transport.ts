import type { ChatTransport, UIMessage, UIMessageChunk } from 'ai'
import { errorMessage, threadPath, type GenerationStatus } from './host'

export type MessageMetadata = {
  status?: GenerationStatus
}

type ChatRequest = Parameters<ChatTransport<UIMessage>['sendMessages']>[0]
type PollStart = { generationId: string; cursor: number }
export type PollBatch = { events: string[]; cursor: number; done: boolean }

export function checkPollCursor(batch: PollBatch, cursor: number) {
  if (!Array.isArray(batch.events) || batch.cursor !== cursor + batch.events.length) {
    throw new Error('The inference stream returned an invalid cursor.')
  }
}

export class CustomChatTransport implements ChatTransport<UIMessage> {
  constructor(private readonly threadId: string) {}

  async sendMessages({ messages, body, abortSignal }: ChatRequest) {
    const message = messages.at(-1)
    const content = message?.parts.flatMap(part => part.type === 'text' ? [part.text] : []).join('\n')
    const endpoint = `/api${threadPath(this.threadId)}/chat`
    // A long-poll batch carries the same native deltas on HTTP bridges that
    // buffer an open SSE response. The Jan Chat state sees UIMessage either way.
    const response = await fetch(`${endpoint}?transport=poll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ content, modelId: body?.modelId }),
      signal: abortSignal,
    })
    if (!response.ok) throw new Error(await errorMessage(response))

    if (response.status === 202) {
      const { generationId, cursor } = await response.json() as PollStart
      if (!generationId || !Number.isSafeInteger(cursor) || cursor < 0) {
        throw new Error('The inference stream returned an invalid start event.')
      }
      return pollDeltas(endpoint, generationId, cursor, abortSignal)
    }

    return sseDeltas(response)
  }

  async reconnectToStream() {
    return null
  }
}

function handleDeltas(generationId: string) {
  const textId = `${generationId}:text`
  let textStarted = false
  let reason: 'stop' | 'length' = 'stop'
  let status: GenerationStatus = 'completed'
  let done = false

  function start(controller: ReadableStreamDefaultController<UIMessageChunk> | TransformStreamDefaultController<UIMessageChunk>) {
    controller.enqueue({ type: 'start', messageId: generationId })
  }

  type Controller = Parameters<typeof start>[0]

  function data(value: string, controller: Controller) {
    if (!value || done) return false
    if (value === '[DONE]') {
      done = true
      if (textStarted) controller.enqueue({ type: 'text-end', id: textId })
      controller.enqueue({ type: 'finish', finishReason: reason, messageMetadata: { status } })
      return true
    }

    const chunk = JSON.parse(value)
    if (chunk.error) {
      done = true
      controller.enqueue({ type: 'error', errorText: chunk.error.message ?? String(chunk.error) })
      return true
    }
    const choice = chunk.choices?.[0]
    if (choice?.finish_reason === 'length') reason = 'length'
    const wireStatus = chunk.jan_status ?? choice?.jan_status
    if (wireStatus === 'stopped' || wireStatus === 'failed') status = wireStatus
    const delta = choice?.delta?.content
    if (typeof delta !== 'string' || !delta) return false
    if (!textStarted) {
      textStarted = true
      controller.enqueue({ type: 'text-start', id: textId })
    }
    controller.enqueue({ type: 'text-delta', id: textId, delta })
    return true
  }

  function finish(controller: Controller) {
    if (!done) controller.enqueue({ type: 'error', errorText: 'Inference stream ended before completion.' })
  }

  return { start, data, finish }
}

function pollDeltas(endpoint: string, generationId: string, startCursor: number, signal?: AbortSignal) {
  const adapter = handleDeltas(generationId)
  const pollUrl = `${endpoint}/${encodeURIComponent(generationId)}`
  const cancellation = new AbortController()
  const requestSignal = signal ? AbortSignal.any([signal, cancellation.signal]) : cancellation.signal
  let cursor = startCursor

  return new ReadableStream<UIMessageChunk>({
    start: adapter.start,
    async pull(controller) {
      // A heartbeat or a native role event does not yield a UI chunk. Keep
      // reading until the pending ReadableStream reader can actually advance.
      for (;;) {
        const batch = await fetchBatch(`${pollUrl}?cursor=${cursor}`, requestSignal)
        checkPollCursor(batch, cursor)
        cursor = batch.cursor
        let emitted = false
        for (const event of batch.events) emitted = adapter.data(event, controller) || emitted
        if (batch.done) {
          adapter.finish(controller)
          controller.close()
          return
        }
        if (emitted) return
      }
    },
    cancel() {
      cancellation.abort()
    },
  })
}

async function fetchBatch(url: string, signal: AbortSignal): Promise<PollBatch> {
  for (let attempt = 0; ; attempt++) {
    let response: Response
    try {
      response = await fetch(url, { cache: 'no-store', signal })
    } catch (error) {
      if (signal.aborted || attempt >= 2) throw error
      await new Promise(resolve => setTimeout(resolve, 150 * (attempt + 1)))
      continue
    }
    if (!response.ok) throw new Error(await errorMessage(response))
    return response.json()
  }
}

function sseDeltas(response: Response) {
  if (!response.body) throw new Error('The inference stream could not be opened.')

  const id = response.headers.get('X-Jan-Generation-Id') ?? crypto.randomUUID()
  const adapter = handleDeltas(id)
  let buffer = ''

  function eventData(event: string) {
    return event.split(/\r?\n/)
      .filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).replace(/^ /, ''))
      .join('\n')
  }

  return response.body.pipeThrough(new TextDecoderStream()).pipeThrough(new TransformStream<string, UIMessageChunk>({
    start: adapter.start,
    transform(value, controller) {
      buffer += value
      const events = buffer.split(/\r?\n\r?\n/)
      buffer = events.pop() ?? ''
      for (const event of events) adapter.data(eventData(event), controller)
    },
    flush(controller) {
      if (buffer.trim()) adapter.data(eventData(buffer), controller)
      adapter.finish(controller)
    },
  }))
}
