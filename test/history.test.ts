import { describe, it, expect } from 'vitest'
import { unlinkSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { Library } from '../src/core/library.ts'
import { snapshot } from '../src/core/snapshot.ts'
import { requireValid } from '../src/core/checks.ts'
import { resumeData } from '../src/core/selection.ts'
import { compose } from '../src/shared/compose.ts'
import { git } from '../src/core/history.ts'
import { template } from '../src/core/reader.ts'
import { release, siteBundle } from '../src/core/disclosure.ts'
import { newProject, manifest, saveIndex } from '../src/core/writing.ts'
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
    write(
      employer,
      '| **ZB1** | Example | — |\n|**ZC1**|Example|—|\n  |   **ZD1** | Example | — |\n- **ZE1** Example',
    )
    commit()
    for (const path of [project, employer]) unlinkSync(join(dir, path))
    commit()
    const db = new Library(dir)
    for (const code of ['ZA', 'ZB', 'ZC', 'ZD', 'ZE'])
      expect(() => newProject(db, 'role-haven-intern', code, 'portal')).toThrow('曾用於')
    expect(newProject(db, 'role-haven-intern', 'ZBC', 'portal')).toMatch(/zbc-portal.md$/)
  })
  it('忽略規則不能令證據在還原時消失，也不會自動加入私密資料', () => {
    const { dir, write, commit } = fixture()
    git(dir, 'init', '-q')
    write('.gitignore', '06-evidence/ls-search-performance.md\n01-profile/contact.md\n')
    commit()
    const save = () => manifest(new Library(dir, 'application'), 'system-analyst', 'resume', ['LS6'])
    expect(git(dir, 'status', '--porcelain')).toBe('')
    expect(save).toThrow('ls-search-performance.md 未收錄')
    expect(git(dir, 'ls-files', '--', '06-evidence/ls-search-performance.md', '01-profile/contact.md')).toBe(
      '',
    )
    write('.gitignore', '01-profile/contact.md\n')
    commit()
    expect(save().text).toContain('LS6')
  })
  it('緊貼或留白的表格可由乾淨副本還原，既有版本不能換成其他有效原句', () => {
    const { dir, write, edit, commit } = fixture()
    git(dir, 'init', '-q')
    edit(source, '| **LS6** |', '  |**LS6**|')
    edit(source, '| **LS7** |', '|    **LS7**    |')
    const ref = commit()
    const db = new Library(dir, 'application')
    const target = 'system-analyst'
    const ids = ['LS6', 'LS7']
    const saved = manifest(db, target, 'resume', ids)
    expect(() => manifest(db, target, 'resume', ['EV4', 'EV7'])).toThrow('擇一')
    write(saved.path, saved.text)
    commit()
    const restored = join(fixture().dir, 'copy')
    git(dir, 'clone', '-q', '--no-local', dir, restored)
    const copy = new Library(restored)
    const selection = copy.one('cv-version')
    expect(selection.source_revision).toBe(ref)
    expect(compose(resumeData(copy), selection.format, target, selection.bullet_ids)).toEqual(
      compose(resumeData(db), 'resume', target, ids),
    )
    edit(saved.path, '- LS7', '- LS8')
    expect(() => new Library(dir)).toThrow('不可改寫')
    commit()
    expect(() => new Library(dir)).toThrow('不可改寫')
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
  it('刪除已提交的清單後不重用舊版號，並繼續讀取舊式條列原句', () => {
    const { dir, read, write, commit } = fixture()
    git(dir, 'init', '-q')
    const original = read(source)
    write(
      source,
      original.replace(/## CV bullets[\s\S]*/, '## CV bullets\n\n- **LS6** Search performance.\n'),
    )
    const legacy = commit()
    write(source, original)
    commit()
    const create = () =>
      manifest(
        new Library(dir, 'application'),
        'system-analyst',
        'resume',
        ['LS6'],
        new Date('2026-12-26T19:00:00Z'),
      )
    const first = create()
    write(first.path, first.text.replace(/source_revision: [0-9a-f]+/, 'source_revision: ' + legacy))
    commit()
    expect(new Library(dir).one('cv-version').source_revision).toBe(legacy)
    unlinkSync(join(dir, first.path))
    commit()
    expect(create().path).toBe(first.path.replace('v01', 'v02'))
  })
  it('只輸出送審文字、批准資料及原始來源均符合的網站案例', () => {
    const { dir, write, read, commit } = fixture()
    git(dir, 'init', '-q')
    const ref = commit()
    const draft =
      template(dir, 'website-project')
        .replace('slug: replace', 'slug: example')
        .replace('project-xx', 'project-ls')
        .replace('bullet_ids: []', 'bullet_ids: [LS6]')
        .replace('source_revision: null', 'source_revision: ' + ref) +
      '\n\nAnonymous work.\nAdditional context.\n'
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
    expect(() => requireValid(new Library(dir))).toThrow('未提交')
    expect(bundle).toThrow('未提交')
    expect(state()).toMatchObject({ ready: false, current: true, issue: expect.stringContaining('未提交') })
    expect(view().health[0].ok).toBe(false)
    saveIndex(new Library(dir))
    commit()
    expect(requireValid(new Library(dir))).toContain('通過')
    expect(Object.keys(get())).toEqual(['slug', 'title', 'description', 'featured', 'body'])
    expect(get().body).toContain('Anonymous work.\nAdditional context.')
    expect(JSON.stringify(get())).not.toContain(ref)
    expect(bundle()).toEqual({ version: 1, projects: [get()] })
    expect(state()).toMatchObject({ ready: true, current: true })
    write(site, approved.replaceAll('\n', '\r\n'))
    expect(bundle).toThrow('換行格式')
    expect(state()?.ready).toBe(false)
    expect(() => requireValid(new Library(dir))).toThrow('換行格式')
    write(site, approved)
    expect(JSON.stringify(bundle())).not.toMatch(
      /\.md|project-ls|LS6|public-review|private_terms|source_revision/,
    )
    for (const leak of [
      'Pebble',
      'North Archive',
      'North\nArchive',
      'North \r\n  Archive',
      'Peb\nble',
      'North\u200b Archive',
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
    write(source, read(source).replace('\nUpdated source\n', ''))
    write(site, draft)
    saveIndex(new Library(dir))
    commit()
    expect(get).toThrow('未獲公開批准')
    expect(bundle().projects).toEqual([])
    expect(state()?.ready).toBe(false)
    expect(requireValid(new Library(dir))).toContain('通過')
  })
})
