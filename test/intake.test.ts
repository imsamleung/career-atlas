import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  unlinkSync,
  symlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, it, expect } from 'vitest'
import { createVault } from '../src/core/setup.ts'
import { readVault, manifestName, standard } from '../src/core/format.ts'
import { Library } from '../src/core/library.ts'
import { requireValid } from '../src/core/checks.ts'
import { prepare, saveEntry, type Entry } from '../src/core/intake.ts'
import { saveIndex, newProject, manifest } from '../src/core/writing.ts'
import { snapshot } from '../src/core/snapshot.ts'
import { hasContact } from '../src/core/disclosure.ts'
import { compose, markdown } from '../src/shared/compose.ts'
import { resumeData } from '../src/core/selection.ts'
import { git } from '../src/core/history.ts'
import { selectVault, appRoot } from '../src/paths.ts'
import { fixture } from './fixture.ts'

const temporary: string[] = []
afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true })
})
function blank() {
  const scratch = mkdtempSync(join(tmpdir(), 'atlas-blank-'))
  temporary.push(scratch)
  const root = createVault(join(scratch, 'Private vault'), 'Alex Taylor', 'America/Toronto')
  const read = (file: string) => readFileSync(join(root, file), 'utf8')
  const write = (file: string, value: string) => writeFileSync(join(root, file), value)
  return { root, read, write }
}
const library = (root: string) => new Library(root, 'dashboard')
function add(root: string, entry: Entry) {
  const { preview } = prepare(library(root), entry)
  const saved = saveEntry(library(root), entry, preview.digest)
  expect(saved.indexed).toBe(true)
  return saved.path
}

const job = {
  kind: 'job',
  company: 'dawn',
  employer: 'Dawn Library',
  title: 'Community Coordinator',
  engagement: 'part-time',
  start: '2023-01',
  end: '2024-12',
  sentence: 'Scheduled book fairs.',
  code: 'WR',
} as const
const role = 'role-dawn-01'
const project = {
  kind: 'project',
  role,
  code: 'FT',
  purpose: 'reading-day',
  title: 'Festival',
  anonymous: 'Literacy Festival',
  delivery: 'completed',
  sentence: 'Invited local authors.',
} as const

describe('Career Vault v1', () => {
  it('a fresh vault has one owner, no fictional employment, and no hidden prerequisites', () => {
    const { root } = blank()
    const db = new Library(root)
    expect(selectVault(root)).toBe(root)
    expect(db.records.size).toBe(1)
    expect(requireValid(db)).toContain('0 個方向')
    const data = snapshot(library(root))
    expect(data).toMatchObject({
      jobs: [],
      skills: [],
      education: [],
      languages: [],
      positions: [],
      sites: [],
      versioned: false,
    })
    expect(data.health[1].info).toContain('未進行')
    expect(readVault(root)).toMatchObject({ version: 1, timezone: 'America/Toronto' })
    const doc = standard()
    const kinds = (doc.record.oneOf as { properties: { type: { const: string } } }[]).map(
      (d) => d.properties.type.const,
    )
    expect(kinds.sort()).toEqual(Object.values(doc.folders).flat().sort())
    expect(standard().manifest.properties).toHaveProperty('version')
    expect(() => createVault(root, 'Other owner')).toThrow('已存在')
    expect(() => createVault(join(root, 'nested'), 'Other owner')).toThrow('另一個經歷庫')
    expect(() => createVault(join(appRoot, 'test-vault'), 'Other owner')).toThrow('程式目錄')
    expect(() => createVault(join(root, '..', 'other'), 'Other owner', 'unknown/zone')).toThrow('時區')
  })
  it('a valid version and profile alone can be read without a README, registry, index or unused directories', () => {
    const { root } = blank()
    unlinkSync(join(root, 'README.md'))
    unlinkSync(join(root, 'INDEX.md'))
    unlinkSync(join(root, '00-governance/decisions.md'))
    expect(requireValid(new Library(root))).toContain('1 份 Markdown')
    saveIndex(new Library(root))
    expect(requireValid(new Library(root))).toContain('2 份 Markdown')
  })
  it.each([
    ['version: 1', 'version: 2'],
    ['version: 1', 'version: 1\nversion: 1'],
    ['timezone: America/Toronto', 'timezone: invalid'],
    ['version: 1', 'version: 1\ncustom: unknown'],
  ])('refuses incompatible metadata %s', (from, to) => {
    const { root, read, write } = blank()
    write(manifestName, read(manifestName).replace(from, to))
    expect(() => selectVault(root)).toThrow()
    expect(() => new Library(root)).toThrow()
  })
  it('refuses symlinked top-level directories even before they have any records', () => {
    const { root } = blank()
    symlinkSync(join(root, '00-governance'), join(root, '07-positioning'), 'dir')
    expect(() => new Library(root)).toThrow('符號連結')
  })
  it('permits a single role to form a résumé with no projects, languages, education, or skill catalog', () => {
    const { root } = blank()
    add(root, job)
    add(root, { kind: 'position', title: 'Library outreach', key: 'outreach', primary: ['WR1'] })
    const result = compose(resumeData(new Library(root, 'application')), 'resume', 'outreach')
    expect(markdown(result.packet)).toContain('Community Coordinator (Part-time)')
    expect(markdown(result.packet)).not.toMatch(/Languages|Education|Skills|WR1/)
    expect(requireValid(new Library(root))).toContain('1 個方向')
    expect(newProject(new Library(root), role, 'FO', 'outreach')).toBe('03-projects/dawn/fo-outreach.md')
    expect(new Library(root).projects.get('FO')?.status).toBe('draft')
  })
})

