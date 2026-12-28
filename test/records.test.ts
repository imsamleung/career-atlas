import { describe, it, expect } from 'vitest'
import { Library } from '../src/core/library.ts'
import { requireValid } from '../src/core/checks.ts'
import { find, preview, timeline } from '../src/core/search.ts'
import { snapshot } from '../src/core/snapshot.ts'
import { resumeData } from '../src/core/selection.ts'
import { compose } from '../src/shared/compose.ts'
import { envelope, type Dataset } from '../src/core/schema.ts'
import { fixture, sample } from './fixture.ts'

describe('Library and independent record identities', () => {
  const db = new Library(sample())
  it('looks up claims, directions, reviews and projects through stable IDs', () => {
    expect(requireValid(db)).toContain('通過')
    expect(timeline(db)).toContain('BK · Catalogue Maintenance')
    expect(find(db, 'bk')).toContain('BK9、BK10、BK11')
    expect(find(db, 'project-bk')).toBe(find(db, 'BK'))
    expect(find(db, 'ls6')).toContain('result-search')
    expect(find(db, 'LS6')).toContain('java-backend')
    expect(find(db, 'm06')).toContain('Review complete')
    expect(find(db, 'result-search')).toContain('Search evidence')
    expect(preview(db, 'technical-lead')).toContain('LS4')
    expect(() => find(db, 'no-such-example-term')).toThrow('沒有相符')
    expect(() => find(db, ' ')).toThrow('關鍵字')
  })
  it('distinguishes direct work, background and academic skills', () => {
    const matches = find(db, 'spring boot')
    expect(matches).toContain('實作　Clover')
    expect(matches).toContain('背景　Lantern')
    expect(matches).toContain('LO2')
    expect(matches).not.toContain('RS2')
    expect(find(db, 'python')).toContain('學業')
  })
  it('limits the dashboard projection, keeping private references in an intentional export', () => {
    const d = sample()
    d.projects[0].notes = 'Activity notes.\nprivate@example.invalid\nhttps://example.invalid\n30%'
    d.skills[0].note = 'Review private@example.invalid'
    d.evidence[0].notes = 'Attendance.\n+852 2222 3333'
    const store = fixture(d)
    const view = snapshot(store.read(), [])
    expect(view.notes[d.projects[0].id]).toBe('Activity notes.')
    expect(JSON.stringify(view)).not.toMatch(
      /private@example|private_terms|verified_sentence|evidence_ref|2222 3333|https?:|30%|Readers can now find books/,
    )
    expect(store.read().library!.data.projects[0].notes).toBe(d.projects[0].notes)
  })
  it('surfaces employers with no roles yet, so the first job can reuse the ID', () => {
    const d = fixture({
      ...envelope,
      profile: { name: 'Tim', timezone: 'UTC' },
      employers: [{ id: 'known', title: 'Town Gallery' }],
    })
    const view = snapshot(d.read(), [])
    expect(view.employers.map((e) => e.id)).toEqual(['known'])
    expect(view.jobs).toEqual([])
  })
  it('retains identical private project names at the same and different employers', () => {
    const d = sample()
    const ls = d.projects.find((p) => p.code === 'LS')!
    for (const p of d.projects) p.title = ls.title
    const lib = new Library(d)
    expect(lib.projects.size).toBe(6)
    expect(lib.claims.get('EV1')!.work.id).toBe('project-ev')
    expect(lib.claims.get('LO2')!.work.id).toBe('project-lo')
  })
  it('accepts multiple reviews for a project and keeps evidence tied to its selected review', () => {
    const d = sample()
    d.reviews.push({ ...d.reviews[0], id: 'next-review', reviewed_on: '2026-12-23' })
    d.projects.find((p) => p.code === 'LS')!.review_id = 'next-review'
    const s = snapshot(fixture(d).read(), [])
    expect(s.projects.find((p) => p.code === 'LS')!.review).toEqual('next-review')
    expect(s.evidence.find((e) => e.id === 'result-search')!.review).toEqual('review-books-20261222')
  })
  it('a stable ID may coincide with a JavaScript property name without changing a project title', () => {
    const data = sample()
    const role = data.roles.find((r) => r.id === 'role-cedar-consultant')!
    role.id = 'constructor'
    for (const p of data.projects.filter((p) => p.employer_id === 'employer-cedar')) p.role_ids = [role.id]
    for (const c of data.claims.filter((c) => c.role_id === 'role-cedar-consultant')) c.role_id = role.id
    const doc = compose(resumeData(new Library(data)), 'resume', 'java-backend', ['LO2'])
    expect(doc.packet.experience[0].projects[0].title).toBe(data.projects[0].cv_title)
  })
  const invalid: [string, (d: Dataset) => void][] = [
    [
      'unknown employer',
      (d) => {
        d.roles[0].employer_id = 'missing'
      },
    ],
    [
      'duplicate role',
      (d) => {
        d.roles.push({ ...d.roles[0], id: 'new-role' })
      },
    ],
    [
      'duplicate claim',
      (d) => {
        d.claims.push({ ...d.claims[0] })
      },
    ],
    [
      'orphaned claim',
      (d) => {
        d.claims[0].work_id = 'missing'
      },
    ],
    [
      'misattribution',
      (d) => {
        d.claims[0].role_id = 'role-north-senior'
      },
    ],
    [
      'invalid prefix',
      (d) => {
        d.claims[1].id = 'ZZ15'
      },
    ],
    [
      'project code reuse',
      (d) => {
        d.projects[0].code = d.projects[1].code
      },
    ],
    [
      'employer prefix already assigned',
      (d) => {
        d.claims[0].id = 'BK91'
      },
    ],
    [
      'duplicate project ID',
      (d) => {
        d.projects.push({ ...d.projects[0] })
      },
    ],
    [
      'missing source',
      (d) => {
        d.projects[0].source = 'unregistered'
      },
    ],
    [
      'source and review collision',
      (d) => {
        d.sources[0].id = d.reviews[0].id
      },
    ],
    [
      'duplicate owner source',
      (d) => {
        d.sources.push({ id: 'owner', title: 'Another person' })
      },
    ],
    [
      'unregistered skill',
      (d) => {
        d.roles[0].skill_ids.push('ghost')
      },
    ],
    [
      'duplicate skill name',
      (d) => {
        d.skills.push({ ...d.skills[0], id: 'other', name: d.skills[0].name.toUpperCase() })
      },
    ],
    [
      'unsubstantiated skill',
      (d) => {
        d.claims[0].skill_ids.push('angular')
      },
    ],
    [
      'context as direct',
      (d) => {
        d.projects[0].context_skill_ids.push('java')
      },
    ],
    [
      'duplicate claim between tiers',
      (d) => {
        d.positions[0].extra.push(d.positions[0].primary[0])
      },
    ],
    [
      'exclusive group crossing work',
      (d) => {
        d.projects[0].exclusive_groups = [['LS6', 'LO2']]
      },
    ],
    [
      'two mutually exclusive defaults',
      (d) => {
        d.positions[0].extra.push('BK6')
      },
    ],
    [
      'unsupported summary',
      (d) => {
        d.positions[0].summary_ids = ['ST1']
      },
    ],
    [
      'missing target',
      (d) => {
        d.profile.default_position = 'unknown'
      },
    ],
    [
      'duplicate language',
      (d) => {
        d.profile.languages.push({ name: 'English', level: 'Basic' })
      },
    ],
    [
      'guide with missing claim',
      (d) => {
        d.guides[0].claim_ids = ['XX5']
      },
    ],
    [
      'evidence attached to another job',
      (d) => {
        d.evidence[2].claim_ids = ['ST1']
      },
    ],
    [
      'disputed without a question',
      (d) => {
        d.evidence[2].evidence_status = 'disputed'
      },
    ],
    [
      'website citing another project',
      (d) => {
        d.cases[0].claim_ids = ['EV2']
      },
    ],
  ]
  it.each(invalid)('rejects %s', (_, change) => {
    const d = sample()
    change(d)
    expect(() => new Library(d)).toThrow()
  })
})
