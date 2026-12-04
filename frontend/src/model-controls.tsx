import { Download, HardDrive, Loader2, SlidersHorizontal } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Slider } from '@/components/ui/slider'
import { Card, CardItem } from '@/containers/Card'
import { paramsSettings } from '@/lib/predefinedParams'
import { formatBytes } from '@/lib/utils'
import { host, type ModelState, type Parameters } from './host'

export function ModelStatus({ value }: { value?: ModelState }) {
  const state = value?.state ?? 'idle'
  const name = value?.models.find(model => model.id === value.modelId)?.name
  return (
    <p data-testid="model-status" data-state={state} role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
      {state === 'loading' && <Loader2 className="animate-spin" />}
      {state === 'ready' && <span className="size-2 rounded-full bg-emerald-500" />}
      {state === 'idle' && (value ? 'No model loaded' : 'Discovering bundled models…')}
      {state === 'loading' && `Loading ${name ?? 'model'}…`}
      {state === 'ready' && `${name ?? 'Model'} loaded`}
      {state === 'error' && (value?.error ?? 'The model failed to load')}
    </p>
  )
}

export function ModelHub({ value, locked, onLoad }: { value?: ModelState; locked: boolean; onLoad: (id: string) => void }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[54rem] flex-col gap-4 px-6 py-7">
        <h1 className="font-studio text-2xl font-medium">Model Hub</h1>
        <Card title="Bundled models">
          {value?.models.map(model => (
            <div key={model.id} data-testid="model-card" data-model-id={model.id} className="border-b border-border/60 py-3 first:pt-0 last:border-none last:pb-0">
              <CardItem
                title={<span className="flex items-center gap-2"><HardDrive />{model.name}</span>}
                description={<span>{model.description && <span className="block">{model.description}</span>}{formatBytes(model.size)} · {model.filename}</span>}
                actions={(
                  <Button type="button" data-testid="model-load" size="sm" variant={model.loaded ? 'outline' : 'default'} disabled={locked || value.state === 'loading' || model.loaded} onClick={() => onLoad(model.id)}>
                    {value.state === 'loading' && value.modelId === model.id ? <Loader2 className="animate-spin" /> : !model.loaded && <Download />}
                    {model.loaded ? 'Loaded' : value.state === 'loading' && value.modelId === model.id ? 'Loading…' : 'Load'}
                  </Button>
                )}
              />
            </div>
          ))}
          {value?.models.length === 0 && <p>No bundled model is available.</p>}
        </Card>
      </div>
    </div>
  )
}

export function SamplingParameters() {
  const [open, setOpen] = useState(false)
  const [parameters, setParameters] = useState<Parameters>()
  const [temperature, setTemperature] = useState('')
  const [maxTokens, setMaxTokens] = useState('')
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [failure, setFailure] = useState('')
  const temperatureDef = paramsSettings.temperature
  const tokensDef = paramsSettings.max_output_tokens
  const temperatureRange = temperatureDef.controllerProps!

  function apply(value: Parameters) {
    setParameters(value)
    setTemperature(String(value.temperature))
    setMaxTokens(String(value.max_tokens))
  }

  useEffect(() => {
    if (!open || parameters) return
    let live = true
    void host.parameters().then(value => { if (live) apply(value) }, error => {
      if (live) {
        setFailure(error.message)
        setState('error')
      }
    })
    return () => { live = false }
  }, [open, parameters])

  async function submit(event: FormEvent) {
    event.preventDefault()
    setState('saving')
    setFailure('')
    try {
      apply(await host.saveParameters({ temperature: Number(temperature), max_tokens: Number(maxTokens) }))
      setState('saved')
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
      setState('error')
    }
  }

  function edit(key: 'temperature' | 'max_tokens', value: string) {
    if (state === 'saving') return
    if (key === 'temperature') setTemperature(value)
    else setMaxTokens(value)
    setFailure('')
    setState('idle')
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm" data-testid="parameters-toggle" aria-label="Sampling parameters" title="Sampling parameters">
          <SlidersHorizontal /><span className="hidden sm:inline">Parameters</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" sideOffset={8} className="w-[min(24rem,calc(100vw-2rem))]">
        <form onSubmit={submit} className="flex flex-col gap-4" aria-label="Sampling parameters">
          <h2 className="font-studio text-base font-medium">Sampling parameters</h2>
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="temperature" className="font-medium">{temperatureDef.title}</label>
            <Input id="temperature" data-testid="setting-temperature" className="w-24" type="number" min={temperatureRange.min} max={temperatureRange.max} step="any" required value={temperature} disabled={!parameters || state === 'saving'} onChange={event => edit('temperature', event.target.value)} />
          </div>
          <Slider aria-label="Temperature slider" min={temperatureRange.min} max={temperatureRange.max} step={temperatureRange.step} value={[Number(temperature) || 0]} disabled={!parameters || state === 'saving'} onValueChange={([value]) => edit('temperature', String(value))} />
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="max-output-tokens" className="font-medium">{tokensDef.title}</label>
            <Input id="max-output-tokens" data-testid="setting-max-tokens" className="w-24" type="number" min={1} step={tokensDef.controllerProps?.step} required value={maxTokens} disabled={!parameters || state === 'saving'} onChange={event => edit('max_tokens', event.target.value)} />
          </div>
          <div className="flex items-center justify-between gap-3">
            <span data-testid="settings-status" data-state={state} role="status" className="text-xs text-muted-foreground">
              {state === 'saved' ? 'Saved' : state === 'saving' ? 'Saving…' : failure}
            </span>
            <Button type="submit" data-testid="settings-save" size="sm" disabled={!parameters || state === 'saving'}>Save</Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  )
}