describe('Private record intake', () => {
  it('writes an entire non-technical career from scratch and pins existing claims before a promotion', () => {
    const { root, read } = blank()
    add(root, { kind: 'skill', name: 'Facilitation', key: 'facilitation', group: 'People' })
    add(root, { kind: 'skill', name: 'Languages', key: 'languages', group: 'Communication' })
    add(root, { kind: 'skill', name: 'Event planning', key: 'events', group: 'People' })
    add(root, { ...job, skills: ['events'] })
    add(root, {
      kind: 'job',
      company: 'dawn',
      title: 'Service Manager',
      start: '2025-01',
      end: null,
      code: 'WR',
      sentence: 'Oversaw community grants.',
    })
    add(root, project)
    add(root, {
      kind: 'claim',
      role,
      project: 'project-ft',
      sentence: 'Welcomed attendees.',
      skills: ['facilitation'],
    })
    add(root, {
      kind: 'claim',
      role: 'role-dawn-02',
      code: 'WR',
      sentence: 'Hired assistants.',
      skills: ['languages'],
    })
    add(root, { kind: 'education', key: 'arts', title: 'City School', qualification: 'Diploma in Design' })
    add(root, { kind: 'evidence', key: 'rota', title: 'Festival records', note: 'Rota only.', claim: 'FT2' })
    add(root, {
      kind: 'position',
      title: 'Community services',
      key: 'community',
      primary: ['WR2', 'FT2'],
      extra: ['WR1'],
      alternatives: ['WR3'],
    })
    add(root, {
      kind: 'website',
      project: 'project-ft',
      title: 'Community day',
      key: 'outreach',
      description: 'Reading for all.',
      body: 'Helped with a local event.',
      claims: ['FT2'],
    })
    const db = new Library(root)
    expect(requireValid(db)).toContain('5 句素材')
    expect(db.claims.get('WR1')?.role?.id).toBe(role)
    expect(db.claims.get('WR2')?.role?.id).toBe('role-dawn-02')
    expect(db.skills.get('events')?.group).toBe('People')
    expect(db.skills.get('languages')?.group).toBe('Communication')
    expect(db.one('achievement').evidence_status).toBe('needs-confirmation')
    expect(db.one('website-project').visibility).toBe('private')
    expect(read('INDEX.md')).toContain('#cv-bullets')
    const cv = compose(resumeData(db), 'cv', 'community')
    expect(markdown(cv.packet)).toContain('Other responsibilities')
    expect(cv.packet.skills).toEqual(['Facilitation', 'Event planning'])
    expect(cv.packet.experience[0].title).toBe('Service Manager')
    expect(cv.warnings.length).toBeGreaterThan(0)
    expect(JSON.stringify(snapshot(library(root)))).not.toContain('Helped with a local event.')
  })
  it('previews without writing, rejects replay and stale input, and preserves manual index edits', () => {
    const { root, read, write } = blank()
    const initial = readdirSync(root)
    const p = prepare(library(root), job).preview
    expect(readdirSync(root)).toEqual(initial)
    expect(() => saveEntry(library(root), { ...job, title: 'Changed title' }, p.digest)).toThrow('重新預覽')
    write('INDEX.md', read('INDEX.md') + '\nPersonal edit\n')
    expect(saveEntry(library(root), job, p.digest).indexed).toBe(false)
    expect(read('INDEX.md')).toContain('Personal edit')
    expect(() => saveEntry(library(root), job, p.digest)).toThrow()
    const claim = { kind: 'claim', role, code: 'WR', sentence: 'Led library tours.' }
    const { preview } = prepare(library(root), claim)
    write(p.path, read(p.path) + '\nPrivate note under review.\n')
    expect(() => saveEntry(library(root), claim, preview.digest)).toThrow('重新預覽')
    expect(read(p.path)).toContain('Private note under review.')
  })
  it('does not accept arbitrary paths, raw content, forged verification or automatic public release', () => {
    const { root } = blank()
    add(root, job)
    add(root, project)
    for (const input of [
      { ...job, path: '../notes.md' },
      { ...job, company: '../../escape' },
      { ...project, purpose: '../escape' },
      { kind: 'evidence', key: 'test', title: 'Proof', note: 'Claim', claim: 'FT1', verified: true },
      { kind: 'claim', role, project: 'project-ft', sentence: 'Private contact: private@example.invalid' },
      {
        kind: 'website',
        key: 'test',
        title: 'Example',
        description: 'Only an example.',
        body: 'Community',
        claims: ['FT1'],
        project: 'project-ft',
        visibility: 'public',
      },
      { kind: 'position', title: 'My target', key: 'my-target', primary: ['MISSING1'] },
    ])
      expect(() => prepare(library(root), input)).toThrow()
    expect(new Library(root).records.size).toBe(3)
  })
  it('keeps the full selection date in the vault timezone', () => {
    const { dir, edit, commit } = fixture()
    edit(manifestName, 'Asia/Hong_Kong', 'America/Toronto')
    git(dir, 'init', '-q')
    commit()
    const saved = manifest(
      new Library(dir, 'application'),
      'system-analyst',
      'resume',
      ['LS6'],
      new Date('2026-01-01T02:00:00Z'),
    )
    expect(saved.path).toContain('2025-12-31')
    edit(manifestName, 'America/Toronto', 'UTC')
    expect(() => manifest(new Library(dir, 'application'), 'system-analyst', 'resume', ['LS6'])).toThrow(
      '來源變更',
    )
  })
})

