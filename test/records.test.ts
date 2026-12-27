import { describe, it, expect } from 'vitest'
import { renameSync, symlinkSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { Library } from '../src/core/library.ts'
import { createIndex } from '../src/core/index.ts'
import { links, requireValid } from '../src/core/checks.ts'
import { template } from '../src/core/reader.ts'
import { contactPath } from '../src/core/layout.ts'
import { find, preview, timeline } from '../src/core/search.ts'
import { snapshot } from '../src/core/snapshot.ts'
import { newProject, saveIndex } from '../src/core/writing.ts'
import { fixture, root } from './fixture.ts'

const ls = '03-projects/north/ls-title-search.md'
const bk = '03-projects/north/bk-catalogue.md'
const ev = '03-projects/north/ev-events.md'
const employer = '02-employment/north.md'
const award = '06-evidence/bay-team-award.md'
const review = '06-evidence/2026-12-22-books-git-review.md'
const searchEvidence = '06-evidence/ls-search-performance.md'

describe('原始工作紀錄', () => {
  const db = new Library(root)
  it('檢查整庫及索引的永久書籤', () => {
    expect(requireValid(db)).toContain('通過')
    const index = createIndex(db)
    const anchors = [...index.matchAll(/<a id="p-([a-z]+)">/g)].map((m) => m[1].toUpperCase())
    expect(anchors.sort()).toEqual([...db.projects.keys()].sort())
    expect(index).toContain('BK1–BK8')
    expect(index).toContain('BK9–BK11')
    expect(timeline(db)).toContain('BK · Catalogue Maintenance')
  })
  it('查詢整個項目、單句、方向及覆核決定', () => {
    expect(find(db, 'bk')).toContain('BK9、BK10、BK11')
    expect(find(db, 'ls6')).toContain(searchEvidence)
    expect(find(db, 'LS6')).toContain('java-backend')
    expect(find(db, 'm06')).toContain('decisions.md#m06')
    expect(find(db, 'search-performance')).toContain(searchEvidence)
    expect(preview(db, 'technical-lead')).toContain('LS4')
    expect(() => find(db, 'no-such-example-term')).toThrow('沒有相符')
  })
  it('技能搜尋分開實作、背景及學業', () => {
    const matches = find(db, 'spring boot')
    expect(matches).toContain('實作　Clover')
    expect(matches).toContain('背景　Lantern')
    expect(matches).toContain('LO2')
    expect(matches).not.toContain('RS2')
    expect(find(db, 'python')).toContain('學業')
  })
  it('不把聯絡資料及本機匯出檔傳到瀏覽器', () => {
    const { dir, write, edit } = fixture()
    edit('01-profile/profile.md', /^full_name: .*$/m, 'full_name: Private Test Name')
    write('08-cv/exports/secret.md', 'invalid-private-output')
    write('09-website/build/private/index.md', 'broken')
    write(contactPath, 'private@example.invalid')
    for (const scope of ['application', 'work', 'site', 'dashboard', 'browse'] as const) {
      expect(new Library(dir, scope).of('contact')).toHaveLength(0)
    }
    const data = JSON.stringify(snapshot(new Library(dir, 'dashboard')))
    expect(data).not.toMatch(
      /private@example|private_terms|source_lines|profile_id|full_name|Private Test Name|:\/\/|invalid-private-output|\d+%/,
    )
    expect(() => new Library(dir)).toThrow('contact.md')
    expect(() => new Library(dir)).not.toThrow('private@example')
  })
  it('偵測失效的本機連結', () => {
    const { dir, write } = fixture()
    write('probe.md', '[ok](' + ls + '#cv-bullets)')
    expect(links(dir, true).errors).not.toContain('probe.md')
    write('probe.md', '[broken](' + ls + '#missing)')
    expect(links(dir, true).errors).toContain('probe.md')
  })
  it('連結的原句及整段代號範圍都要屬於目的檔案', () => {
    const { dir, write } = fixture()
    const records = new Library(dir)
    write('probe.md', '[LS5–8](' + ls + '#cv-bullets) [BK4、BK7–BK8](' + bk + '#cv-bullets)')
    expect(links(dir, true, records).errors.join()).not.toContain('probe.md')
    write('probe.md', '[LS5–8](' + bk + '#cv-bullets) [BK11–BK12](' + bk + '#cv-bullets)')
    const invalid = links(dir, true, records).errors
    expect(invalid).toContain('probe.md · LS6')
    expect(invalid).toContain('probe.md · BK12')
    write('probe.md', '[LS8–LS4](' + ls + '#cv-bullets)')
    expect(() => links(dir, true, records)).toThrow('範圍格式')
  })
  it('重建索引不跟隨指向原始資料的連結', () => {
    const { dir, read } = fixture()
    const db = new Library(dir)
    const original = read(ls)
    const path = join(dir, 'INDEX.md')
    unlinkSync(path)
    symlinkSync(ls, path)
    expect(() => saveIndex(db)).toThrow('普通檔案')
    expect(read(ls)).toBe(original)
    unlinkSync(path)
    saveIndex(db)
    saveIndex(db)
    expect(read('INDEX.md')).toEqual(createIndex(db))
  })
})

describe('命名與歸屬', () => {
  it('同一僱主及其他僱主均可有同名項目', () => {
    const { dir, read, write } = fixture()
    const roles = ['role-north-java', 'role-north-senior', 'role-cedar-consultant']
    for (const [i, code] of ['PA', 'PB', 'PC'].entries()) {
      const file = newProject(new Library(dir), roles[i], code, 'member-portal')
      expect(file).toBe(
        '03-projects/' + (i < 2 ? 'north' : 'cedar') + '/' + code.toLowerCase() + '-member-portal.md',
      )
      expect(read(file)).not.toContain('XX1')
    }
    const folder = '03-projects/north/'
    renameSync(join(dir, folder + 'pa-member-portal.md'), join(dir, folder + 'pa-profile-management.md'))
    write('04-skills/catalog.md', read('04-skills/catalog.md') + '| `pa` | Shared initials | Example |\n')
    const db = new Library(dir)
    expect(db.of('project').filter((p) => p.title === 'Member Portal')).toHaveLength(3)
    expect(find(db, 'pa')).toContain('Shared initials')
    expect(find(db, 'PA')).toContain('pa-profile-management.md')
    expect(createIndex(db)).toMatch(/id="p-pa".*pa-profile-management/)
    expect(find(db, 'member portal')).toContain('PC · Member Portal')
    expect(db.projects.get('PB')).toMatchObject({ status: 'draft', visibility: 'private' })
  })
  it('阻止重複代號、非法路徑及舊檔覆寫', () => {
    const { dir, read } = fixture()
    const db = new Library(dir)
    const create = (code: string, purpose = 'member-portal') =>
      newProject(db, 'role-north-java', code, purpose)
    for (const code of ['LS', 'ST', 'ls', 'P', 'PB1', '../bad']) expect(() => create(code)).toThrow()
    for (const purpose of ['../escape', 'a/b', 'bad space', 'clover'])
      expect(() => create('PA', purpose)).toThrow()
    const file = create('PA')
    const before = read(file)
    expect(() => create('PA')).toThrow()
    expect(() => create('PA', 'different-purpose')).toThrow()
    expect(read(file)).toBe(before)
  })
  it('阻止不同僱主重用相同編號', () => {
    const { dir, write, read } = fixture()
    const file = newProject(new Library(dir), 'role-north-java', 'PA', 'portal')
    write(
      '03-projects/haven/pa-new.md',
      read(file)
        .replace('project-pa', 'project-pb')
        .replace('employer-north', 'employer-haven')
        .replace('role-north-java', 'role-haven-intern'),
    )
    expect(() => new Library(dir)).toThrow('代號重複')
  })
  it.each([
    ['03-projects/ls-wrong.md', ls],
    ['03-projects/haven/ls-search.md', ls],
    ['03-projects/north/x/ls-search.md', ls],
    ['03-projects/north/xx-search.md', ls],
    ['06-evidence/old/bay-award.md', award],
    ['06-evidence/hill-award.md', award],
  ])('誤放的紀錄會被找到 %s', (bad, good) => {
    const { dir, read, write } = fixture()
    write(bad, read(good))
    unlinkSync(join(dir, good))
    expect(() => new Library(dir)).toThrow()
  })
  it('原始紀錄及展示範本填妥後可用', () => {
    const { dir, write, read } = fixture()
    const copy = (name: string) => template(dir, name)
    write('02-employment/replace.md', copy('employer'))
    write('03-projects/replace/xx-portal.md', copy('project').replace('employer-key.md', 'replace.md'))
    write('06-evidence/xx-example.md', copy('achievement'))
    write('07-positioning/replace.md', copy('positioning').replace('bullet_ids: []', 'bullet_ids: [XX1]'))
    write('09-website/replace.md', copy('website-project'))
    write('04-skills/catalog.md', read('04-skills/catalog.md') + copy('skill'))
    const db = new Library(dir)
    expect(db.claims.get('XX1')?.role?.id).toBe('role-replace')
    expect(db.skills.has('replace-id')).toBe(true)
    expect(preview(db, 'replace')).toContain('XX1')
  })
  it.each([
    ['README.md', 'type: project', 'type: broken'],
    ['README.md', '`replace-id`', '`Invalid_ID`'],
    ['outputs.md', 'selected_on: null', 'selected_on: invalid'],
    ['outputs.md', 'visibility: private', 'visibility: public'],
  ])('完整檢查會發現經歷庫內已失效的範本 %s %s', (guide, from, to) => {
    const { dir, edit } = fixture()
    edit('10-templates/' + guide, from, to)
    expect(() => requireValid(new Library(dir))).toThrow('範本')
  })
})

describe('格式、時間及證據約束', () => {
  it.each([
    [employer, 'ongoing: true', 'ongoing: true\n    ongoing: true'],
    [employer, 'end_date: null', 'end_date: "2026-11"'],
    [employer, 'start_date: "2023-08"', 'start_date: "2023-13"'],
    [employer, 'type: employer', 'type: project'],
    [bk, 'BK9: role-north-senior', 'BK9: role-haven-intern'],
    [bk, 'source: sample-source', 'source: unknown'],
    [ev, 'launch_date: null', 'launch_date: "2026-12"'],
    [ev, 'review-books-20261222#events', 'review-books-20261222#books'],
    [ev, 'review-books-20261222#events', 'review-books-20261222#missing'],
    [ls, '**LS6**', '**ZZ6**'],
    [ls, '**LS6**', '**LS5**'],
    [ls, '## CV bullets', '## CV bullet'],
    [ls, '| ID | 英文原句 | 對應技能 |', '| ID | 對應技能 | 英文原句 |'],
    ['01-profile/profile.md', '| Language | Proficiency |', '| Proficiency | Language |'],
    ['04-skills/catalog.md', '| `java` | Java |', '| java | Java |'],
    [ls, 'status: user-confirmed', 'status: user-confirmed\nunknown_key: 1'],
    ['03-projects/cedar/lo-library-loans.md', 'java, spring-boot, azure-ad |', 'angular |'],
    [
      '03-projects/cedar/lo-library-loans.md',
      'context_skill_ids: [angular]',
      'context_skill_ids: [spring-boot]',
    ],
    ['05-education/bay.md', '3.87 / 4.0', '5.00 / 4.0'],
    ['05-education/bay-map.md', 'education-bay', 'education-hill'],
    [searchEvidence, 'bullet_ids: [LS6]', 'bullet_ids: [EV4]'],
    [searchEvidence, 'evidence_status: corroborated', 'evidence_status: verified'],
    ['07-positioning/system-analyst.md', 'cv_extra_ids: [LS7', 'cv_extra_ids: [EV11'],
    ['07-positioning/system-analyst.md', 'summary_ids: [EV11', 'summary_ids: [RS3'],
    [contactPath, 'profile_id: profile-example', 'profile_id: missing'],
    [contactPath, 'visibility: private', 'visibility: public'],
  ])('拒絕 %s · %s', (file, from, to) => {
    const { dir, edit } = fixture()
    edit(file, from, to)
    expect(() => new Library(dir)).toThrow()
  })
  it('多份報告可使用相同錨點，成效證據仍引用原版本', () => {
    const { dir, read, edit, write } = fixture()
    const next = review.replace('22-books', '23-books')
    write(
      next,
      read(review)
        .replace('id: review-books-20261222', 'id: review-books-20261223')
        .replace('reviewed_on: "2026-12-22"', 'reviewed_on: "2026-12-23"'),
    )
    edit(ls, 'review-books-20261222#search', 'review-books-20261223#search')
    const db = new Library(dir)
    expect(db.reviews.get('project-ls')).toBe(next + '#search')
    expect(db.reviews.get('result-search')).toBe(review + '#search')
    edit(searchEvidence, 'review-books-20261222#search', 'review-books-20261223#search')
    expect(() => new Library(dir)).toThrow('核對版本')
  })
})
