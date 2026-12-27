import { describe, it, expect } from 'vitest'
import { unlinkSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { Library } from '../src/core/library.ts'
import { snapshot } from '../src/core/snapshot.ts'
import { git } from '../src/core/history.ts'
import { template } from '../src/core/reader.ts'
import { release, siteBundle } from '../src/core/disclosure.ts'
import { newProject, manifest } from '../src/core/writing.ts'
import { fixture } from './fixture.ts'

const source = '03-projects/north/ls-title-search.md'
const site = '09-website/example.md'

describe('本機版本與網站審批', () => {
  it('即使舊紀錄已移除也不重用曾經提交的代號', () => {
    const { dir, commit } = fixture()
    git(dir, 'init', '-q')
    const path = newProject(new Library(dir), 'role-north-java', 'PA', 'portal')
    commit()
    unlinkSync(join(dir, path))
    commit()
    expect(() => newProject(new Library(dir), 'role-haven-intern', 'PA', 'second')).toThrow('曾用於')
  })
  it('也保留舊檔名的項目代號與僱主原句前綴', () => {
    const { dir, commit, write } = fixture()
    git(dir, 'init', '-q')
    const project = '03-projects/old-title.md'
    const employer = '02-employment/old-role.md'
    write(project, '---\ncode: "ZA"\n---\n')
    write(employer, '| **ZB1** | Example | — |\n')
    commit()
    for (const path of [project, employer]) unlinkSync(join(dir, path))
    commit()
    const db = new Library(dir)
    for (const code of ['ZA', 'ZB'])
      expect(() => newProject(db, 'role-haven-intern', code, 'portal')).toThrow('曾用於')
    expect(newProject(db, 'role-haven-intern', 'ZBC', 'portal')).toMatch(/zbc-portal.md$/)
  })
  it('來源搬檔前後都可按固定 ID 追溯', () => {
    const { dir, commit, read, write } = fixture()
    git(dir, 'init', '-q')
    const old = '03-projects/previous.md'
    renameSync(join(dir, source), join(dir, old))
    const before = commit()
    renameSync(join(dir, old), join(dir, source))
    const after = commit()
    const db = new Library(dir)
    for (const revision of [before, after]) {
      expect(db.history.project(revision, db.projects.get('LS')!)).toBe(read(source))
      const item = db.positions.get('system-analyst')!
      const copy = template(dir, 'cv-version')
        .replace('replace-resume-YYYY-MM-DD', 'system-analyst-resume-2026-12-27')
        .replace('position-replace', item.id)
        .replace('source_revision: null', 'source_revision: ' + revision)
        .replace('selected_on: null', 'selected_on: "2026-12-27"')
        .replace('bullet_ids: []', 'bullet_ids: [LS6]')
      const stored = '08-cv/system-analyst-resume-2026-12-27-v01.md'
      write(stored, copy)
      expect(new Library(dir).one('cv-version').source_revision).toBe(revision)
    }
  })
  it('選材版本從 v01 遞增，保留提交時的事實並拒絕未提交來源', () => {
    const { dir, commit, write, edit } = fixture()
    git(dir, 'init', '-q')
    const ref = commit()
    const db = new Library(dir, 'application')
    const create = () =>
      manifest(db, 'system-analyst', 'resume', ['EV1', 'LS6'], new Date('2026-12-26T19:00:00Z'))
    const first = create()
    expect(first.path).toBe('08-cv/system-analyst-resume-2026-12-27-v01.md')
    write(first.path, first.text)
    expect(create().path).toBe(first.path.replace('v01', 'v02'))
    edit(source, 'Improved title search', 'Refined title search')
    expect(create).toThrow('來源變更')
    expect(new Library(dir).one('cv-version').source_revision).toBe(ref)
    edit(first.path, '- LS6', '- ZZ99')
    expect(() => new Library(dir)).toThrow('歷史')
  })
  it('只輸出送審文字、批准資料及原始來源均符合的網站案例', () => {
    const { dir, write, read, commit } = fixture()
    git(dir, 'init', '-q')
    const ref = commit()
    const draft = template(dir, 'website-project')
      .replace('slug: replace', 'slug: example')
      .replace('project-xx', 'project-ls')
      .replace('bullet_ids: []', 'bullet_ids: [LS6]')
      .replace('source_revision: null', 'source_revision: ' + ref)
    const get = () => release(new Library(dir, 'site'), 'example')
    const bundle = () => siteBundle(new Library(dir, 'site'))
    const view = () => snapshot(new Library(dir, 'dashboard'))
    const state = () => view().sites.find((p) => p.slug === 'example')
    write(site, draft)
    expect(bundle()).toEqual({ version: 1, projects: [] })
    expect(() => siteBundle(new Library(dir, 'dashboard'))).toThrow('網站讀取範圍')
    expect(get).toThrow('未獲公開批准')
    write(site, draft.replace('private', 'public-review'))
    const review = commit()
    expect(get).toThrow('未獲公開批准')
    expect(bundle().projects).toEqual([])
    const approved = draft
      .replace('draft', 'user-confirmed')
      .replace('private', 'public')
      .replace('reviewed_on: null', 'reviewed_on: "2026-12-27"')
      .replace('[L02]', '[]')
      .replace('reviewed_revision: null', 'reviewed_revision: ' + review)
    write(site, approved)
    expect(get).toThrow('未提交')
    expect(bundle).toThrow('未提交')
    expect(state()).toMatchObject({ ready: false, current: true, issue: expect.stringContaining('未提交') })
    expect(view().health[0].ok).toBe(false)
    commit()
    expect(Object.keys(get())).toEqual(['slug', 'title', 'description', 'featured', 'body'])
    expect(JSON.stringify(get())).not.toContain(ref)
    expect(bundle()).toEqual({ version: 1, projects: [get()] })
    expect(state()).toMatchObject({ ready: true, current: true })
    expect(JSON.stringify(bundle())).not.toMatch(
      /\.md|project-ls|LS6|public-review|private_terms|source_revision/,
    )
    for (const leak of [
      'Pebble',
      'North Archive',
      'private@example.invalid',
      'https://example.invalid',
      'LS6',
      '50%',
    ]) {
      write(site, approved + leak)
      expect(() => new Library(dir, 'site')).toThrow()
    }
    write(site, approved + 'Different wording')
    commit()
    expect(get).toThrow('送審版本')
    expect(state()).toMatchObject({ ready: false, current: true, issue: expect.stringContaining('送審版本') })
    write(site, approved)
    commit()
    write(source, read(source) + '\nUpdated source\n')
    expect(get).toThrow('上游資料')
    expect(bundle).toThrow('上游資料')
    expect(state()).toMatchObject({
      ready: false,
      current: false,
      issue: expect.stringContaining('上游資料'),
    })
    expect(() => new Library(dir)).toThrow('上游資料')
  })
})
