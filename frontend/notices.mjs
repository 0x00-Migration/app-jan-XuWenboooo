import { readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const commit = '49a84bdeaebdfc0f36c00f252eb638f516a48432'
const gitLicense = join(root, '..', 'upstream', 'port-source', 'LICENSE')
const modules = join(root, 'node_modules')
const virtualStore = join(modules, '.pnpm')
const packages = new Map()

async function children(directory) {
  return readdir(directory, { withFileTypes: true }).catch(error => {
    if (error.code !== 'ENOENT') throw error
    return []
  })
}

async function readPackage(directory) {
  const manifest = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8').catch(() => 'null'))
  if (!manifest) return
  const id = `${manifest.name}@${manifest.version}`
  if (packages.has(id)) return

  const licenseFiles = (await readdir(directory, { withFileTypes: true }))
    .filter(file => file.isFile() && /^(licenses?|licences?|notices?|copying|copyright|ofl)([. -]|$)/i.test(file.name))
    .map(file => file.name)
    .sort()
  packages.set(id, {
    id,
    license: manifest.license ?? manifest.licenses ?? 'See upstream package',
    files: await Promise.all(licenseFiles.map(async name => ({
      name,
      text: (await readFile(join(directory, name), 'utf8')).trim(),
    }))),
  })
}

async function walkModules(directory) {
  for (const entry of await children(directory)) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    const path = join(directory, entry.name)
    if (entry.name.startsWith('@')) {
      await walkModules(path)
    } else {
      await readPackage(path)
      await walkModules(join(path, 'node_modules'))
    }
  }
}

const pnpmPackages = await children(virtualStore)
if (pnpmPackages.length) {
  for (const entry of pnpmPackages) {
    if (!entry.isDirectory() || entry.name === 'node_modules') continue
    const moduleName = entry.name.slice(0, entry.name.indexOf('@', entry.name.startsWith('@') ? 1 : 0)).replace('+', '/')
    if (moduleName) await readPackage(join(virtualStore, entry.name, 'node_modules', moduleName))
  }
} else {
  await walkModules(modules)
}

if (!packages.size) throw new Error('Install the frontend dependency graph before generating notices.')

const packageList = [...packages.values()].sort((a, b) => a.id.localeCompare(b.id, 'en'))
const intro = [
  'Jan for Dopame frontend | third-party license notices',
  `Jan source commit: ${commit}`,
  'This inventory includes the installed frontend build and runtime dependency graph.',
  '',
  'Jan — Apache 2.0',
  (await readFile(gitLicense, 'utf8')).trim(),
]
const sections = packageList.flatMap(({ id, license, files }) => [
  '',
  '------------------------------------------------------------',
  `${id} — ${typeof license === 'string' ? license : JSON.stringify(license)}`,
  ...files.flatMap(({ name, text }) => [`[${name}]`, text]),
])
await writeFile(join(root, 'THIRD_PARTY_NOTICES.txt'), `${[...intro, ...sections].join('\n')}\n`)
console.log(`Wrote notices for Jan and ${packageList.length} frontend packages.`)
