import { describe, it, expect } from 'vitest'
import { Library } from '../src/core/library.ts'
import { resumeData } from '../src/core/selection.ts'
import { compose, markdown } from '../src/shared/compose.ts'
import { defaults } from '../src/shared/model.ts'
import { fixture, root } from './fixture.ts'

describe('英文履歷取材', () => {
  const db = new Library(root, 'application')
  const data = resumeData(db)
  for (const position of data.positions) {
    for (const format of ['cv', 'resume'] as const) {
      it(format + ' · ' + position.key + ' 只帶入有據的素材與公開欄位', () => {
        const { packet: doc } = compose(data, format, position.key)
        const ids = defaults(position, format)
        const used = ids.map((id) => db.claims.get(id)!)
        const rendered = doc.experience.flatMap((j) => j.projects.flatMap((p) => p.bullets))
        expect(rendered.sort()).toEqual(used.map((c) => c.text).sort())
        expect(doc.experience).toHaveLength(
          format === 'cv' ? db.jobs.length : new Set(used.map((c) => c.role?.id)).size,
        )
        const skills = position.skills.filter((key) => used.some((c) => c.skills.includes(key)))
        expect(doc.skills).toEqual(skills.map((k) => db.skills.get(k)!.name))
        expect(doc.summary).toBe(position.summary)
        expect(Object.keys(doc)).toEqual([
          'name',
          'summary',
          'skills',
          'experience',
          'education',
          'languages',
        ])
        for (const text of [JSON.stringify(doc), markdown(doc)]) {
          expect(text).toContain('Design Prize (team) for Community Map')
          expect(text).not.toMatch(
            /https?:|@|[0-9]%|SAMPLE123|Internal Badge|Studio Art|project-|source_revision|evidence_ref|contact\.md|\b(?:EV|BK|LS|LO|RS|MG|PN|ST|EX)\d+\b/,
          )
          for (const project of db.projects.values())
            for (const term of project.private_terms) expect(text).not.toContain(term)
        }
      })
    }
  }
  it('使用換句後的職位及技能，省略失去依據的簡介', () => {
    const out = compose(data, 'resume', 'java-backend', ['LO3', 'BK6', 'BK10'])
    expect(out.packet.summary).toBeNull()
    expect(out.missing.length).toBeGreaterThan(0)
    expect(out.packet.skills).toEqual(['API integration', 'Salesforce', 'Oracle Database'])
    expect(out.packet.experience.map((j) => j.title)).toEqual([
      'Library Engineer',
      'Systems Developer',
      'Application Assistant',
    ])
    expect(out.packet.experience[0].projects[0].title).toBe('Catalogue Maintenance')
    expect(out.packet.experience[1].projects[0].title).toBe('Catalogue Upgrade')
    expect(out.packet.experience[0].projects[0].bullets).toEqual([db.claims.get('BK10')!.text])
  })
  it('只在有關選句提示待覆核的佐證，核對事項不進成稿', () => {
    const withTeamCount = compose(data, 'resume', 'java-backend', ['EX13'])
    const other = compose(data, 'resume', 'java-backend', ['EX12'])
    const path = '06-evidence/ex-group-counts.md'
    expect(withTeamCount.warnings.join()).toContain(path)
    expect(other.warnings.join()).not.toContain(path)
    expect(markdown(withTeamCount.packet)).not.toContain(path)
  })
  it('相同匿名標題仍分開列出，警告不進成稿', () => {
    const copy = structuredClone(data)
    copy.claims.find((c) => c.id === 'BK9')!.title = copy.claims.find((c) => c.id === 'LS6')!.title
    const out = compose(copy, 'resume', 'system-analyst', ['BK9', 'LS6'])
    expect(out.packet.experience[0].projects).toHaveLength(2)
    expect(out.warnings.join()).toContain('相同匿名標題')
    expect(markdown(out.packet)).not.toMatch(/匿名標題|BK9|LS6/)
  })
  it('僱主層原句保持所屬職位，不虛構項目', () => {
    const { packet } = compose(data, 'resume', 'java-backend', ['ST1'])
    expect(packet.experience[0].projects[0]).toEqual({ title: null, bullets: [db.claims.get('ST1')!.text] })
  })
  it('拒絕衝突、重複、空白或不存在的選材', () => {
    for (const ids of [[], ['LS6', 'LS6'], ['EV7', 'EV4'], ['BK2', 'BK6'], ['ZZ4']]) {
      expect(() => compose(data, 'resume', 'system-analyst', ids)).toThrow()
    }
  })
  it('有爭議的證據和來源草稿禁止取材', () => {
    const { dir, edit } = fixture()
    edit('06-evidence/ls-search-performance.md', 'evidence_status: corroborated', 'evidence_status: disputed')
    edit('06-evidence/ls-search-performance.md', 'gaps: []', 'gaps: [L02]')
    edit('03-projects/cedar/lo-library-loans.md', /^status: .*$/m, 'status: draft')
    const blocked = resumeData(new Library(dir, 'application'))
    expect(() => compose(blocked, 'resume', 'java-backend', ['LS6'])).toThrow('爭議')
    expect(() => compose(blocked, 'resume', 'java-backend', ['LO2'])).toThrow('草稿')
    expect(compose(blocked, 'resume', 'java-backend', ['LS8']).ids).toEqual(['LS8'])
  })
  it.each(['Clover', 'private@example.invalid', 'https://example.invalid', '50%', '+852 8888 9999'])(
    '拒絕原句中的敏感文字 %s',
    (term) => {
      const { dir, edit } = fixture()
      edit('03-projects/cedar/lo-library-loans.md', 'Built the loan API', 'Built the ' + term + ' backend')
      expect(() => new Library(dir, 'application')).toThrow('聯絡資料')
      expect(() => new Library(dir, 'application')).not.toThrow(term)
    },
  )
})
