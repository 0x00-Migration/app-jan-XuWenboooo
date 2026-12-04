import { Chat, useChat } from '@ai-sdk/react'
import type { UIMessage } from 'ai'
import { ArrowRight, Copy, Loader2 } from 'lucide-react'
import { IconPlayerStopFilled } from '@tabler/icons-react'
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import TextareaAutosize from 'react-textarea-autosize'
import { StickToBottom } from 'use-stick-to-bottom'
import { Button } from '@/components/ui/button'
import { RenderMarkdown } from '@/containers/RenderMarkdown'
import { useChatSessions } from '@/stores/chat-session-store'
import { CustomChatTransport, type MessageMetadata } from './custom-chat-transport'
import { host, type GenerationStatus, type Message, type ThreadDetail } from './host'

export function Composer({
  modelName, canSend, busy, onSend, onStop, tools,
}: {
  modelName?: string
  canSend: boolean
  busy?: boolean
  onSend: (text: string) => Promise<void>
  onStop?: () => void
  tools?: ReactNode
}) {
  const [prompt, setPrompt] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const textarea = useRef<HTMLTextAreaElement>(null)

  async function submit(event?: FormEvent) {
    event?.preventDefault()
    const text = prompt.trim()
    if (!text || !canSend || busy || submitting) return
    setSubmitting(true)
    setPrompt('')
    try {
      await onSend(text)
    } catch {
      setPrompt(text)
    } finally {
      setSubmitting(false)
      textarea.current?.focus()
    }
  }

  return (
    <form onSubmit={submit} className="relative overflow-hidden p-0.5 rounded-3xl">
      <div className="relative z-20 px-0 border rounded-3xl border-input bg-white dark:bg-input/30 transition-[border-color,box-shadow] duration-200 ease-out focus-within:border-ring">
        <TextareaAutosize
          ref={textarea}
          aria-label="Message Jan"
          data-testid="chat-input"
          className="block w-full resize-none bg-transparent px-4 py-3.5 text-base outline-none placeholder:text-muted-foreground"
          value={prompt}
          onChange={event => setPrompt(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
            event.preventDefault()
            void submit()
          }}
          placeholder="Ask Jan anything"
          minRows={2}
          maxRows={10}
        />
        <div className="flex min-h-12 items-center gap-1.5 px-2.5 pb-2">
          {tools}
          {modelName && <span className="truncate text-xs text-muted-foreground">{modelName}</span>}
          <div className="ml-auto">
            {busy ? (
              <Button type="button" size="icon" data-testid="stop-generation" aria-label="Stop generation" title="Stop generation" className="shrink-0 rounded-full mr-1" onClick={onStop}>
                <IconPlayerStopFilled size={15} />
              </Button>
            ) : (
              <Button type="submit" size="icon" data-testid="send-message" aria-label="Send message" title="Send message" className="shrink-0 rounded-full mr-1" disabled={!canSend || !prompt.trim() || submitting}>
                <ArrowRight />
              </Button>
            )}
          </div>
        </div>
      </div>
    </form>
  )
}

function asUiMessage(message: Message): UIMessage<MessageMetadata> {
  return { id: message.id, role: message.role, metadata: { status: message.status }, parts: [{ type: 'text', text: message.content }] }
}

function MessageItem({ message, status }: { message: UIMessage<MessageMetadata>; status: GenerationStatus }) {
  const content = message.parts.flatMap(part => part.type === 'text' ? [part.text] : []).join('')
  const user = message.role === 'user'
  return (
    <article data-testid="chat-message" data-role={message.role} data-status={status} className={user ? 'flex w-full justify-end' : 'w-full'}>
      {user ? (
        <div className="max-w-[85%] rounded-2xl bg-primary text-primary-foreground px-4 py-3 text-start wrap-break-word">
          <div data-testid="message-content" dir="auto" className="select-text whitespace-pre-wrap">{content}</div>
        </div>
      ) : (
        <div className="group w-full min-w-0">
          <div data-testid="message-content">
            <RenderMarkdown content={content} messageId={message.id} isStreaming={status === 'generating'} isAnimating={false} noRemoteImages />
          </div>
          {status !== 'generating' && content && (
            <Button type="button" variant="ghost" size="icon" className="size-8 -ml-2 text-muted-foreground" aria-label="Copy response" title="Copy response" onClick={() => { void navigator.clipboard?.writeText(content).catch(() => undefined) }}>
              <Copy />
            </Button>
          )}
        </div>
      )}
    </article>
  )
}

type Props = {
  thread: ThreadDetail
  modelId?: string
  modelName?: string
  composerTools?: ReactNode
  initialPrompt?: string
  onInitialPromptUsed: () => void
  onChange: (thread: ThreadDetail) => void
}

