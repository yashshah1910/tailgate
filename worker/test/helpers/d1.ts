import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

/**
 * Enough of D1 for route tests, on node:sqlite (the same SQLite D1 runs), with every
 * migration applied. Statements run synchronously; batch() runs in one transaction.
 */
export function createTestD1(): D1Database {
  const db = new DatabaseSync(':memory:')
  const dir = fileURLToPath(new URL('../../migrations/', import.meta.url).href)
  for (const f of readdirSync(dir)
    .filter((n) => n.endsWith('.sql'))
    .sort())
    db.exec(String(readFileSync(dir + f)))

  const statement = (sql: string, params: unknown[] = []) => {
    const args = () => params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? Number(p) : p))
    const returnsRows = /^\s*(select|with)\b/i.test(sql) || /\breturning\b/i.test(sql)
    return {
      bind: (...next: unknown[]) => statement(sql, next),
      async first<T>(col?: string) {
        const row = db.prepare(sql).get(...args())
        return (row == null ? null : col ? row[col] : row) as T | null
      },
      async all<T>() {
        return { results: db.prepare(sql).all(...args()) as T[], success: true, meta: {} }
      },
      async run() {
        if (returnsRows) return { results: db.prepare(sql).all(...args()), success: true, meta: {} }
        const r = db.prepare(sql).run(...args())
        return { results: [], success: true, meta: { changes: Number(r.changes) } }
      },
      async raw() {
        return db
          .prepare(sql)
          .all(...args())
          .map((r) => Object.values(r))
      },
    }
  }

  return {
    prepare: (sql: string) => statement(sql),
    async batch(stmts: ReturnType<typeof statement>[]) {
      db.exec('BEGIN')
      try {
        const out = []
        for (const s of stmts) out.push(await s.run())
        db.exec('COMMIT')
        return out
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    },
    async exec(sql: string) {
      db.exec(sql)
      return { count: 0, duration: 0 }
    },
  } as unknown as D1Database
}
