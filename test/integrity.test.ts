import { describe, expect, it } from 'vitest'
import { fixture } from './fixture.ts'
import { Library } from '../src/core/library.ts'
import { snapshot } from '../src/core/snapshot.ts'
import { requireValid } from '../src/core/checks.ts'
import { resumeData } from '../src/core/selection.ts'
import { compose, markdown } from '../src/shared/compose.ts'
import { prepare, saveEntry } from '../src/core/intake.ts'
import { find } from '../src/core/search.ts'
import { siteBundle } from '../src/core/disclosure.ts'
import { createIndex } from '../src/core/index.ts'

const project = '03-projects/north/ls-title-search.md'
const multi = '03-projects/north/bk-catalogue.md'
const company = '02-employment/north.md'
const page = '09-website/catalogue.md'
const proof = '06-evidence/ls-search-performance.md'
const review = '06-evidence/2026-12-22-books-git-review.md'
const packet = (dir: string, key = 'system-analyst') =>
  markdown(compose(resumeData(new Library(dir, 'application')), 'resume', key).packet)
const dashboard = (dir: string) => new Library(dir, 'dashboard')

function measured() {
  const f = fixture()
  f.edit(
    project,
    'Improved title search by batching database reads.',
    'Reduced query latency by {{measurement}}.',
  )
  f.edit(
    proof,
    'evidence_status: corroborated',
    `evidence_status: verified
verified_on: "2026-12-23"
measurement:
  bullet_id: LS6
  value: "18%"
  basis: "Matched requests."
  verified_sentence: "Reduced query latency by 18%."`,
  )
  return f
}

