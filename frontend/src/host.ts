export type Model = {
  id: string
  name: string
  filename: string
  size: number
  description?: string
  capabilities?: string[]
  loaded: boolean
}

export type ModelState = {
  models: Model[]
  state: 'idle' | 'loading' | 'ready' | 'error'
  modelId?: string
  error?: string
}

export type Parameters = {
  temperature: number
  max_tokens: number
}

export type GenerationStatus = 'generating' | 'completed' | 'stopped' | 'failed'

export type Message = {
  id: string
  role: 'assistant' | 'user'
  content: string
  createdAt: number
  status?: GenerationStatus
}

export type Thread = {
  id: string
  title: string
  modelId?: string
  createdAt: number
  updatedAt: number
}

export type ThreadDetail = Thread & { messages: Message[] }

export async function errorMessage(response: Response): Promise<string> {
  const result = await response.json().catch(() => undefined)
  return result?.error?.message ?? result?.error ?? `Request failed (${response.status})`
}

export async function request<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    signal,
    cache: 'no-store',
    ...(body === undefined ? {} : {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  })
  if (!response.ok) throw new Error(await errorMessage(response))
  return response.status === 204 ? undefined as T : response.json()
}

export const threadPath = (id: string) => `/threads/${encodeURIComponent(id)}`

export const host = {
  models: () => request<ModelState>('/models'),
  loadModel: (modelId: string) => request<ModelState>('/models/load', 'POST', { modelId }),
  parameters: () => request<Parameters>('/settings'),
  saveParameters: (parameters: Parameters) => request<Parameters>('/settings', 'PATCH', parameters),
  threads: () => request<{ threads: Thread[] }>('/threads'),
  thread: (id: string) => request<ThreadDetail>(threadPath(id)),
  newThread: (modelId?: string) => request<ThreadDetail>('/threads', 'POST', { modelId }),
  renameThread: (id: string, title: string) => request<ThreadDetail>(threadPath(id), 'PATCH', { title }),
  deleteThread: (id: string) => request<void>(threadPath(id), 'DELETE'),
  stop: (id: string) => request<{ stopped: boolean }>(`${threadPath(id)}/stop`, 'POST'),
}
