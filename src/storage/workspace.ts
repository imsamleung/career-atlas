import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import {
  chmodSync,
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { appRoot, within } from '../paths.ts'
import { invalidApprovals } from '../core/disclosure.ts'
import { Library } from '../core/library.ts'
import { DataError, collectionNames, ensure, envelope, type Collection } from '../core/schema.ts'
import { canonical, fingerprint } from '../core/fingerprint.ts'
import { insertEdition, readEdition, summaries } from './editions.ts'
import type { SavedEdition } from '../shared/model.ts'

// Separate application ID from disposable query reports. The directory is
// dedicated to one owner. The identity file detects missing/replaced databases.
const applicationId = 0x43415432
const schemaVersion = 1
const filename = 'workspace.sqlite'
const identityName = 'workspace.id'
export interface Approval {
  id: string
  digest: string
  approved: string
}
export interface State {
  id: string
  revision: number
  stamp: string
  library: Library | null
  approvals: Approval[]
}
export function ready(state: State) {
  ensure(state.library, '請先建立工作區或匯入 Atlas JSON。')
  return state.library
}
type Operation<T> = { result: T } & (
  | { kind: 'records'; next: Library }
  | { kind: 'edition'; version: SavedEdition }
  | { kind: 'approval'; id: string; approval: Approval | null }
)

const constraints: Partial<Record<Collection, string>> = {
  roles:
    ", employer_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.employer_id')) REFERENCES employers(id)",
  projects:
    ", employer_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.employer_id')) REFERENCES employers(id), code TEXT GENERATED ALWAYS AS (json_extract(payload,'$.code')) UNIQUE",
  claims: ", role_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.role_id')) REFERENCES roles(id)",
  academics:
    ", education_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.education_id')) REFERENCES education(id)",
  cases:
    ", project_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.project_id')) REFERENCES projects(id)",
}
// Collection names are constants of the native schema, never supplied by a request.
// One ordered row per entity. Links that span several types are checked by Library.
function initialize(db: DatabaseSync) {
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec(`PRAGMA application_id=${applicationId};
     PRAGMA user_version=${schemaVersion};
     CREATE TABLE workspace(singleton INTEGER PRIMARY KEY CHECK(singleton=1),id TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>=0), profile TEXT CHECK(profile IS NULL OR json_valid(profile))) STRICT;`)
    db.prepare('INSERT INTO workspace VALUES(1,?,0,NULL)').run(randomUUID())
    for (const key of collectionNames)
      db.exec(`CREATE TABLE ${key}(
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL CHECK(json_valid(payload) AND json_extract(payload,'$.id') IS id)
      ${constraints[key] ?? ''}
   ) STRICT`)
    db.exec(`CREATE TABLE approvals (id TEXT PRIMARY KEY REFERENCES cases(id), digest TEXT NOT NULL,approved TEXT NOT NULL) STRICT;
     CREATE TABLE editions(id TEXT PRIMARY KEY, created TEXT NOT NULL, summary TEXT NOT NULL CHECK(json_valid(summary)), content TEXT NOT NULL CHECK(json_valid(content)),digest TEXT NOT NULL) STRICT;
     COMMIT`)
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
function verify(db: DatabaseSync) {
  ensure(
    db.prepare('PRAGMA application_id').get()?.application_id === applicationId,
    '檔案並非 Atlas 工作區，請核對資料目錄。',
  )
  ensure(
    db.prepare('PRAGMA user_version').get()?.user_version === schemaVersion,
    '工作區版本不相容，請使用相符的 Atlas 版本。',
  )
  ensure(
    db.prepare('PRAGMA quick_check').get()?.quick_check === 'ok' &&
      !db.prepare('PRAGMA foreign_key_check').all().length,
    '工作區檢查未通過，請從備份復原。',
  )
}
function storageError(error: unknown) {
  if (error instanceof Error && 'code' in error && error.code === 'ERR_SQLITE_ERROR') {
    if ('errcode' in error && [5, 6].includes(Number(error.errcode)))
      return new DataError('工作區正在寫入，請稍後重新載入再試。')
    return new DataError('本機資料庫無法完成操作，請核對儲存空間、檔案權限或備份。')
  }
  return error
}
function rootDirectory(input: string) {
  ensure(isAbsolute(input) && !within(appRoot, input), '請在程式目錄外指定獨立的本機資料目錄。')
  mkdirSync(input, { recursive: true, mode: 0o700 })
  const root = realpathSync(input)
  ensure(
    lstatSync(input).isDirectory() && !within(realpathSync(appRoot), root),
    '資料目錄不可使用符號連結或位於程式內。',
  )
  return root
}
function regular(file: string) {
  const info = lstatSync(file, { throwIfNoEntry: false })
  ensure(!info || (info.isFile() && info.nlink === 1), '工作區必須使用獨立的普通檔案。')
  return info
}
function load(db: DatabaseSync, id: string): State {
  const row = db.prepare('SELECT id,revision,profile FROM workspace WHERE singleton=1').get()
  ensure(row && row.id === id, '工作區識別不符，請重新開啟。')
  const collections = Object.fromEntries(
    collectionNames.map((key) => [
      key,
      db
        .prepare('SELECT payload FROM ' + key + ' ORDER BY rowid')
        .all()
        .map((r) => JSON.parse(String(r.payload)) as unknown),
    ]),
  )
  const revision = Number(row.revision)
  ensure(
    row.profile !== null || (!revision && Object.values(collections).every((rows) => !rows.length)),
    '工作區缺少個人檔，請先復原。',
  )
  const library =
    row.profile === null
      ? null
      : new Library({ ...envelope, profile: JSON.parse(String(row.profile)), ...collections })
  const approvals = db
    .prepare('SELECT id,digest,approved FROM approvals ORDER BY id')
    .all() as unknown as Approval[]
  return {
    id: id,
    revision,
    library,
    approvals,
    stamp: fingerprint([id, revision, library?.data, approvals]),
  }
}

export function readRecovery(file: string) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    db.exec('PRAGMA trusted_schema=OFF; BEGIN')
    verify(db)
    const id = String(db.prepare('SELECT id FROM workspace WHERE singleton=1').get()?.id)
    ensure(/^[a-f0-9-]{36}$/.test(id), '備份識別不符。')
    const state = load(db, id)
    const library = ready(state)
    const versions = summaries(db)
      .reverse()
      .map((row) => readEdition(db, row.id))
    return { library, versions, stamp: state.stamp }
  } finally {
    db.close()
  }
}
export class Workspace {
  private readonly sql: DatabaseSync
  private readonly id: string
  private readonly checkFile: () => void
  readonly directory?: string
  constructor(home?: string) {
    const root = (this.directory = home === undefined ? undefined : rootDirectory(home))
    const file = root ? join(root, filename) : ':memory:'
    const marker = root ? join(root, identityName) : null
    const expected = marker && regular(marker) ? readFileSync(marker, 'utf8').trim() : null
    const create = !root || !regular(file)
    if (root) {
      for (const suffix of ['-journal', '-shm', '-wal']) regular(file + suffix)
      ensure(!create || expected === null, '找不到已建立的工作區，請先復原原有資料。')
      ensure(create || expected !== null, '找不到工作區識別，請勿直接替換資料庫。請從備份還原至新目錄。')
      if (create) closeSync(openSync(file, 'wx', 0o600))
    }
    const info = root ? regular(file) : null
    this.checkFile = () => {
      if (!root) return
      const now = regular(file)
      ensure(now && now.dev === info?.dev && now.ino === info.ino, '工作區檔案已變更，請重啟服務。')
      ensure(
        marker && regular(marker) && readFileSync(marker, 'utf8').trim() === this.id,
        '工作區識別已變更，請重新核對。',
      )
    }
    const db = (this.sql = new DatabaseSync(file))
    try {
      db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; PRAGMA trusted_schema=OFF;')
      if (create) initialize(db)
      verify(db)
      this.id = String(db.prepare('SELECT id FROM workspace WHERE singleton=1').get()?.id)
      ensure(
        /^[a-f0-9-]{36}$/.test(this.id) && (expected === null || this.id === expected),
        '工作區識別不符，請核對資料目錄及備份。',
      )
      if (marker && expected === null) writeFileSync(marker, this.id + '\n', { flag: 'wx', mode: 0o600 })
      if (root) chmodSync(file, 0o600)
    } catch (error) {
      db.close()
      throw storageError(error)
    }
  }
  close() {
    this.sql.close()
  }
  private transaction<T>(write: boolean, action: (state: State) => T) {
    this.checkFile()
    const db = this.sql
    try {
      db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN')
      const result = action(load(db, this.id))
      this.checkFile()
      db.exec('COMMIT')
      return result
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw storageError(error)
    }
  }
  read() {
    return this.transaction(false, (s) => s)
  }
  private save(current: Library | null, next: Library) {
    for (const key of collectionNames) {
      const old = new Map(current?.data[key].map((r) => [r.id, canonical(r)] as const))
      const ids = new Set(next.data[key].map((r) => r.id))
      ensure(
        [...old.keys()].every((id) => ids.has(id)),
        '不可在更新時移除其他紀錄。',
      )
      const upsert = this.sql.prepare(
        `INSERT INTO ${key}(id,payload) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload`,
      )
      for (const item of next.data[key]) {
        const payload = canonical(item)
        if (payload !== old.get(item.id)) upsert.run(item.id, payload)
      }
    }
    this.sql
      .prepare('UPDATE workspace SET profile=?,revision=revision+1 WHERE singleton=1')
      .run(canonical(next.data.profile))
  }
  change<T>(expected: string, run: (state: State) => Operation<T>): T {
    return this.transaction(true, (state) => {
      ensure(expected === state.stamp, '資料已更新，請重新載入後核對。')
      const op = run(state)
      if (op.kind === 'records') {
        if (op.next !== state.library) {
          this.save(state.library, op.next)
          for (const id of invalidApprovals(op.next, state.approvals))
            this.sql.prepare('DELETE FROM approvals WHERE id=?').run(id)
        }
      } else if (op.kind === 'edition') {
        insertEdition(this.sql, op.version)
      } else {
        this.sql.prepare('DELETE FROM approvals WHERE id=?').run(op.id)
        if (op.approval)
          this.sql
            .prepare('INSERT INTO approvals VALUES(?,?,?)')
            .run(op.id, op.approval.digest, op.approval.approved)
        this.sql.exec('UPDATE workspace SET revision=revision+1 WHERE singleton=1')
      }
      return op.result
    })
  }
  // Recovery runs in a new staging database. Validate each immutable edition
  // once without reloading the entire record graph for every application.
  restoreSnapshot(library: Library, versions: SavedEdition[]) {
    this.transaction(true, (state) => {
      ensure(!state.library && !state.revision && !summaries(this.sql).length, '只能還原至全新工作區。')
      this.save(null, library)
      for (const version of versions) insertEdition(this.sql, version)
    })
  }
  versions() {
    this.checkFile()
    return summaries(this.sql)
  }
  version(id: string) {
    this.checkFile()
    return readEdition(this.sql, id)
  }
  copyTo(file: string) {
    this.checkFile()
    this.sql.prepare('VACUUM INTO ?').run(file)
    this.checkFile()
  }
}