describe('量度數字及證據的用途', () => {
  it('核實後仍須核對代入數字後的名稱和聯絡格式，保留有效長小數', () => {
    const { dir, read, write } = measured()
    const src = read(project)
    const original = read(proof)
    write(proof, original.replaceAll('18%', '1234567.8901'))
    expect(packet(dir)).toContain('1234567.8901')
    for (const start of ['Supported Studio ', 'Reference 1234-']) {
      write(
        project,
        src
          .replace('Reduced query latency by ', start)
          .replace('private_terms: [Pebble]', 'private_terms: [Pebble, Studio 1234]'),
      )
      write(proof, original.replace('Reduced query latency by ', start).replaceAll('18%', '1234'))
      expect(() => packet(dir)).toThrow('代入量度值')
      expect(snapshot(dashboard(dir)).claims.find((c) => c.id === 'LS6')?.text).toContain('[量度值待核]')
      expect(packet(dir, 'editor')).toContain('Wrote acceptance criteria')
    }
  })
  it('表單不會建立缺少證據的量度值原句', () => {
    const { dir } = fixture()
    expect(() =>
      prepare(dashboard(dir), {
        kind: 'claim',
        role: 'role-north-senior',
        project: 'project-ls',
        sentence: 'Indexing took {{measurement}} minutes.',
      }),
    ).toThrow('請移除大括號')
  })
  it('有核實日期也必須有對應的報告、已確認狀態、原項目連結和有效段落', () => {
    const { dir, read, write, edit } = measured()
    expect(packet(dir)).toContain('Reduced query latency by 18%.')
    const valid = read(proof)
    write(proof, valid.replace(/git_review: .+\n/, ''))
    expect(() => packet(dir)).toThrow('git_review')
    write(proof, valid.replace('#search', '#events'))
    expect(() => packet(dir)).toThrow('核對段落')
    write(proof, valid)
    edit(review, 'status: user-confirmed', 'status: draft')
    expect(() => packet(dir)).toThrow('尚未確認')
    edit(review, 'status: draft', 'status: user-confirmed')
    edit(review, 'gaps: []', 'gaps: [L02]')
    expect(() => packet(dir)).toThrow('待辦')
  })
  it('改寫或未綁定的舊數字只暫停受影響原句，亦未能通過全庫檢查', () => {
    const { dir, edit, write, read } = measured()
    const valid = read(proof)
    const source = read(project)
    for (const [sentence, evidence] of [
      [source.replace('Reduced query latency', 'Increased revenue'), valid],
      [source, valid.replace(/ {2}verified_sentence: .+\n/, '')],
      [source.replace('{{measurement}}', 'a measurable amount'), valid],
      [source, valid.replace('18%', '19%')],
    ]) {
      write(project, sentence)
      write(proof, evidence)
      const data = snapshot(dashboard(dir))
      expect(data.evidence.find((e) => e.id === 'result-search')).toMatchObject({
        level: 'pending-review',
        verified: null,
      })
      expect(data.claims.find((c) => c.id === 'LS6')?.text).not.toMatch(/18%|19%|\{\{/)
      expect(() => packet(dir)).toThrow('量度值')
      expect(() => requireValid(new Library(dir))).toThrow('量度值')
      expect(packet(dir, 'editor')).toContain('Wrote acceptance criteria')
    }
    write(proof, valid)
    write(project, source)
    edit(proof, 'No time was measured.', 'Timing review available.')
    const disputed = read(proof)
      .replace('result-search', 'result-challenge')
      .replace('gaps: []', 'gaps: [L02]')
      .replace(/evidence_status: verified[\s\S]+?git_review: [^\n]+/, 'evidence_status: disputed')
    write('06-evidence/ls-challenge.md', disputed)
    expect(() => packet(dir)).toThrow('爭議')
    expect(find(new Library(dir, 'browse'), 'LS6')).not.toContain('18%')
    expect(packet(dir, 'editor')).toContain('Wrote acceptance criteria')
  })
  it('核對清單的待辦不能當作已處理答覆', () => {
    const { dir, edit } = fixture()
    edit(project, 'gaps: []', 'gaps: []\nanswer_ids: [L02]')
    expect(() => new Library(dir)).toThrow('answer_ids')
    edit(project, 'answer_ids: [L02]', 'answer_ids: [M06]')
    expect(find(new Library(dir), 'M06')).toContain(project)
  })
  it('撤回核實可保留核對紀錄，爭議中的數字不再展示', () => {
    const { dir, edit } = measured()
    edit(proof, 'evidence_status: verified\nverified_on: "2026-12-23"', 'evidence_status: disputed')
    edit(proof, 'gaps: []', 'gaps: [L02]')
    const data = snapshot(dashboard(dir))
    expect(data.evidence.find((e) => e.id === 'result-search')?.level).toBe('disputed')
    expect(JSON.stringify(data)).not.toContain('18%')
    expect(() => packet(dir)).toThrow('爭議')
    expect(packet(dir, 'editor')).toContain('Wrote acceptance criteria')
  })
})

describe('分開網站和履歷的資料有效性', () => {
  it('損壞的私人網頁會顯示錯誤及阻止發佈，其他工作仍可繼續且不改寫索引', () => {
    const { dir, write, read, edit } = fixture()
    const view = snapshot(dashboard(dir))
    expect(view.stamp).toBe(new Library(dir, 'application').sourceStamp)
    write('INDEX.md', createIndex(dashboard(dir)))
    const index = read('INDEX.md')
    write(page, 'Broken page')
    const db = dashboard(dir)
    const next = snapshot(db)
    expect(next.stamp).toBe(view.stamp)
    expect(next.siteIssue).toContain(page)
    expect(next.sites).toEqual([])
    expect(next.health.some((item) => !item.ok && item.info.includes(page))).toBe(true)
    expect(() => new Library(dir)).toThrow(page)
    expect(() => siteBundle(new Library(dir, 'site'))).toThrow(page)
    expect(packet(dir)).toContain('Improved title search')
    const skill = { kind: 'skill', key: 'gardening', name: 'Gardening', group: 'Practice' }
    const { preview } = prepare(db, skill)
    expect(saveEntry(db, skill, preview.digest).indexed).toBe(false)
    expect(read('INDEX.md')).toBe(index)
    expect(dashboard(dir).sourceStamp).not.toBe(view.stamp)
    edit(project, 'Improved title search', 'Refined title search')
    expect(packet(dir)).toContain('Refined title search')
  })
  it('已登記客戶即使分成多行仍不可展示，不會在錯誤訊息中重現', () => {
    const { dir, edit } = fixture()
    edit(project, 'private_terms: [Pebble]', 'private_terms: [Pebble, Evening Studio]')
    edit(page, 'Readers can now', 'Evening\n\nStudio staff can now')
    expect(() => new Library(dir, 'site')).toThrow('含須檢查的名稱')
    expect(dashboard(dir).siteIssue).not.toContain('Evening')
  })
  it('自僱者的本人姓名只可用作履歷姓名及僱主，別名和公開文案仍受限制', () => {
    const { dir, edit } = fixture()
    edit(company, /North Archive/g, 'Morgan Lane')
    expect(() => packet(dir)).toThrow('含須檢查')
    edit(company, 'title: Library Engineer', 'title: Library Engineer\n    engagement: self-employed')
    expect(packet(dir)).toContain('Library Engineer (Self-employed) · Morgan Lane')
    edit(page, 'Readers can now', 'Morgan Lane can now')
    expect(() => new Library(dir, 'site')).toThrow('含須檢查')
    edit(company, 'private_terms: []', 'private_terms: [Morgan Lane]')
    expect(() => packet(dir)).toThrow('含須檢查')
  })
})

describe('任期和學歷日期', () => {
  it('連續任期可以交接，原句不可歸入不相交的職位，任期空檔不可作為參與日期', () => {
    const { dir, edit, read, write } = fixture()
    const base = read(multi)
    const use = (start: string, end: string) =>
      write(
        multi,
        base
          .replace('start_date: null', 'start_date: "' + start + '"')
          .replace('end_date: null', 'end_date: "' + end + '"'),
      )
    use('2024-12-31', '2025-01-01')
    expect(() => new Library(dir)).not.toThrow()
    use('2025-03', '2025-04')
    expect(() => new Library(dir)).toThrow('沒有重疊')
    edit(company, '2025-01', '2025-03')
    use('2025-01', '2025-02')
    expect(() => new Library(dir)).toThrow('任期空檔')
    use('2024-11', '2025-03')
    expect(() => new Library(dir)).toThrow('任期空檔')
    edit(company, '2025-03', '2025-01-02')
    use('2024-12', '2025-02')
    expect(() => new Library(dir)).toThrow('任期空檔')
    edit(company, '2025-01-02', '2025-01-01')
    expect(() => new Library(dir)).not.toThrow()
  })
  it('同僱主新增職位時預覽顯示兼任，明確選擇才結束前職，而且阻止重複職位', () => {
    const { dir, read } = fixture()
    const job = { kind: 'job', company: 'north', title: 'Senior Engineer', start: '2026-01', end: null }
    const before = read(company)
    const concurrent = prepare(dashboard(dir), job)
    expect(concurrent.preview.summary.join(' ')).toContain('任期重疊')
    expect(concurrent.candidate.roles.get('role-north-senior')?.ongoing).toBe(true)
    expect(() =>
      prepare(dashboard(dir), { ...job, title: ' Library   Engineer ', start: '2025-01' }),
    ).toThrow('已有相同職稱')
    expect(() =>
      prepare(dashboard(dir), { ...job, close: { role: 'role-north-java', end: '2025-12' } }),
    ).toThrow('只可結束')
    const change = { ...job, close: { role: 'role-north-senior', end: '2025-12' } }
    const { preview } = prepare(dashboard(dir), change)
    expect(preview.summary.join(' ')).toContain('結束原職位')
    expect(read(company)).toBe(before)
    saveEntry(dashboard(dir), change, preview.digest)
    const db = new Library(dir)
    expect(db.roles.get('role-north-senior')).toMatchObject({ ongoing: false, end_date: '2025-12' })
    expect(db.claims.get('LS6')?.role?.id).toBe('role-north-senior')
  })
  it('只知道畢業或開始月份時保留事實，不推測在讀或畢業狀態', () => {
    const { dir, edit } = fixture()
    const file = '05-education/bay.md'
    edit(file, 'start_date: "2018-09"', 'start_date: null')
    expect(packet(dir)).toContain('Diploma in Computing · Jun 2020')
    edit(file, 'end_date: "2020-06"', 'end_date: null')
    expect(packet(dir)).not.toContain('Diploma in Computing ·')
    edit(file, 'start_date: null', 'start_date: "2018-09"')
    expect(packet(dir)).toContain('Diploma in Computing · Started Sep 2018')
  })
})
