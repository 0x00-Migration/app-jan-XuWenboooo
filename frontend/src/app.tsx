import { Boxes, MessageSquare, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { isSessionBusy, useChatSessions } from '@/stores/chat-session-store'
import logo from '@jan-assets/images/jan-logo.png'
import { Composer, ThreadChat } from './chat'
import { host, type ModelState, type Thread, type ThreadDetail } from './host'
import { ModelHub, ModelStatus, SamplingParameters } from './model-controls'
import { Workbench } from './workbench'

type DialogState = { mode: 'rename' | 'delete'; thread: Thread }

function readRoute() {
  const path = window.location.hash.slice(1)
  if (path === '/hub') return { models: true }
  if (path === '/tools') return { tools: true, models: false }
  const thread = /^\/threads\/([^/]+)$/.exec(path)
  return thread ? { models: false, id: thread[1] } : { models: false }
}

function go(path: string) {
  window.location.hash = path
}

export function App() {
  const [route, setRoute] = useState(readRoute)
  const [models, setModels] = useState<ModelState>()
  const [threads, setThreads] = useState<Thread[]>([])
  const [selected, setSelected] = useState<ThreadDetail>()
  const [failure, setFailure] = useState('')
  const [creating, setCreating] = useState(false)
  const [dialog, setDialog] = useState<DialogState>()
  const [prompt, setPrompt] = useState<{ id: string; text: string }>()
  const [pendingModel, setPendingModel] = useState<string>()
  const deleted = useRef(new Set<string>())
  const sessions = useChatSessions(state => state.sessions)
  const inferenceBusy = Object.values(sessions).some(isSessionBusy)
  const currentThread = selected?.id === route.id ? selected : undefined
  const ready = models?.state === 'ready' && !pendingModel
  const modelId = ready ? models.modelId : undefined
  const modelName = models?.models.find(model => model.id === modelId)?.name

  function showError(cause: unknown) {
    setFailure(cause instanceof Error ? cause.message : String(cause))
  }

  useEffect(() => {
    const onRoute = () => { setRoute(readRoute()); setFailure('') }
    window.addEventListener('hashchange', onRoute)
    void host.models().then(setModels, showError)
    void host.threads().then(value => setThreads(value.threads), showError)
    return () => window.removeEventListener('hashchange', onRoute)
  }, [])

  useEffect(() => {
    if (!route.id) return
    let live = true
    void host.thread(route.id).then(thread => { if (live) setSelected(thread) }, error => { if (live) showError(error) })
    return () => { live = false }
  }, [route.id])

  useEffect(() => {
    if (models?.state !== 'loading') return
    let live = true
    const timer = setInterval(() => {
      void host.models().then(value => {
        if (live) setModels(previous => previous?.state === 'loading' ? value : previous)
      }, () => undefined)
    }, 750)
    return () => { live = false; clearInterval(timer) }
  }, [models?.state])

  async function loadModel(id: string) {
    if (pendingModel || inferenceBusy || !models) return
    setPendingModel(id)
    setFailure('')
    setModels({ ...models, state: 'loading', modelId: id, error: undefined })
    try {
      setModels(await host.loadModel(id))
    } catch (error) {
      setModels({ ...models, state: 'error', modelId: id, error: error instanceof Error ? error.message : String(error) })
      showError(error)
    } finally {
      setPendingModel(undefined)
    }
  }

  function applyThread(thread: ThreadDetail) {
    if (deleted.current.has(thread.id)) return
    setThreads(previous => [thread, ...previous.filter(entry => entry.id !== thread.id)].sort((a, b) => b.updatedAt - a.updatedAt))
    setSelected(previous => previous?.id === thread.id ? thread : previous)
    useChatSessions.getState().setSessionTitle(thread.id, thread.title)
  }

  async function createThread(text?: string) {
    if (creating) return
    setFailure('')
    setCreating(true)
    try {
      const thread = await host.newThread(modelId)
      if (text) setPrompt({ id: thread.id, text })
      setSelected(thread)
      applyThread(thread)
      go(`/threads/${thread.id}`)
    } catch (error) {
      showError(error)
      if (text) throw error
    } finally {
      setCreating(false)
    }
  }

  async function editThread(action: DialogState, title: string) {
    if (action.mode === 'rename') {
      applyThread(await host.renameThread(action.thread.id, title.trim()))
    } else {
      await host.deleteThread(action.thread.id)
      deleted.current.add(action.thread.id)
      useChatSessions.getState().removeSession(action.thread.id)
      setThreads(previous => previous.filter(thread => thread.id !== action.thread.id))
      if (window.location.hash === `#/threads/${action.thread.id}`) go('/')
    }
    setDialog(undefined)
  }

  const controls = <SamplingParameters />

  return (
    <div className="jan-shell grid h-dvh grid-cols-[minmax(8.25rem,0.33fr)_minmax(0,1fr)] sm:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="flex min-h-0 flex-col gap-3 border-r border-border/60 bg-secondary/50 px-2.5 py-3 sm:px-3" aria-label="Jan sidebar">
        <div className="flex items-center gap-2 px-2 py-1.5">
          <img src={logo} width="28" height="28" alt="" className="size-7 object-contain" />
          <span className="font-studio text-lg font-medium leading-none">Jan</span>
        </div>
        <nav className="flex flex-col gap-0.5" aria-label="Jan">
          <Button data-testid="new-chat" type="button" size="sm" variant="ghost" className="justify-start" disabled={creating} onClick={() => { void createThread() }}>
            <Plus /> New Chat
          </Button>
          <Button data-testid="chat-nav" type="button" size="sm" variant={!route.models ? 'secondary' : 'ghost'} className="justify-start" aria-current={!route.models ? 'page' : undefined} onClick={() => go(selected ? `/threads/${selected.id}` : '/')}>
            <MessageSquare /> Chat
          </Button>
          <Button data-testid="models-nav" type="button" size="sm" variant={route.models ? 'secondary' : 'ghost'} className="justify-start" aria-current={route.models ? 'page' : undefined} onClick={() => go('/hub')}>
            <Boxes /> Model Hub
          </Button>
          <Button type="button" data-testid="workbench-nav" variant={route.tools ? 'secondary' : 'ghost'} className="justify-start" onClick={() => go('/tools')}>
            Local Model Tools
          </Button>
        </nav>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <h2 className="mb-1 px-2 text-xs font-medium text-muted-foreground">Recent conversations</h2>
          {threads.map(thread => (
            <div key={thread.id} data-testid="thread-row" data-thread-id={thread.id} className={`group flex min-w-0 items-center rounded-md hover:bg-accent ${thread.id === route.id ? 'bg-accent' : ''}`}>
              <Button type="button" data-testid="thread-open" title={thread.title} variant="ghost" size="sm" className="min-w-0 flex-1 justify-start px-2 font-normal" onClick={() => go(`/threads/${thread.id}`)}>
                <span className="truncate">{thread.title}</span>
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" data-testid="thread-menu" variant="ghost" size="icon" className="size-7 shrink-0" aria-label={`Actions for ${thread.title}`}>
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem data-testid="thread-rename" onSelect={() => setDialog({ mode: 'rename', thread })}>
                    <Pencil /> Rename
                  </DropdownMenuItem>
                  <DropdownMenuItem data-testid="thread-delete" variant="destructive" disabled={isSessionBusy(sessions[thread.id])} onSelect={() => setDialog({ mode: 'delete', thread })}>
                    <Trash2 /> Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ))}
        </div>
      </aside>
      <main className="flex min-h-0 min-w-0 flex-col bg-background">
        <header className="flex min-h-14 items-center justify-between gap-4 border-b border-border/60 px-4 sm:px-6">
          <p className="truncate font-medium" title={currentThread?.title}>{route.models ? 'Models' : route.tools ? 'Tools' : currentThread?.title ?? 'Chat'}</p>
          <ModelStatus value={pendingModel && models ? { ...models, state: 'loading', modelId: pendingModel } : models} />
        </header>
        {failure && <p role="alert" className="mx-4 my-2 rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2 text-destructive">{failure}</p>}
        {route.models ? (
          <ModelHub value={models} locked={inferenceBusy || Boolean(pendingModel)} onLoad={id => { void loadModel(id) }} />
        ) : route.tools ? (
          <Workbench thread={selected} ready={ready && !inferenceBusy} />
        ) : currentThread ? (
          <ThreadChat key={currentThread.id} thread={currentThread} modelId={modelId} modelName={modelName} initialPrompt={prompt?.id === currentThread.id ? prompt.text : undefined} onInitialPromptUsed={() => setPrompt(undefined)} onChange={applyThread} composerTools={controls} />
        ) : route.id && !failure ? (
          <div className="grid flex-1 place-items-center text-muted-foreground" role="status">Loading conversation…</div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-5 px-4 pb-[8vh]">
            <h1 className="font-studio text-center text-2xl font-medium">How can I help you?</h1>
            <div className="w-full max-w-[44rem]">
              <Composer canSend={Boolean(modelId)} modelName={modelName} onSend={createThread} tools={controls} />
            </div>
            {!ready && <Button type="button" variant="outline" size="sm" onClick={() => go('/hub')}>Open Model Hub</Button>}
          </div>
        )}
      </main>
      {dialog && <EditThreadDialog key={`${dialog.thread.id}:${dialog.mode}`} action={dialog} submit={editThread} close={() => setDialog(undefined)} />}
    </div>
  )
}

function EditThreadDialog({ action, submit, close }: { action: DialogState; submit: (action: DialogState, title: string) => Promise<void>; close: () => void }) {
  const [title, setTitle] = useState(action.thread.title)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const rename = action.mode === 'rename'

  async function save(event: FormEvent) {
    event.preventDefault()
    if (saving || (rename && !title.trim())) return
    setSaving(true)
    setError('')
    try {
      await submit(action, title)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !saving) close() }}>
      <DialogContent>
        <form onSubmit={save} className="space-y-3">
          <DialogHeader>
            <DialogTitle>{rename ? 'Thread title' : 'Delete conversation?'}</DialogTitle>
            <DialogDescription>{rename ? 'Enter a new title.' : `Delete “${action.thread.title}” and its messages.`}</DialogDescription>
          </DialogHeader>
          {rename && <Input data-testid="thread-name" aria-label="Thread title" autoFocus required value={title} onFocus={event => event.target.select()} onChange={event => setTitle(event.target.value)} />}
          {error && <p role="alert" className="text-destructive">{error}</p>}
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="ghost" size="sm" disabled={saving}>Cancel</Button></DialogClose>
            <Button type="submit" variant={rename ? 'default' : 'destructive'} size="sm" data-testid={rename ? 'thread-rename-confirm' : 'thread-delete-confirm'} disabled={saving || (rename && (!title.trim() || title.trim() === action.thread.title))}>
              {rename ? 'Rename' : 'Delete'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
