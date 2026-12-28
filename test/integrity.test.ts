import { describe, expect, it } from 'vitest'
import { example, fixture, sample } from './fixture.ts'
import { Library } from '../src/core/library.ts'
import { snapshot } from '../src/core/snapshot.ts'
import { requireValid } from '../src/core/checks.ts'
import { resumeData } from '../src/core/selection.ts'
import { compose, markdown } from '../src/shared/compose.ts'
import { prepare } from '../src/core/intake.ts'
import { prepareEdit } from '../src/core/edit.ts'
import { caseProof } from '../src/core/disclosure.ts'
import type { Dataset } from '../src/core/schema.ts'

function measured(value = '18%', prefix = 'Reduced query latency by ') {
  const input = sample()
  const claim = input.claims.find((c) => c.id === 'LS6')!
  claim.text = prefix + '{{measurement}}.'
  const proof = input.evidence.find((e) => e.id === 'result-search')!
  proof.evidence_status = 'verified'
  proof.verified_on = '2026-12-23'
  proof.measurement = {
    claim_id: 'LS6',
    value,
    basis: 'Matched requests.',
    verified_sentence: prefix + value + '.',
  }
  return { input, proof, claim }
}
const packet = (db: Library, key = 'system-analyst') =>
  markdown(compose(resumeData(db), 'resume', key).packet)

describe('Evidence and measurement gates', () => {
  it('uses only verified values, keeps the placeholder in private data through a round trip', () => {
    const { input } = measured()
    const db = new Library(input)
    expect(packet(db)).toContain('Reduced query latency by 18%.')
    expect(db.data.claims.find((c) => c.id === 'LS6')!.text).toContain('{{measurement}}')
    expect(packet(new Library(JSON.parse(JSON.stringify(db.data))))).toBe(packet(db))
    expect(packet(new Library(measured('1234567.8901').input))).toContain('1234567.8901')
    expect(() => prepareEdit(db, 'test', { kind: 'claim', id: 'LS6', text: 'Bypass.' })).toThrow('量度值')
    expect(() =>
      prepare(db, 'test', {
        kind: 'claim',
        role: 'role-north-senior',
        project: 'project-ls',
        sentence: 'Took {{measurement}} minutes.',
      }),
    ).toThrow('量度值')
  })
  it.each(['Supported Studio ', 'Reference 1234-'])(
    'rechecks names and contacts after substitution for %s',
    (prefix) => {
      const { input } = measured('1234', prefix)
      input.projects.find((p) => p.code === 'LS')!.private_terms.push('Studio 1234')
      const db = new Library(input)
      expect(() => packet(db)).toThrow('代入量度值')
      expect(db.claims.get('LS6')!.text).toContain('[量度值待核]')
      expect(packet(db, 'editor')).toContain('Wrote acceptance criteria')
    },
  )
  it.each(['needs-confirmation', 'pending-review', 'corroborated', 'disputed'] as const)(
    'withholds a previously verified value on %s',
    (level) => {
      const { input, proof } = measured()
      proof.evidence_status = level
      proof.verified_on = null
      if (level === 'disputed') proof.gaps = ['L02']
      const db = new Library(input)
      expect(() => packet(db)).toThrow()
      expect(() => requireValid(db)).toThrow('量度值')
      expect(caseProof(db, 'catalogue').eligible).toBe(false)
      const view = snapshot(fixture(input).read(), [])
      expect(JSON.stringify(view)).not.toContain('18%')
      expect(view.claims.find((c) => c.id === 'LS6')?.blocked).toBeTruthy()
      expect(packet(db, 'editor')).toContain('Wrote acceptance criteria')
    },
  )
  it.each([
    'other sentence',
    'missing sentence',
    'changed value',
    'missing marker',
    'multiple markers',
    'attached digit',
    'source pending',
    'proof pending',
  ])('withholds the affected sentence after %s', (action) => {
    const { input, proof, claim } = measured()
    if (action === 'other sentence') proof.measurement!.verified_sentence = 'A different sentence.'
    if (action === 'missing sentence') delete proof.measurement!.verified_sentence
    if (action === 'changed value') proof.measurement!.value = '90%'
    if (action === 'missing marker') claim.text = 'No value.'
    if (action === 'multiple markers') claim.text = 'Changed {{measurement}} to {{measurement}}.'
    if (action === 'attached digit') claim.text = 'Changed by 1{{measurement}}.'
    if (action === 'source pending')
      input.projects.find((p) => p.code === 'LS')!.status = 'needs-confirmation'
    if (action === 'proof pending') proof.status = 'needs-confirmation'
    const db = new Library(input)
    expect(db.measurementIssues.size).toBe(1)
    expect(db.evidenceLevel(proof)).toBe('pending-review')
    expect(() => packet(db)).toThrow('LS6')
    expect(packet(db, 'editor')).toContain('Wrote acceptance criteria')
  })
  it.each([
    'bad ref',
    'owner only',
    'wrong subject',
    'unfinished review',
    'missing day',
    'missing basis',
    'incorrect claims',
    'duplicate evidence',
  ])('rejects invalid attestations with %s', (action) => {
    const { input, proof } = measured()
    if (action === 'bad ref') proof.evidence_ref = 'missing'
    if (action === 'owner only') proof.evidence_ref = 'owner'
    if (action === 'wrong subject') input.reviews[0].subject_ids = ['project-ex']
    if (action === 'unfinished review') input.reviews[0].status = 'needs-confirmation'
    if (action === 'missing day') proof.verified_on = null
    if (action === 'missing basis') proof.measurement!.basis = ''
    if (action === 'incorrect claims') proof.claim_ids = ['LS7']
    if (action === 'duplicate evidence') input.evidence.push({ ...proof, id: 'also-search' })
    expect(() => new Library(input)).toThrow()
  })
  it('an open question cannot be used as an answer and resolved answers cannot block unrelated records', () => {
    const d = sample()
    d.projects[0].answer_ids = ['L02']
    expect(() => new Library(d)).toThrow('分開未決事項')
    d.projects[0].answer_ids = ['M06']
    d.projects[0].gaps = ['M06']
    expect(() => new Library(d)).toThrow('分開未決事項')
    d.projects[0].gaps = []
    expect(requireValid(new Library(d))).toContain('通過')
  })
})

