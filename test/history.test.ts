import { it, describe, expect } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, statSync, symlinkSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { backup, restore } from '../src/storage/backup.ts'
import { Workspace, ready, readRecovery } from '../src/storage/workspace.ts'
import {
  recordPreview,
  recordSave,
  saveVersion,
  versionFile,
  reviewCase,
  setApproval,
  application,
} from '../src/service.ts'
import { siteBundle, release } from '../src/core/disclosure.ts'
import { example, fixture, temporary, sample, revise, add } from './fixture.ts'

function approve(store: Workspace) {
  const state = store.read()
  const { digest, eligible } = reviewCase(state, state.stamp, 'catalogue')
  expect(eligible).toBe(true)
  setApproval(store, state.stamp, 'catalogue', digest)
}
function publicItems(store: Workspace) {
  const state = store.read()
  return siteBundle(ready(state), state.approvals).projects
}

describe('Immutable editions and explicit publication', () => {
  it('keeps previous content and ordered selections independently of a renamed record', () => {
    const db = fixture(example())
    const before = db.read()
    const original = saveVersion(db, before.stamp, 'outreach', 'resume')
    const saved = db.versions()[0]
    expect(db.read().stamp).toBe(before.stamp)
    const edit = { kind: 'claim', id: 'OC1', text: 'Revised reading programme.' }
    const { digest } = recordPreview(before, before.stamp, 'edit', edit)
    recordSave(db, before.stamp, 'edit', edit, digest)
    expect(versionFile(db.version(saved.id))).toEqual(original)
    expect(original.text).not.toContain('Revised reading')
    expect(db.version(saved.id)).toMatchObject({
      source: before.stamp,
      ids: ['OC1'],
      packet: { name: 'Alex Taylor' },
    })
    expect(() => saveVersion(db, before.stamp, 'outreach', 'resume')).toThrow('已更新')
    const next = saveVersion(db, db.read().stamp, 'outreach', 'resume')
    expect(next.text).toContain('Revised reading programme')
    expect(db.versions()).toHaveLength(2)
    expect(next.filename).not.toBe(original.filename)
    expect(() => db.version('unknown')).toThrow('找不到')
  })
  it('rejects inconsistent selections before any version is stored', () => {
    const db = fixture()
    const s = db.read()
    for (const ids of [[], ['LS6', 'LS6'], ['EV4', 'EV7'], ['ZX11']]) {
      expect(() =>
        application(db, { key: 'system-analyst', format: 'cv', ids, stamp: s.stamp, output: 'version' }),
      ).toThrow()
    }
    expect(db.versions()).toEqual([])
  })
  it('rejects stale, altered and revoked proofs and exposes exactly the reviewed fields', () => {
    const db = fixture()
    const s = db.read()
    const proof = reviewCase(s, s.stamp, 'catalogue')
    expect(publicItems(db)).toEqual([])
    expect(() => release(ready(s), s.approvals, 'catalogue')).toThrow('批准')
    expect(() => setApproval(db, s.stamp, 'catalogue', '0'.repeat(64))).toThrow('無法批准')
    approve(db)
    expect(publicItems(db)).toEqual([proof.fields])
    expect(Object.keys(proof.fields).sort()).toEqual(['body', 'description', 'featured', 'slug', 'title'])
    expect(() => setApproval(db, s.stamp, 'catalogue', null)).toThrow('已更新')
    const current = db.read()
    setApproval(db, current.stamp, 'catalogue', null)
    expect(publicItems(db)).toEqual([])
    expect(() => setApproval(db, db.read().stamp, 'catalogue', null)).toThrow('尚未批准')
  })
  it('does not transfer permission on a private export, duplicate merge keeps local consent', () => {
    const db = fixture()
    approve(db)
    const state = db.read()
    const data = ready(state).data
    const second = fixture(data)
    expect(publicItems(second)).toEqual([])
    add(db, data)
    expect(db.read().stamp).toBe(state.stamp)
    expect(publicItems(db)).toHaveLength(1)
  })
  it('gating is scoped to the reviewed project, source, profile and evidence', () => {
    const store = fixture()
    approve(store)
    revise(store, (d) => {
      d.guides[0].notes = 'Reviewed privately.'
    })
    expect(publicItems(store)).toHaveLength(1)
    const prior = store.read()
    revise(store, (d) => {
      d.evidence.find((e) => e.id === 'result-search')!.notes = 'Reviewed using different records.'
    })
    const next = store.read()
    expect(next.approvals).toEqual([])
    expect(() => release(ready(next), prior.approvals, 'catalogue')).toThrow('重新審批')
    approve(store)
    revise(store, (d) => {
      d.claims.find((c) => c.id === 'LS6')!.text = 'Reviewed catalogue behaviour.'
    })
    expect(publicItems(store)).toEqual([])
    approve(store)
    revise(store, (d) => {
      d.profile.name = 'A New Name'
    })
    expect(publicItems(store)).toEqual([])
  })
  it('blocks incomplete approvals and still permits normal private review', () => {
    const doc = sample()
    doc.projects.find((p) => p.id === 'project-ls')!.status = 'needs-confirmation'
    const db = fixture(doc)
    const s = db.read()
    const proof = reviewCase(s, s.stamp, 'catalogue')
    expect(proof.eligible).toBe(false)
    expect(proof.fields.body).toContain('Readers')
    expect(() => setApproval(db, s.stamp, 'catalogue', proof.digest)).toThrow('無法批准')
  })
})

