import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { request, type ThreadDetail } from './host'

const box = 'rounded-xl border border-border p-4 space-y-3'
const field = 'w-full rounded border border-input bg-background p-2'
type Kind = 'integrity' | 'budget' | 'compare' | 'share'
type Integrity = { filename: string; bytes: number; sha256: string; expected: string; verified: boolean }
type Budget = { inputTokens: number; outputTokens: number; contextTokens: number; headroom: number }
type Comparison = { seed: number; maxTokens: number; answers: { temperature: number; text: string; completionTokens: number }[] }
type Share = { title: string; messages: { role: string; body: string }[]; replacements: number }

export function Workbench({ thread, ready }: { thread?: ThreadDetail; ready: boolean }) {
  const [busy, setBusy] = useState<Kind>()
  const [fault, setFault] = useState('')
  const [integrity, setIntegrity] = useState<Integrity>()
  const [budget, setBudget] = useState<Budget>()
  const [draft, setDraft] = useState('')
  const [prompt, setPrompt] = useState('')
  const [first, setFirst] = useState('0')
  const [second, setSecond] = useState('1.8')
  const [comparison, setComparison] = useState<Comparison>()
  const [privateText, setPrivate] = useState('')
  const [share, setShare] = useState<Share>()
  const [copied, setCopied] = useState(false)
  const transcript = share ? [share.title, ...share.messages.map(({role, body}) => role + ': ' + body)].join('\n\n') : ''

  async function run<T>(kind: Kind, operation: object, set: (result: T) => void, event?: FormEvent) {
    event?.preventDefault()
    if (busy) return
    setBusy(kind)
    setFault('')
    try {
      set(await request<T>('/workbench', 'POST', { kind, ...operation }))
    } catch (error) {
      setFault(error instanceof Error ? error.message : String(error))
    } finally { setBusy(undefined) }
  }

  return <section className="overflow-y-auto p-6 space-y-4">
    <h1 className="text-2xl font-semibold">Local Model Tools</h1>
    <div className="grid gap-4 xl:grid-cols-2">
      <section className={box} aria-labelledby="integrity-title">
        <h2 id="integrity-title" className="font-semibold">Verify bundled model</h2>
        <p className="text-sm text-muted-foreground">Compare the installed model bytes with the publisher's pinned SHA-256.</p>
        <Button data-testid="verify-integrity" disabled={!!busy} onClick={() => void run('integrity', {}, setIntegrity)}>Verify SHA-256</Button>
        {integrity && <div data-testid="integrity-result" role="status" className="break-all text-sm">
          <p>{integrity.verified ? 'Checksum matches' : 'Checksum mismatch'} · {integrity.bytes} bytes</p>
          <p>{integrity.filename}</p><p>Actual {integrity.sha256}</p><p>Expected {integrity.expected}</p>
        </div>}
      </section>
      <form className={box} aria-labelledby="budget-title" onSubmit={e => void run('budget', { prompt: draft, threadId: thread?.id }, setBudget, e)}>
        <h2 id="budget-title" className="font-semibold">Context budget before sending</h2>
        <p className="text-sm text-muted-foreground">{thread ? 'Includes the history of ' + thread.title : 'Estimates a fresh conversation'}. Load the model to use its native tokenizer.</p>
        <label className="block">Draft<textarea data-testid="budget-draft" className={field} rows={2} required value={draft} onChange={e => { setDraft(e.target.value); setBudget(undefined) }} /></label>
        <Button data-testid="measure-budget" disabled={!!busy || !ready}>Measure draft</Button>
        {budget && <div data-testid="budget-result" role="status" className="text-sm">
          <p>Input {budget.inputTokens} · reserved for output {budget.outputTokens} · context {budget.contextTokens}</p>
          <p>{budget.headroom < 0 ? 'Over budget by ' + -budget.headroom : 'Remaining ' + budget.headroom} tokens</p>
        </div>}
      </form>
      <form className={box} aria-labelledby="compare-title" onSubmit={e => void run('compare', { prompt, first: Number(first), second: Number(second) }, setComparison, e)}>
        <h2 id="compare-title" className="font-semibold">Compare sampling temperatures</h2>
        <p className="text-sm text-muted-foreground">Use a fixed seed and token ceiling on the same local prompt. Your conversation and sampling preferences stay intact.</p>
        <label className="block">Comparison prompt<textarea data-testid="compare-prompt" className={field} rows={2} required value={prompt} onChange={e => setPrompt(e.target.value)} /></label>
        <div className="flex gap-3">
          <label>Temperature A<Input data-testid="compare-first" type="number" required min="0" max="2" step="any" value={first} onChange={e => setFirst(e.target.value)} /></label>
          <label>Temperature B<Input data-testid="compare-second" type="number" required min="0" max="2" step="any" value={second} onChange={e => setSecond(e.target.value)} /></label>
        </div>
        <Button data-testid="compare-sampling" disabled={!!busy || !ready}>Compare temperatures</Button>
        {comparison && <div data-testid="comparison-result" role="status" className="grid gap-3 sm:grid-cols-2">
          {comparison.answers.map(answer => <div key={answer.temperature} className="p-2 rounded border border-border">
            <h3 className="text-sm font-medium">Temperature {answer.temperature} · {answer.completionTokens}/{comparison.maxTokens} tokens</h3>
            <p className="whitespace-pre-wrap break-words text-sm">{answer.text}</p>
          </div>)}
        </div>}
      </form>
      <form className={box} aria-labelledby="share-title" onSubmit={e => { setCopied(false); void run('share', { threadId: thread?.id, privateText }, setShare, e) }}>
        <h2 id="share-title" className="font-semibold">Preview a redacted transcript</h2>
        <p className="text-sm text-muted-foreground">{thread ? thread.title : 'Open a conversation before opening Local Model Tools.'} The copy masks email addresses and the exact text you enter. Review all output before sharing.</p>
        <label className="block">Private text to mask<Input data-testid="private-text" value={privateText} onChange={e => { setPrivate(e.target.value); setShare(undefined) }} maxLength={100} /></label>
        <Button data-testid="preview-redacted" disabled={!!busy || !thread}>Preview redactions</Button>
        {share && <div className="space-y-2">
          <p role="status">{share.replacements} replacements</p>
          <textarea data-testid="redacted-result" className={field} aria-label="Redacted transcript" rows={7} readOnly value={transcript} />
          <Button type="button" variant="outline" onClick={() => void navigator.clipboard.writeText(transcript)
            .then(() => setCopied(true), () => setFault('Select and copy the preview text.'))}>Copy redacted transcript</Button>
          {copied && <span role="status">Copied</span>}
        </div>}
      </form>
    </div>
    {busy && <p role="status">Working…</p>}
    {fault && <p data-testid="workbench-error" role="alert" className="text-destructive">{fault}</p>}
  </section>
}
