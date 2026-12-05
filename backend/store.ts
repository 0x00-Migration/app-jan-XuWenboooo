import { Database } from 'bun:sqlite';
import { chmodSync, closeSync, openSync } from 'node:fs';
import { join } from 'node:path';
import { AppError, defaults, defaultTitle, type Message, type Settings, type Status, type Thread, type ThreadSummary } from './domain';
import { NativeCore } from './native-core';

export class Store {
  readonly #db: Database;
  readonly #path: string;

  constructor(directory: string, readonly core = NativeCore.forPayload(join(import.meta.dir, '../payload'))) {
    const path = join(directory, 'jan.sqlite3');
    this.#path = path;
    closeSync(openSync(path, 'a', 0o600));
    chmodSync(path, 0o600);
    // Opening the private SQLite database and releasing it if initialization fails follows V2 T05.
    const connection = new Database(path, { strict: true });
    try {
      connection.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS threads (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, modelId TEXT,
        createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY, threadId TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('user', 'assistant')), content TEXT NOT NULL,
        createdAt INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('generating', 'completed', 'stopped', 'failed'))
      );
      CREATE INDEX IF NOT EXISTS messages_by_thread ON messages(threadId);
      CREATE TABLE IF NOT EXISTS preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      UPDATE messages SET status = 'stopped' WHERE status = 'generating';
      `);
      this.#db = connection;
    } catch (error) {
      connection.close();
      throw error;
    }
  }

  close() { this.#db.close(); }

  list() {
    return this.#db.query<ThreadSummary, []>(
      'SELECT * FROM threads ORDER BY updatedAt DESC, rowid DESC'
    ).all();
  }

  get(id: string): Thread {
    const record = this.#db.query<ThreadSummary, [string]>('SELECT * FROM threads WHERE id = ?').get(id);
    if (!record) throw new AppError('Conversation was removed or could not be found.', 404);
    const messages = this.#db.query<Message, [string]>(
      'SELECT id, role, content, createdAt, status FROM messages WHERE threadId = ? ORDER BY rowid'
    ).all(id);
    return { ...record, messages };
  }

  create(title = defaultTitle, modelId: string | null = null): Thread {
    const id = crypto.randomUUID();
    const now = Date.now();
    this.#db.run('INSERT INTO threads VALUES (?, ?, ?, ?, ?)', [id, title, modelId, now, now]);
    return this.get(id);
  }

  edit(id: string, changes: { title?: string; modelId?: string | null }) {
    const current = this.get(id);
    this.#db.run('UPDATE threads SET title = ?, modelId = ?, updatedAt = ? WHERE id = ?', [
      changes.title ?? current.title, changes.modelId === undefined ? current.modelId : changes.modelId,
      Date.now(), id,
    ]);
    return this.get(id);
  }

  remove(id: string) {
    const result = this.#db.run('DELETE FROM threads WHERE id = ?', [id]);
    if (!result.changes) throw new AppError('Conversation was removed or could not be found.', 404);
  }

  startTurn(id: string, content: string, modelId: string, assistantId: string) {
    return this.#db.transaction(() => {
      const thread = this.get(id);
      const title = content.trim().replace(/\s+/gu, ' ');
      const now = Date.now();
      const insert = this.#db.query('INSERT INTO messages VALUES (?, ?, ?, ?, ?, ?)');
      insert.run(crypto.randomUUID(), id, 'user', content, now, 'completed');
      insert.run(assistantId, id, 'assistant', '', now, 'generating');
      this.edit(id, {
        modelId,
        title: thread.title === defaultTitle && !thread.messages.length ?
          Array.from(title).slice(0, 48).join('') : undefined,
      });
      return this.get(id).messages
        .filter(message => message.content && message.status !== 'failed')
        .map(({ role, content }) => ({ role, content }));
    })();
  }

  saveReply(assistantId: string, content: string, status: Status) {
    this.#db.run('UPDATE messages SET content = ?, status = ? WHERE id = ? AND status = ?',
      [content, status, assistantId, 'generating']);
  }

  settings(): Settings { return { ...defaults, ...this.readPreference<Partial<Settings>>('sampling') }; }

  setSettings(settings: Settings) { this.writePreference('sampling', settings); }

  lastModel() { return this.core.selectedModel(this.#path); }

  setLastModel(modelId: string) { this.core.rememberModel(this.#path, modelId); }

  private readPreference<T>(key: string): T | undefined {
    const row = this.#db.query<{ value: string }, [string]>('SELECT value FROM preferences WHERE key = ?').get(key);
    return row ? JSON.parse(row.value) : undefined;
  }

  private writePreference(key: string, value: unknown) {
    this.#db.run('INSERT OR REPLACE INTO preferences VALUES (?, ?)', [key, JSON.stringify(value)]);
  }
}