describe('可核對的經歷與私隱界線', () => {
  it('私人分工和佐證可分段，拒絕插入 Markdown 標題、連結及多行原句', () => {
    const { root, read } = blank()
    add(root, job)
    const notes = 'Organised workshops.\r\n\r\nCounted public sessions.'
    const source = add(root, { ...project, contribution: notes })
    expect(read(source)).toContain('Organised workshops.\n\nCounted public sessions.')
    const proof = add(root, { kind: 'evidence', key: 'sessions', claim: 'FT1', title: 'Report', note: notes })
    expect(read(proof)).toContain('Organised workshops.\n\nCounted public sessions.')
    for (const note of [
      'First line.\n# Heading',
      'First line.\n## CV bullets',
      '[label](path)',
      'First line.\n| row |',
    ]) {
      expect(() =>
        prepare(library(root), { kind: 'evidence', key: 'next', title: 'Next', claim: 'FT1', note }),
      ).toThrow('支持的範圍及限制')
    }
    expect(() =>
      prepare(library(root), { kind: 'claim', role, code: 'WR', sentence: 'Line one.\nLine two.' }),
    ).toThrow('只限單行')
  })
  it('在項目建立後新增原句也會保存直接使用的職位技能', () => {
    const { root } = blank()
    add(root, { kind: 'skill', key: 'outreach', group: 'Events', name: 'Outreach' })
    add(root, { ...job, skills: ['outreach'] })
    add(root, project)
    add(root, {
      kind: 'claim',
      project: 'project-ft',
      role,
      sentence: 'Ran the information desk.',
      skills: ['outreach'],
    })
    expect(library(root).projects.get('FT')?.skill_ids).toEqual(['outreach'])
  })
  it('支援跨地區的常見聯絡格式，仍保留正常的任期及技術版本', () => {
    for (const text of [
      '+1 (415) 555-0199',
      '020 7946 0958',
      '+44 20 7946 0958',
      '+852 8888 9999',
      'alex@example.invalid',
      'example.co.uk',
      'tel:1234',
      '個人 ８８８８－９９９９',
    ])
      expect(hasContact(text), text).toBe(true)
    for (const text of [
      '2022-03 – 2025-04',
      '2024-11-23',
      'OpenJDK 17.0.3',
      '3,420 participants',
      'ASP.NET Core',
      'VB.NET',
    ])
      expect(hasContact(text), text).toBe(false)
  })
  it('空的 Git 倉庫仍可新增原句，但要有首次提交才可鎖定版本', () => {
    const { root } = blank()
    git(root, 'init', '-q')
    expect(snapshot(library(root)).versioned).toBe(false)
    add(root, job)
    expect(library(root).claims.has('WR1')).toBe(true)
  })
  it('保留舊來源、其他章節、註解及行尾，不重複加入同一原句', () => {
    const { root, read, write } = blank()
    const path = add(root, job)
    const register = '00-governance/decisions.md'
    write(register, read(register) + '| `notes` | Prior records |\n')
    write(
      path,
      (
        read(path).replace('source: owner', 'source: notes # preserve this note') +
        '\n## Follow-up\n\nNext appointment\n\n## Private notes\n\nPersonal contact\n\n## Internal\n\nInternal materials\n'
      ).replaceAll('\n', '\r\n'),
    )
    const input = { kind: 'claim', role, code: 'WR', sentence: 'Supported training.' } as const
    expect(prepare(library(root), input).preview.summary).toContain('附加來源 · 本人陳述')
    add(root, input)
    const saved = read(path)
    expect(saved).toContain('source: notes # preserve this note')
    expect(saved).toContain('**WR2** | Supported training. | — |\r\n\r\n## Follow-up')
    expect(saved).not.toMatch(/(?<!\r)\n/)
    expect(library(root).one('employer').additional_sources).toEqual(['owner'])
    const view = JSON.stringify(snapshot(library(root)))
    expect(view).toContain('Next appointment')
    expect(view).not.toMatch(/Personal contact|Internal materials|preserve this note/)
    expect(() => prepare(library(root), { ...input, sentence: '  supported   TRAINING.  ' })).toThrow(
      '相同原句',
    )
    expect(read(path)).toBe(saved)
  })
  it('項目參與日期、個人分工及匿名標題各有歸屬，可以處理同名項目', () => {
    const { root } = blank()
    add(root, job)
    expect(() => prepare(library(root), { ...project, start: '2022-01' })).toThrow('早於任期')
    add(root, {
      ...project,
      start: '2023-03',
      end: '2023-06',
      responsibility: 'Lead',
      contribution: 'Private coordination log.',
    })
    add(root, { ...project, code: 'FZ', sentence: 'Printed event flyers.' })
    expect(() => prepare(library(root), { ...project, purpose: 'other' })).toThrow('代號')
    add(root, { kind: 'position', key: 'events', title: 'Events', primary: ['FT1', 'FZ1'] })
    const data = resumeData(new Library(root, 'application'))
    expect(data.projects.find((p) => p.code === 'FT')).toMatchObject({
      start: '2023-03',
      end: '2023-06',
      role: 'Lead',
    })
    const result = compose(data, 'resume', 'events')
    expect(result.packet.experience[0].projects).toHaveLength(2)
    expect(markdown(result.packet)).not.toContain('Private coordination log')
    expect(result.warnings.join()).toContain('相同匿名標題')
  })
  it('新原句依據本機歷史跳過刪除的代號', () => {
    const { dir, edit, commit, read, write } = fixture()
    git(dir, 'init', '-q')
    const path = '03-projects/north/ls-title-search.md'
    const old = read(path)
    commit()
    const db = library(dir)
    const next = db.history.nextClaim('LS', [...db.claims.keys()])
    edit(path, /\| \*\*LS6\*\*[^\n]*/, '$&\n| **' + next + '** | Historical example. | — |')
    commit()
    write(path, old)
    commit()
    const current = library(dir)
    expect(current.history.nextClaim('LS', [...current.claims.keys()])).toEqual(
      'LS' + (Number(next.slice(2)) + 1),
    )
  })
  it('唯一數據來源可產生有依據的百分比，未核實、無口徑或錯配即拒絕', () => {
    const { root, read, write } = blank()
    add(root, job)
    const source = add(root, project)
    const proof = add(root, {
      kind: 'evidence',
      key: 'survey',
      claim: 'FT1',
      title: 'Survey report',
      note: 'Scope and exclusions.',
    })
    add(root, { kind: 'position', title: 'Events', key: 'events', primary: ['FT1'] })
    const register = '00-governance/decisions.md'
    write(register, read(register) + '| `survey` | Archived attendance report |\n')
    write(source, read(source).replace(project.sentence, 'Raised participation by {{measurement}}.'))
    const packet = () => compose(resumeData(new Library(root, 'application')), 'resume', 'events').packet
    expect(packet).toThrow('量度值')
    const verified = read(proof).replace(
      'evidence_status: needs-confirmation',
      [
        'evidence_status: verified',
        'verified_on: "2025-06-18"',
        'evidence_ref: survey',
        'measurement:',
        '  bullet_id: FT1',
        '  value: "18%"',
        '  verified_sentence: "Raised participation by 18%."',
        '  basis: "Twelve matched sessions in two seasons."',
      ].join('\n'),
    )
    write(proof, verified)
    expect(markdown(packet())).toContain('Raised participation by 18%.')
    expect(markdown(packet())).not.toMatch(/matched sessions|survey|measurement/)
    for (const broken of [
      verified.replace('evidence_ref: survey', 'evidence_ref: owner'),
      verified.replace('2025-06-18', 'not-a-day'),
      verified.replace('evidence_status: verified', 'evidence_status: corroborated'),
      verified.replace('bullet_id: FT1', 'bullet_id: WR1'),
      verified.replace('18%', 'fake'),
      verified.replace('18%', '19%'),
      verified.replace(/ {2}verified_sentence: .+/, ''),
      verified.replace(/ {2}basis: .+/, ''),
    ]) {
      write(proof, broken)
      expect(packet).toThrow()
    }
  })
})
