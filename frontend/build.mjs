import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = dirname(fileURLToPath(import.meta.url))
const upstream = resolve(root, '..', 'upstream', 'port-source')
const output = resolve(root, '.jan-upstream')
const paths = [
  'components/MarkdownTable.tsx',
  'components/MermaidError.tsx',
  'components/ui/button.tsx',
  'components/ui/dialog.tsx',
  'components/ui/dropdown-menu.tsx',
  'components/ui/input.tsx',
  'components/ui/overlay-layer.ts',
  'components/ui/popover.tsx',
  'components/ui/slider.tsx',
  'containers/Card.tsx',
  'containers/RenderMarkdown.tsx',
  'index.css',
  'lib/chatClose.ts',
  'lib/externalLink.ts',
  'lib/predefinedParams.ts',
  'lib/utils.ts',
  'stores/chat-session-store.ts',
  'stores/message-queue-store.ts',
  'styles/markdown.css',
]

function span(text, start, end) {
  const from = text.indexOf(start)
  const to = text.indexOf(end, from + start.length)
  if (from < 0 || to < 0) throw new Error(`Upstream source anchor changed (${start})`)
  return text.slice(from, to)
}

const adaptations = {
  'index.css': text => text
    .replace("@import 'tailwindcss';", "@import 'tailwindcss' source(none);")
    .replace("@import '@/styles/font.css';\n", '')
    .replace("@import '@/styles/markdown.css';", "@import './styles/markdown.css';"),
  'lib/utils.ts': text => {
    // Only the utilities with consumers in the Dopame UI are compiled here.
    const imports = span(text, 'import { type ClassValue', 'import { EngineManager')
    const classNames = span(text, 'export function cn(', 'export function basenameNoExt(')
    const markdown = span(text, '/**\n * Remark plugin', 'export interface MarkdownSegment')
    const sizes = span(text, 'export type ByteUnit', 'export function formatMegaBytes(')
    return `${imports}import type { VFile } from 'vfile'\n\n${classNames}${markdown}${sizes}`
  },
  'lib/externalLink.ts': text => text
    .replace(span(text, "import { openUrl }", '/** Schemes'), '')
    .replace(span(text, '  if (isPlatformTauri())', '  window.open'), ''),
  'containers/RenderMarkdown.tsx': text => {
    // This offline host renders Markdown and inline data images. Jan's optional
    // interactive document previews, grounding and web tools have no host API.
    text = text
      .replace('  splitHtmlArtifacts,\n', '')
      .replace("import { useInterfaceSettings } from '@/hooks/useInterfaceSettings'\n", '')
      .replace("import { HtmlArtifact } from '@/components/HtmlArtifact'\n", '')
      .replace("import { mermaid } from '@streamdown/mermaid'\n", '')
      .replace("import { CitationLink } from '@/components/CitationLink'\n", '')
      .replace("import { WebCitationChip } from '@/components/WebCitationChip'\n", '')
      .replace(span(text, 'import {\n  useRemoteImagesAllowed', '// Do not resolve'), '')
      .replace('const STREAMDOWN_PLUGINS = { code, mermaid, cjk }', 'const STREAMDOWN_PLUGINS = { code, cjk }')
    text = text.replace(span(text, '  const remoteImagesAllowed', '  // Coalesce'), '  const noRemoteImages = noRemoteImagesProp ?? true\n\n')
    text = text.replace(span(text, "      if (typeof href === 'string' && href.startsWith('#cite-'))", '      // Keep the HTTP(S)-only chat policy'), `      if (href?.startsWith('#cite-')) return <>{children}</>\n      if (href?.startsWith('#webcite-')) {\n        const target = webCitationUrl(href)\n        if (!target) return <>{children}</>\n        return <a href={target} target="_blank" rel="noopener noreferrer">{target}</a>\n      }\n`)
    const artifactView = span(text, '  // Interactive HTML artifacts:', 'interface StreamdownViewProps')
    const markdownDisplay = span(artifactView, '          <StreamdownView\n            content={normalizedContent}', '\n        )}')
    return text.replace(artifactView, `  return (\n    <div dir="auto" className={cn('markdown wrap-break-word select-text', isUser && 'is-user', className)}>\n${markdownDisplay}\n    </div>\n  )\n}\n\n`)
  },
}

await Promise.all(paths.map(async path => {
  const source = resolve(upstream, 'web-app', 'src', path)
  const destination = resolve(output, path)
  await mkdir(dirname(destination), { recursive: true })
  const adapt = adaptations[path]
  if (adapt) {
    const text = (await readFile(source, 'utf8')).replace(/\r\n/g, '\n')
    await writeFile(destination, adapt(text))
  } else {
    await copyFile(source, destination)
  }
}))

const logo = 'images/jan-logo.png'
await mkdir(resolve(output, 'assets', 'images'), { recursive: true })
await copyFile(resolve(upstream, 'web-app', 'public', logo), resolve(output, 'assets', logo))

await build({ root, configFile: resolve(root, 'vite.config.mjs') })
