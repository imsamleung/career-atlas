import { describe, expect, it } from 'vitest'
import { fixture, sample, example } from './fixture.ts'
import { Library } from '../src/core/library.ts'
import { prepare } from '../src/core/intake.ts'
import { prepareEdit } from '../src/core/edit.ts'
import { hasContact } from '../src/core/disclosure.ts'
import { initialize, recordPreview, recordSave } from '../src/service.ts'
import { ready, type Workspace } from '../src/storage/workspace.ts'
import { resumeData } from '../src/core/selection.ts'
import { compose, markdown } from '../src/shared/compose.ts'
import { envelope } from '../src/core/schema.ts'
import { textIssue } from '../src/shared/entry.ts'

function save(db: Workspace, entry: unknown) {
  const before = db.read()
  const { preview } = prepare(ready(before), before.stamp, entry)
  const result = recordSave(db, before.stamp, 'entry', entry, preview.digest)
  expect(result).toEqual({ id: preview.id, claimId: preview.claimId })
  return preview
}
function edit(db: Workspace, entry: unknown) {
  const state = db.read()
  const before = recordPreview(state, state.stamp, 'edit', entry)
  recordSave(db, state.stamp, 'edit', entry, before.digest)
  return before.summary.join(' ')
}

describe('Create and revise native records', () => {
  it('requires only a name and timezone and never replaces an existing profile', () => {
    const db = fixture(null)
    expect(() => initialize(db, db.read().stamp, ' ', 'UTC')).toThrow()
    initialize(db, db.read().stamp, ' Jordan Lee ', 'Asia/Hong_Kong')
    const state = db.read()
    expect(ready(state).data.profile.name).toBe('Jordan Lee')
    expect(ready(state).jobs).toHaveLength(0)
    expect(() => initialize(db, state.stamp, 'Other', 'UTC')).toThrow('已有工作區')
    const job = save(db, {
      kind: 'job',
      employer: 'Community Garden',
      title: 'Volunteer',
      start: '2025-01',
      end: null,
      sentence: 'Grew vegetables with local residents.',
    })
    expect(job.claimId).toBe('VOLUNTEE1')
    const target = save(db, { kind: 'position', title: 'Gardener', primary: [job.claimId] })
    const out = compose(resumeData(ready(db.read())), 'resume', target.id)
    expect(out.packet.skills).toEqual([])
    expect(out.packet.languages).toEqual([])
    expect(out.packet.experience[0].projects).toEqual([
      { title: null, bullets: ['Grew vegetables with local residents.'] },
    ])
    expect(markdown(out.packet)).not.toMatch(/## (Skills|Languages|Education)/)
  })
  it('keeps ownership across a promotion, previews the overlap and never closes a previous job implicitly', () => {
    const db = fixture(example())
    const state = db.read()
    const next = {
      kind: 'job',
      company: 'pier',
      title: 'Outreach Lead',
      start: '2025-03',
      end: null,
      sentence: 'Organised volunteer rotas.',
    }
    const plan = recordPreview(state, state.stamp, 'entry', next)
    expect(plan.summary.join()).toContain('任期重疊')
    expect(ready(db.read()).jobs).toHaveLength(1)
    expect(() =>
      prepare(ready(state), 'x', { ...next, close: { role: 'coordinator', end: '2022-08' } }),
    ).toThrow('早於')
    const saved = save(db, { ...next, close: { role: 'coordinator', end: '2025-02' } })
    const current = ready(db.read())
    expect(current.claims.get('OC1')!.role).toMatchObject({
      id: 'coordinator',
      end_date: '2025-02',
      ongoing: false,
    })
    expect(current.claims.get('OC2')!.role.id).toBe(saved.id)
    expect(current.employers.size).toBe(1)
    expect(() => save(db, next)).toThrow('相同職稱')
    expect(() => save(db, { ...next, company: undefined, employer: 'NORTH PIER LIBRARY' })).toThrow(
      '同名僱主',
    )
  })
  it('allocates stable keys for non-Latin names and chooses unused prefixes', () => {
    const db = fixture({ ...envelope, profile: { name: '小明', timezone: 'UTC' } })
    const a = save(db, {
      kind: 'job',
      employer: '海島書室',
      title: '助理',
      start: '2021-07',
      end: '2024-06',
      sentence: 'Provided circulation support.',
    })
    const b = save(db, {
      kind: 'job',
      employer: '書店',
      title: '經理',
      start: '2024-07',
      end: null,
      sentence: 'Planned evening events.',
    })
    expect(b.id).not.toBe(a.id)
    expect(a.claimId).toBe('AT1')
    expect(b.claimId).not.toBe(a.claimId)
    const c = save(db, { kind: 'claim', role: a.id, sentence: 'Helped first-time readers.' })
    expect(c.claimId).toBe('AT2')
    expect(() => save(db, { kind: 'claim', role: a.id, sentence: 'Helped first-time readers.' })).toThrow(
      '相同原句',
    )
  })
  it('accepts imported employer keys without relying on a name prefix or directory', () => {
    const db = fixture({
      ...envelope,
      profile: { name: 'Maya', timezone: 'UTC' },
      employers: [{ id: 'long-123-key', title: 'Art House' }],
    })
    save(db, { kind: 'job', company: 'long-123-key', title: 'Guide', start: '2024-01', end: null })
    expect(ready(db.read()).jobs[0].employer_id).toBe('long-123-key')
    expect(ready(db.read()).employers.size).toBe(1)
  })
  it('keeps private paragraphs separate from the anonymous title, skills and public fields', () => {
    const db = fixture(example())
    const skill = save(db, { kind: 'skill', name: 'Facilitation', group: 'Outreach' })
    const entry = {
      kind: 'project',
      role: 'coordinator',
      title: 'Private title',
      anonymous: 'Community Events',
      contribution: 'Liaised with the team.\r\n\r\nReviewed handover notes.',
      terms: ['Crest'],
      start: '2024-01',
      end: '2024-08',
      skills: [skill.id],
      sentence: 'Coordinated visits for young readers.',
    }
    const p = save(db, entry)
    const second = save(db, { ...entry, anonymous: 'Events Network', terms: [], sentence: undefined })
    expect(p.id).not.toBe(second.id)
    const c = save(db, {
      kind: 'claim',
      role: 'coordinator',
      project: p.id,
      skills: [skill.id],
      sentence: 'Introduced an evening programme.',
    })
    expect(c.id).toBe('CE2')
    const proof = save(db, {
      kind: 'evidence',
      claim: c.id,
      title: 'Attendance data',
      note: 'Signed log.\n\nTotals unavailable.',
    })
    const pos = save(db, {
      kind: 'position',
      title: 'Events',
      primary: [p.claimId],
      extra: [c.id],
      summary: 'Experienced event coordinator.',
    })
    save(db, {
      kind: 'education',
      title: 'Institute of Arts',
      qualification: 'Community development certificate',
    })
    save(db, {
      kind: 'website',
      project: p.id,
      key: 'reading-week',
      title: 'Reading Week',
      description: 'A community event.',
      body: 'A week of reading workshops.',
      claims: [c.id],
    })
    const lib = ready(db.read())
    expect(lib.projectsById.get(p.id)!.notes).toEqual('Liaised with the team.\n\nReviewed handover notes.')
    expect(lib.evidence(c.id)[0]).toMatchObject({ id: proof.id, evidence_status: 'needs-confirmation' })
    expect(db.read().approvals).toHaveLength(0)
    const draft = compose(resumeData(lib), 'cv', pos.id)
    expect(draft.packet.skills).toEqual(['Facilitation'])
    expect(draft.ids).toEqual(['CE1', 'CE2'])
    expect(markdown(draft.packet)).toContain('Community Events')
    expect(markdown(draft.packet)).not.toMatch(
      /Liaised|Private title|Crest|Attendance|Signed log|Reading Week/,
    )
    expect(() => save(db, { ...entry, anonymous: 'Crest project' })).toThrow('名稱')
  })
  it('preserves existing provenance and does not mistake context for direct work', () => {
    const db = fixture()
    const input = {
      kind: 'claim',
      role: 'role-cedar-consultant',
      project: 'project-lo',
      sentence: 'Created a monthly report.',
    }
    expect(() => save(db, { ...input, skills: ['angular'] })).toThrow('背景技能')
    const saved = save(db, { ...input, skills: ['writing'] })
    const lib = ready(db.read())
    const project = lib.projects.get('LO')!
    expect(project.source).toBe('sample-source')
    expect(project.additional_sources).toContain('owner')
    expect(project.skill_ids).toContain('writing')
    expect(lib.claims.get(saved.id)!.skills).toEqual(['writing'])
    expect(() => save(db, { ...input, role: 'role-north-senior' })).toThrow('不符')
  })
  it('previews do not write, modified payloads and stale requests cannot reuse consent', () => {
    const db = fixture(example())
    const state = db.read()
    const a = { kind: 'skill', name: 'Planning', group: 'Outreach' }
    const { digest } = recordPreview(state, state.stamp, 'entry', a)
    expect(db.read().stamp).toBe(state.stamp)
    expect(() => recordSave(db, state.stamp, 'entry', { ...a, name: 'Other' }, digest)).toThrow('預覽')
    expect(ready(db.read()).skills.size).toBe(0)
    recordSave(db, state.stamp, 'entry', a, digest)
    expect(() => recordSave(db, state.stamp, 'entry', a, digest)).toThrow('已更新')
  })
  it('edits roles without changing IDs, then checks the default target and language list', () => {
    const db = fixture(example())
    const before = ready(db.read()).roles.get('coordinator')!
    expect(() =>
      edit(db, {
        kind: 'role',
        id: before.id,
        title: before.title,
        start: before.start_date,
        end: before.end_date,
        ongoing: before.ongoing,
      }),
    ).toThrow('沒有變動')
    expect(ready(db.read()).data.positions[0].status).toBe('user-confirmed')
    const info = edit(db, {
      kind: 'role',
      id: 'coordinator',
      title: 'Reading Coach',
      start: '2022-07',
      end: '2024-12',
      ongoing: false,
    })
    expect(info).toContain('相關求職方向 · Community Outreach')
    expect(info).toContain('選用此任職的 CV')
    expect(ready(db.read()).data.positions[0]).toMatchObject({
      status: 'needs-confirmation',
      confirmed_on: null,
    })
    expect(ready(db.read()).claims.get('OC1')!.role.title).toBe('Reading Coach')
    expect(ready(db.read()).roles.get('coordinator')!.end_date).toBe('2024-12')
    const profile = {
      kind: 'profile',
      name: 'Jess',
      timezone: 'Europe/Dublin',
      defaultPosition: 'outreach',
      languages: [{ name: 'English', level: 'Fluent' }],
    }
    edit(db, profile)
    expect(ready(db.read()).data.profile.default_position).toBe('outreach')
    for (const invalid of [
      { languages: undefined },
      { defaultPosition: 'absent' },
      { timezone: 'Missing/Zone' },
      { languages: profile.languages.concat(profile.languages) },
    ]) {
      expect(() => edit(db, { ...profile, ...invalid })).toThrow()
    }
    expect(ready(db.read()).data.profile.languages).toEqual(profile.languages)
  })
  it('holds a summary and downgrades checked evidence when a supporting sentence changes', () => {
    const d = sample()
    const pos = d.positions.find((p) => p.id === 'system-analyst')!
    pos.summary_ids.push('LS6')
    const db = fixture(d)
    const info = edit(db, { kind: 'claim', id: 'LS6', text: 'Restructured the catalogue lookup.' })
    expect(info).toContain('舊核實不適用')
    expect(info).toContain('英文簡介將暫停')
    const updated = ready(db.read())
    expect(updated.evidence('LS6')[0]).toMatchObject({
      evidence_status: 'pending-review',
      status: 'needs-confirmation',
      verified_on: null,
      confirmed_on: null,
    })
    expect(compose(resumeData(updated), 'resume', pos.id).packet.summary).toBeNull()
    edit(db, { kind: 'position', id: pos.id, title: pos.title, summary: pos.summary })
    expect(compose(resumeData(ready(db.read())), 'resume', pos.id).packet.summary).toBe(pos.summary)
  })
  it.each([
    { kind: 'job', employer: 'Other', title: 'Guide', start: '2024-00', end: null },
    { kind: 'claim', role: 'coordinator', sentence: 'Two\nlines' },
    { kind: 'claim', role: 'coordinator', sentence: 'Improved by 20%.' },
    { kind: 'claim', role: 'coordinator', sentence: 'Contact admin@example.invalid' },
    { kind: 'position', title: 'Empty', primary: [] },
    { kind: 'skill', name: 'Planning', group: 'Work', path: '/tmp/external' },
    { kind: 'education', title: 'Example', qualification: 'Degree', raw: 'content' },
    { kind: 'evidence', title: 'Note', claim: 'OC1', note: 'Verbal', evidence_status: 'verified' },
    {
      kind: 'website',
      project: 'project-abc',
      key: 'site',
      title: 'Test',
      description: 'Test',
      body: 'Test',
      claims: ['OC1'],
      visibility: 'public',
    },
  ])('rejects invalid or unsupported fields without making a change, case %#', (input) => {
    const db = fixture(example())
    const before = db.read()
    expect(() => prepare(ready(before), before.stamp, input)).toThrow()
    expect(db.read().stamp).toBe(before.stamp)
  })
  it('preserves common technology versions and dates while catching contact text', () => {
    for (const value of [
      '+1 (415) 555-0199',
      '020 7946 0958',
      '+44 20 7946 0958',
      '+852 8888 9999',
      'alex@example.invalid',
      'example.co.uk',
      'tel:1234',
      '個人 ８８８８－９９９９',
    ])
      expect(hasContact(value), value).toBe(true)
    for (const value of [
      '2022-03 – 2025-04',
      '2024-11-23',
      'OpenJDK 17.0.3',
      '3,420 participants',
      'ASP.NET Core',
      'VB.NET',
    ])
      expect(hasContact(value), value).toBe(false)
    expect(textIssue('sentence', 'Credential {{measurement}}')).toMatch(/量度值/)
    expect(textIssue('note', 'One\nTwo')).toBeUndefined()
  })
  it('a claim edit cannot silently switch its job or source', () => {
    const db = new Library(example())
    expect(() =>
      prepareEdit(db, 'x', { kind: 'claim', id: 'OC1', text: 'Updated.', role_id: 'other' }),
    ).toThrow()
    expect(() =>
      prepareEdit(db, 'x', { kind: 'claim', id: 'OC1', text: 'Updated.', work_id: 'other' }),
    ).toThrow()
  })
})
