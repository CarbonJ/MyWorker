// Type stubs for the vendored SQLite engines (only what the app uses).
//   src/vendor/wa-sqlite/        — current: @journeyapps/wa-sqlite 2.0.10, SQLite 3.53.0 + FTS5
//   src/vendor/wa-sqlite-legacy/ — previous: sqwab FTS5 build, SQLite 3.44.0 (read once to migrate)

interface EmscriptenOptions {
  locateFile?: (file: string, prefix: string) => string
  wasmBinary?: ArrayBuffer | Uint8Array
  [key: string]: unknown
}

interface WaSqliteAPI {
  open_v2(filename: string, flags?: number, vfs?: string): Promise<number>
  close(db: number): Promise<void>
  exec(db: number, sql: string): Promise<void>
  statements(db: number, sql: string): AsyncIterable<number>
  bind(stmt: number, i: number, value: number | string | Uint8Array | null): void
  step(stmt: number): Promise<number>
  column(stmt: number, i: number): number | string | Uint8Array | null
  column_names(stmt: number): string[]
  finalize(stmt: number): Promise<void>
  vfs_register(vfs: object, makeDefault?: boolean): number
}

declare module '@/vendor/wa-sqlite/wa-sqlite-async.mjs' {
  const SQLiteAsyncESMFactory: (opts?: EmscriptenOptions) => Promise<object>
  export default SQLiteAsyncESMFactory
}

declare module '@/vendor/wa-sqlite/sqlite-api.js' {
  export const SQLITE_ROW: number
  export const SQLITE_DONE: number
  export const SQLITE_OK: number
  export const SQLITE_OPEN_READWRITE: number
  export const SQLITE_OPEN_CREATE: number
  export type SQLiteAPI = WaSqliteAPI
  export function Factory(module: object): SQLiteAPI
}

declare module '@/vendor/wa-sqlite/examples/IDBBatchAtomicVFS.js' {
  export class IDBBatchAtomicVFS {
    /** Creates the VFS and waits until its IndexedDB database is open */
    static create(name: string, module: object, options?: object): Promise<IDBBatchAtomicVFS>
    name: string
    close(): Promise<void>
  }
}

declare module '@/vendor/wa-sqlite-legacy/wa-sqlite-async.mjs' {
  const SQLiteAsyncESMFactory: (opts?: EmscriptenOptions) => Promise<object>
  export default SQLiteAsyncESMFactory
}

declare module '@/vendor/wa-sqlite-legacy/sqlite-api.js' {
  export const SQLITE_ROW: number
  export const SQLITE_OPEN_READWRITE: number
  export const SQLITE_OPEN_CREATE: number
  export type SQLiteAPI = WaSqliteAPI
  export function Factory(module: object): SQLiteAPI
}

declare module '@/vendor/wa-sqlite-legacy/examples/IDBBatchAtomicVFS.js' {
  export class IDBBatchAtomicVFS {
    constructor(idbName: string, options?: object)
    name: string
    close(): Promise<void>
  }
}