describe('Backup and independent recovery', () => {
  it('restores the private records and byte-identical editions, rotates identity and drops approvals', () => {
    const dir = temporary()
    const source = fixture(sample(), join(dir, 'source'))
    approve(source)
    const s = source.read()
    const original = saveVersion(source, s.stamp, 'system-analyst', 'cv')
    saveVersion(source, s.stamp, 'java-backend', 'resume', ['LO3', 'BK6', 'BK10'])
    const a = backup(source, s.stamp)
    const b = backup(source, s.stamp)
    expect(a.path).not.toBe(b.path)
    expect(a.versions).toBe(2)
    if (process.platform !== 'win32') expect(statSync(a.path).mode & 0o777).toBe(0o600)
    revise(source, (d) => {
      d.profile.name = 'Later Name'
    })
    const destination = join(dir, 'restored')
    const saved = readFileSync(a.path)
    const result = restore(a.path, destination)
    expect(result.versions).toBe(2)
    const restored = fixture(null, destination)
    const state = restored.read()
    expect(ready(state).data).toEqual(ready(s).data)
    expect(ready(source.read()).data.profile.name).toBe('Later Name')
    expect(state.approvals).toEqual([])
    expect(state.id).not.toBe(s.id)
    expect(state.stamp).not.toBe(s.stamp)
    expect(restored.versions()).toEqual(source.versions())
    expect(versionFile(restored.version(source.versions()[1].id))).toEqual(original)
    expect(() => restore(a.path, destination)).toThrow('目標已存在')
    expect(readFileSync(a.path)).toEqual(saved)
  })
  it('only restores into a blank database and rolls the whole snapshot back if one edition fails', () => {
    const source = fixture(example())
    const s = source.read()
    saveVersion(source, s.stamp, 'outreach', 'resume')
    const version = source.version(source.versions()[0].id)
    const staging = fixture(null)
    const before = staging.read()
    expect(() => staging.restoreSnapshot(ready(s), [version, version])).toThrow()
    expect(staging.versions()).toEqual([])
    expect(staging.read()).toEqual(before)
    staging.restoreSnapshot(ready(s), [version])
    const restored = staging.read()
    expect(restored.revision).toBe(1)
    expect(staging.version(version.id)).toEqual(version)
    expect(() => staging.restoreSnapshot(ready(s), [])).toThrow('全新工作區')
    expect(staging.read().stamp).toBe(restored.stamp)
  })
  it('requires a matching stamp and a dedicated backup directory', () => {
    const root = temporary()
    const store = fixture(example(), root)
    expect(() => backup(store, 'bad')).toThrow('已更新')
    mkdirSync(join(root, 'elsewhere'))
    symlinkSync(join(root, 'elsewhere'), join(root, 'backups'), 'dir')
    expect(() => backup(store, store.read().stamp)).toThrow('符號連結')
    const temp = fixture()
    expect(() => backup(temp, temp.read().stamp)).toThrow('示範')
  })
  it('rejects damaged, unsupported and foreign backups and never overwrites a target', () => {
    const dir = temporary()
    const bad = join(dir, 'bad.sqlite')
    const target = join(dir, 'target')
    writeFileSync(bad, 'Not a backup')
    expect(() => restore(bad, target)).toThrow('備份')
    const db = fixture(example(), join(dir, 'source'))
    const { path } = backup(db, db.read().stamp)
    const raw = new DatabaseSync(path)
    raw.exec('PRAGMA user_version=999')
    raw.close()
    expect(() => restore(path, target)).toThrow('版本')
    const foreign = join(dir, 'foreign.sqlite')
    new DatabaseSync(foreign).close()
    expect(() => restore(foreign, target)).toThrow('並非 Atlas')
    expect(() => restore(path, 'relative')).toThrow('絕對路徑')
    expect(() => new Workspace(join(dir, 'source', 'workspace.sqlite'))).toThrow()
    expect(() => statSync(target)).toThrow()
  })
  it('detects valid JSON with modified edition contents before publication or restore', () => {
    const dir = temporary()
    const store = fixture(example(), join(dir, 'workspace'))
    saveVersion(store, store.read().stamp, 'outreach', 'resume')
    const { path } = backup(store, store.read().stamp)
    const raw = new DatabaseSync(path)
    raw.exec("UPDATE editions SET content=json_set(content,'$.packet.name','Replaced')")
    raw.close()
    expect(() => readRecovery(path)).toThrow('版本的內容不符')
    expect(() => restore(path, join(dir, 'new'))).toThrow('版本的內容不符')
  })
})