describe('Identity, time and publication', () => {
  it.each([
    'Pebble',
    'PeB\u00ADble',
    'Peb\nble',
    'Pe\u2060bble',
    'Peb\rble',
    'Peb\u2028ble',
    'Morgan Lane',
    'employer-north',
    'LS6',
    'Ｘ＠ｅｘａｍｐｌｅ．ｃｏｍ',
    '+852 2222 1111',
    '[see](url)',
  ])('blocks identifying text in a case, example %#', (phrase) => {
    const input = sample()
    input.cases[0].body = 'Work delivered with ' + phrase + '.'
    expect(() => new Library(input)).toThrow()
    expect(() => new Library(input)).not.toThrow(phrase)
  })
  it('allows a sole trader to use their name on a CV, preserving confidentiality for all public copy', () => {
    const d = sample()
    d.profile.name = d.employers.find((e) => e.id === 'employer-north')!.title
    expect(() => new Library(d)).toThrow('姓名')
    d.roles.find((r) => r.id === 'role-north-senior')!.engagement = 'self-employed'
    expect(packet(new Library(d))).toContain('Self-employed')
    d.cases[0].body = 'Produced by ' + d.profile.name
    expect(() => new Library(d)).toThrow()
  })
  it('keeps a project across a promotion only when the dates overlap both roles and span no gap', () => {
    const d = sample()
    const p = d.projects.find((p) => p.code === 'BK')!
    p.start_date = '2024-02-29'
    p.end_date = '2025-01-01'
    expect(() => new Library(d)).not.toThrow()
    p.end_date = '2024-12'
    expect(() => new Library(d)).toThrow('重疊')
    p.end_date = '2025-01'
    d.roles.find((r) => r.id === 'role-north-java')!.end_date = '2024-11'
    expect(() => new Library(d)).toThrow('空檔')
    p.start_date = p.end_date = '2024-12'
    expect(() => new Library(d)).toThrow('空檔')
  })
  it('a start month alone or end month alone never invents current study or graduation', () => {
    const d = sample()
    const school = d.education[0]
    school.end_date = null
    expect(resumeData(new Library(d)).schools[0].row.period).toBe('Started Sep 2018')
    school.start_date = null
    school.end_date = '2020-06'
    expect(resumeData(new Library(d)).schools[0].row.period).toBe('Jun 2020')
    school.end_date = null
    expect(resumeData(new Library(d)).schools[0].row.period).toBeNull()
  })
  it('preserves prior versions while an incomplete role blocks that job and full CV', () => {
    const d = new Library(example()).data
    d.roles.push({ ...d.roles[0], id: 'earlier', title: 'Assistant', start_date: null, ongoing: false })
    const data = resumeData(new Library(d))
    expect(compose(data, 'resume', 'outreach').packet.experience).toHaveLength(1)
    expect(() => compose(data, 'cv', 'outreach')).toThrow('任職資料尚未確定')
    const scope = { includeJobs: [], omitSchools: [] }
    expect(compose(data, 'cv', 'outreach', undefined, scope).packet.experience).toHaveLength(1)
    expect(() => compose(data, 'cv', 'outreach', undefined, { ...scope, includeJobs: ['earlier'] })).toThrow(
      '任職資料尚未確定',
    )
  })
  const invalid: [string, (input: Dataset) => void][] = [
    [
      'date order',
      (d) => {
        d.roles[0].end_date = '2001-01'
      },
    ],
    [
      'impossible day',
      (d) => {
        d.roles[0].start_date = '2025-02-29'
      },
    ],
    [
      'ongoing with end',
      (d) => {
        d.roles[0].ongoing = true
      },
    ],
    [
      'participation before role',
      (d) => {
        d.projects[0].start_date = '2001-01'
      },
    ],
    [
      'participation after role',
      (d) => {
        d.projects[0].end_date = '2099-01'
      },
    ],
    [
      'core phase outside participation',
      (d) => {
        d.projects[0].start_date = '2022-01'
        d.projects[0].core_phase = { start_date: '2021-11', end_date: null, scope: 'Phase one' }
      },
    ],
    [
      'two launch dates',
      (d) => {
        d.projects[0].launch_date = '2021-05'
        d.projects[0].approximate_launch_month = '2021-05'
      },
    ],
    [
      'not launched',
      (d) => {
        d.projects[0].launch_date = '2021-05'
        d.projects[0].delivery_status = 'paused'
      },
    ],
    [
      'role mismatch',
      (d) => {
        d.projects[0].role_ids = ['role-north-senior']
      },
    ],
    [
      'title mismatch',
      (d) => {
        d.projects[0].cv_titles_by_role.other = 'Title'
      },
    ],
    [
      'invalid GPA',
      (d) => {
        d.education[0].cgpa = '6 / 4'
      },
    ],
    [
      'private award name',
      (d) => {
        d.evidence[0].event_name = 'Pebble'
      },
    ],
    [
      'no event attribution',
      (d) => {
        delete d.evidence[0].recipient_type
      },
    ],
    [
      'unknown academic record',
      (d) => {
        d.academics[0].education_id = 'missing'
      },
    ],
  ]
  it.each(invalid)('rejects %s', (_, change) => {
    const d = sample()
    change(d)
    expect(() => new Library(d)).toThrow()
  })
})
