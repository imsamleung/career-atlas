import { describe, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import {
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { appRoot } from '../src/paths.ts'
import { Workspace, ready } from '../src/storage/workspace.ts'
import { Library } from '../src/core/library.ts'
import { collectionNames } from '../src/core/schema.ts'
import { importApply, importPreview, recordSave, recordPreview } from '../src/service.ts'
import { temporary, add, fixture, example, sample } from './fixture.ts'

describe('Local workspaces', () => {
  it('uses owner-only storage, distinct schema and typed rows with no fixture data on first open', () => {
    const dir = join(temporary(), 'with spaces', '職涯')
    const db = fixture(null, dir)
    const file = join(dir, 'workspace.sqlite')
    const marker = join(dir, 'workspace.id')
    const state = db.read()
    expect(state).toMatchObject({ revision: 0, library: null, approvals: [] })
    expect(readFileSync(marker, 'utf8').trim()).toBe(state.id)
    if (process.platform !== 'win32') {
      expect(statSync(dir).mode & 0o777).toBe(0o700)
      for (const path of [file, marker]) expect(statSync(path).mode & 0o777).toBe(0o600)
    }
    add(db, sample())
    const raw = new DatabaseSync(file, { readOnly: true })
    try {
      expect(raw.prepare('PRAGMA application_id').get()?.application_id).toBe(0x43415432)
      expect(raw.prepare('PRAGMA user_version').get()?.user_version).toBe(1)
      expect(raw.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok')
      expect(raw.prepare('PRAGMA foreign_key_check').all()).toEqual([])
      const rows = ready(db.read()).data
      for (const type of collectionNames)
        expect(
          raw
            .prepare('SELECT id FROM ' + type + ' ORDER BY rowid')
            .all()
            .map((r) => r.id),
        ).toEqual(rows[type].map((r) => r.id))
    } finally {
      raw.close()
    }
  })
  it('persists the same identity, revision, order and normalized records across a full reopen', () => {
    const dir = temporary()
    const first = new Workspace(dir)
    add(first, sample())
    const state = first.read()
    first.close()
    const second = fixture(null, dir)
    expect(second.read().stamp).toBe(state.stamp)
    expect(second.read().id).toBe(state.id)
    expect(ready(second.read()).data).toEqual(ready(state).data)
  })
  it('checks revision under the write lock across two independent connections', () => {
    const directory = temporary()
    const a = fixture(example(), directory)
    const b = fixture(null, directory)
    const initial = b.read()
    const incoming = example('extend')
    const plan = importPreview(initial, initial.stamp, incoming)
    const entry = { kind: 'skill', name: 'Welcoming', group: 'Community' }
    const preview = recordPreview(initial, initial.stamp, 'entry', entry)
    recordSave(a, initial.stamp, 'entry', entry, preview.digest)
    expect(() => importApply(b, initial.stamp, incoming, plan.digest!)).toThrow('資料已更新')
    expect(ready(b.read()).claims.size).toBe(1)
    expect(b.read().stamp).toBe(a.read().stamp)
    add(b, incoming)
    expect(ready(a.read()).skills.has('welcoming')).toBe(true)
    expect(ready(a.read()).claims.size).toBe(2)
  })
  it('rolls back an early insertion if the final part of a batch cannot be written', () => {
    const dir = temporary()
    const store = fixture(example(), dir)
    const current = store.read()
    const raw = new DatabaseSync(join(dir, 'workspace.sqlite'))
    try {
      raw.exec(
        "CREATE TRIGGER test_stop BEFORE INSERT ON positions BEGIN SELECT RAISE(ABORT,'simulated interruption'); END",
      )
      expect(() => add(store, example('extend'))).toThrow('資料庫')
      expect(raw.prepare("SELECT count(*) AS n FROM claims WHERE id='OC2'").get()?.n).toBe(0)
      expect(store.read().stamp).toBe(current.stamp)
      raw.exec('DROP TRIGGER test_stop')
      expect(add(store, example('extend')).added).toBe(2)
    } finally {
      raw.close()
    }
  })
  it('recovers after a writer exits in the middle of a real SQLite transaction', () => {
    const dir = temporary()
    const store = new Workspace(dir)
    add(store, example())
    const old = store.read()
    store.close()
    const child = spawnSync(process.execPath, [
      '--input-type=module',
      '-e',
      `
       import {DatabaseSync} from 'node:sqlite'
       const db=new DatabaseSync(process.argv[1])
       db.exec('BEGIN IMMEDIATE; UPDATE workspace SET revision=100; DELETE FROM positions;')
       process.exit(21)
    `,
      join(dir, 'workspace.sqlite'),
    ])
    expect(child.status).toBe(21)
    const reopened = fixture(null, dir)
    expect(reopened.read().stamp).toBe(old.stamp)
    expect(ready(reopened.read()).positions.has('outreach')).toBe(true)
  })
  it('cannot quietly drop a record in an update', () => {
    const store = fixture(example())
    const before = store.read()
    const data = ready(before).data
    data.positions = []
    expect(() =>
      store.change(before.stamp, () => ({ kind: 'records', next: new Library(data), result: null })),
    ).toThrow('不可')
    expect(store.read().stamp).toBe(before.stamp)
  })
  it('does not silently adopt a foreign or unsupported database', () => {
    const dir = temporary()
    const file = join(dir, 'workspace.sqlite')
    const marker = join(dir, 'workspace.id')
    const db = new Workspace(dir)
    db.close()
    const raw = new DatabaseSync(file)
    raw.exec('PRAGMA user_version=2')
    raw.close()
    expect(() => new Workspace(dir)).toThrow('版本不相容')
    const next = new DatabaseSync(file)
    next.exec('PRAGMA application_id=42')
    next.close()
    const before = readFileSync(file)
    expect(() => new Workspace(dir)).toThrow('並非 Atlas')
    expect(readFileSync(file)).toEqual(before)
    unlinkSync(marker)
    expect(() => new Workspace(dir)).toThrow('識別')
    expect(existsSync(marker)).toBe(false)
  })
  it('detects a changed or missing file and rejects restoration to an existing path', () => {
    const dir = temporary()
    const file = join(dir, 'workspace.sqlite')
    const db = fixture(example(), dir)
    renameSync(file, join(dir, 'moved.sqlite'))
    expect(() => db.read()).toThrow('已變更')
    expect(() => new Workspace(dir)).toThrow('找不到已建立')
    expect(existsSync(file)).toBe(false)
    const otherDir = temporary()
    const other = new Workspace(otherDir)
    other.close()
    renameSync(join(otherDir, 'workspace.sqlite'), file)
    expect(() => db.read()).toThrow('已變更')
    expect(() => new Workspace(dir)).toThrow('識別不符')
  })
  it('requires dedicated absolute storage outside the application and ignores links', () => {
    expect(() => new Workspace('relative')).toThrow('程式目錄')
    expect(() => new Workspace(join(appRoot, 'forbidden-workspace'))).toThrow('程式目錄')
    const dir = temporary()
    const folder = join(dir, 'symlink')
    symlinkSync(temporary(), folder, 'dir')
    expect(() => new Workspace(folder)).toThrow('符號連結')
    const file = join(dir, 'existing')
    writeFileSync(file, 'private')
    for (const link of ['workspace.sqlite', 'workspace.id', 'workspace.sqlite-wal']) {
      const root = join(dir, 'case-' + link)
      mkdirSync(root)
      symlinkSync(file, join(root, link))
      expect(() => new Workspace(root)).toThrow('普通檔案')
    }
    linkSync(file, join(dir, 'workspace.sqlite'))
    expect(() => new Workspace(dir)).toThrow('普通檔案')
    expect(readFileSync(file, 'utf8')).toBe('private')
  })
})