export function ThreadChat({ thread, modelId, modelName, composerTools, initialPrompt, onInitialPromptUsed, onChange }: Props) {
  const [chat, setChat] = useState<Chat<UIMessage>>()
  const callbacks = useRef({ onChange })
  callbacks.current.onChange = onChange

  useEffect(() => {
    const transport = new CustomChatTransport(thread.id)
    const instance = useChatSessions.getState().ensureSession(thread.id, transport, () => new Chat({
      id: thread.id,
      messages: thread.messages.map(asUiMessage),
      transport,
      onFinish: async ({ isAbort }) => {
        // The Bun host commits the conversation before ending its SSE response.
        // After an abort, keep the in-memory partial until a new thread fetch.
        if (isAbort) return
        try {
          callbacks.current.onChange(await host.thread(thread.id))
        } catch {
          // AI SDK retains the streamed reply if a subsequent read fails.
        }
      },
    }), thread.title)
    setChat(instance)
    return () => {
      if (useChatSessions.getState().activeConversationId === thread.id) {
        useChatSessions.getState().setActiveConversationId(undefined)
      }
    }
  }, [thread.id])

  if (!chat) return <div className="grid flex-1 place-items-center"><Loader2 aria-label="Loading conversation" className="animate-spin" /></div>
  return <ChatView {...{ thread, modelId, modelName, composerTools, initialPrompt, onInitialPromptUsed, onChange, chat }} />
}

function ChatView({ chat, thread, modelId, modelName, composerTools, initialPrompt, onInitialPromptUsed, onChange }: Props & { chat: Chat<UIMessage> }) {
  const { messages, status, error, sendMessage, stop } = useChat({ chat })
  const initialSent = useRef(false)
  const [stopError, setStopError] = useState('')
  const [stoppedLocally, setStoppedLocally] = useState(false)
  const busy = status === 'submitted' || status === 'streaming'
  const wireLastAssistant = useMemo(() => thread.messages.findLast(message => message.role === 'assistant'), [thread.messages])
  const lastAssistant = messages.findLast(message => message.role === 'assistant') as UIMessage<MessageMetadata> | undefined
  const generationState = busy ? 'generating' : error ? 'failed' : stoppedLocally ? 'stopped' : lastAssistant?.metadata?.status ?? wireLastAssistant?.status ?? (lastAssistant ? 'completed' : 'idle')

  function send(text: string) {
    setStopError('')
    setStoppedLocally(false)
    return sendMessage({ text }, { body: { modelId } })
  }

  useEffect(() => {
    if (initialPrompt && !initialSent.current && modelId) {
      initialSent.current = true
      onInitialPromptUsed()
      void send(initialPrompt)
    }
  }, [initialPrompt, modelId])

  async function stopGeneration() {
    try {
      const result = await host.stop(thread.id)
      if (!result.stopped && chat.status === 'submitted') {
        await stop()
        setStoppedLocally(true)
        onChange(await host.thread(thread.id))
      }
    } catch (cause) {
      setStopError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  return (
    <div className="min-h-0 flex flex-1 flex-col">
      {messages.length === 0 && <div className="grid flex-1 place-items-center"><h1 className="font-studio text-2xl font-medium">How can I help you?</h1></div>}
      {messages.length > 0 && (
        <StickToBottom className="relative min-h-0 flex-1 overflow-hidden" initial="instant" resize="smooth" role="log" aria-label="Conversation">
          <StickToBottom.Content className="mx-auto flex w-full max-w-[54rem] flex-col gap-5 px-5 py-5">
            {messages.map((message, index) => {
              const current = message === lastAssistant && index === messages.length - 1
              const messageStatus = message.role === 'user' ? 'completed' : current && busy ? 'generating' : (message.metadata as MessageMetadata | undefined)?.status ?? (current && stoppedLocally ? 'stopped' : 'completed')
              return <MessageItem key={message.id} message={message as UIMessage<MessageMetadata>} status={messageStatus} />
            })}
          </StickToBottom.Content>
        </StickToBottom>
      )}
      <div className="mx-auto w-full max-w-[54rem] px-4 pb-4">
        <p data-testid="generation-status" data-state={generationState} className="min-h-6 px-2 text-xs text-muted-foreground" role="status" aria-live="polite">
          {{ idle: '', generating: 'Generating…', completed: 'Response complete', stopped: 'Generation stopped', failed: 'Generation failed' }[generationState]}
        </p>
        {(error || stopError) && <p role="alert" className="mb-2 px-2 text-sm text-destructive">{stopError || error?.message}</p>}
        <Composer modelName={modelName} canSend={Boolean(modelId)} busy={busy} onSend={send} onStop={() => { void stopGeneration() }} tools={composerTools} />
      </div>
    </div>
  )
}
