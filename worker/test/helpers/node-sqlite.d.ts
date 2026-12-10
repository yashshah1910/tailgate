// The slice of node:sqlite the D1 stand-in uses (the worker's tsconfig only loads Workers types).
declare module 'node:sqlite' {
  interface StatementSync {
    all(...params: unknown[]): Record<string, unknown>[]
    get(...params: unknown[]): Record<string, unknown> | undefined
    run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint }
    readonly columns?: () => unknown[]
  }
  export class DatabaseSync {
    constructor(path: string)
    exec(sql: string): void
    prepare(sql: string): StatementSync
  }
}
