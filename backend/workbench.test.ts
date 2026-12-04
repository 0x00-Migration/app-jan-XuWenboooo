import { expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sharePreview, verifyBundledModel } from './workbench'
import type { Thread } from './domain'

test('redacts exact private text and emails from the copy while preserving original messages', () => {
  const content = 'France contact alex@example.test, repeat France'
  const thread: Thread = {
    id: 'one', title: 'France', modelId: null, createdAt: 1, updatedAt: 1,
    messages: [
      { id: 'message', role: 'user', content, createdAt: 1, status: 'completed' },
      { id: 'active', role: 'assistant', content: 'still generating', createdAt: 2, status: 'generating' },
    ],
  }
  const copy = sharePreview(thread, 'France')
  expect(copy).toEqual({
    title: '[redacted]', messages: [{ role: 'user', body: '[redacted] contact [redacted], repeat [redacted]' }],
    replacements: 4,
  })
  expect(thread.messages[0].content).toBe(content)
})

test('model verification reads installed bytes and reports a mismatch for changed content', async () => {
  const root = await mkdtemp(join(tmpdir(), 'jan-integrity-test-'))
  try {
    await mkdir(join(root, 'models'))
    await writeFile(join(root, 'models','test.gguf'), 'corrupt')
    const receipt = await verifyBundledModel(root, {
      id: 'qwen-offline', name: 'Qwen', filename: 'test.gguf', size: 7,
      description: '', capabilities: [], path: 'models/test.gguf', source: 'bundled',
    })
    expect(receipt.bytes).toBe(7)
    expect(receipt.verified).toBe(false)
    expect(receipt.sha256).not.toBe(receipt.expected)
  } finally { await rm(root, { recursive: true, force: true }) }
})
