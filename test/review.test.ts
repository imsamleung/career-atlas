import { it, describe, expect } from 'vitest'
import { add, fixture, sample, example, revise } from './fixture.ts'
import { recordPreview, recordSave, reviewCase, setApproval, importPreview } from '../src/service.ts'
import { ready, type Workspace } from '../src/storage/workspace.ts'
import { envelope } from '../src/core/schema.ts'
import { caseProof } from '../src/core/disclosure.ts'

function save(db: Workspace, edit: unknown) {
  const state = db.read()
  const { digest, summary } = recordPreview(state, state.stamp, 'edit', edit)
  recordSave(db, state.stamp, 'edit', edit, digest)
  return summary
}

describe('Private review and source provenance', () => {
  it('supports resolving a cross-record decision without silently upgrading the source or evidence', () => {
    const db = fixture(example())
    const doc = ready(db.read()).data
    const owner = doc.employers[0]
    owner.gaps = ['H7']
    owner.status = 'needs-confirmation'
    doc.profile.gaps = ['H7']
    doc.decisions.push({ id: 'H7', state: 'open', description: 'Confirm the contribution' })
    const store = fixture(doc)
    const row = { kind: 'confirm', id: owner.id }
    expect(() => save(store, row)).toThrow('待確認')
    expect(ready(store.read()).blocked('OC1')).toBeTruthy()
    const result = save(store, { kind: 'resolve', id: 'H7', answer: 'Scheduling was confirmed by the team.' })
    expect(result.join()).toContain('個人檔')
    const current = ready(store.read()).data
    expect(current.profile.gaps).toEqual([])
    expect(current.profile.answer_ids).toEqual(['H7'])
    expect(current.employers[0].status).toBe('needs-confirmation')
    expect(current.decisions[0].resolution).toContain('Scheduling')
    expect(() => save(store, { kind: 'resolve', id: 'H7', answer: 'Different.' })).toThrow('未找到')
    expect(save(store, row).join()).toContain('OC1')
    expect(ready(store.read()).employers.get('pier')?.status).toBe('user-confirmed')
  })
  it('requires one independent reference, preserves the review trail when disputed and starts a fresh review after resolution', () => {
    const db = fixture(example())
    add(db, {
      ...envelope,
      evidence: [{ id: 'support', title: 'Participation', subject_id: 'pier', claim_ids: ['OC1'] }],
    })
    const action = { kind: 'evidence', level: 'verified', id: 'support' }
    expect(() => save(db, action)).toThrow('證據來源')
    expect(() => save(db, { ...action, reference: 'owner' })).toThrow('獨立')
    expect(() => save(db, { ...action, reference: 'missing' })).toThrow('獨立')
    expect(() => save(db, { ...action, newSource: 'Note', reference: 'owner' })).toThrow('證據來源')
    expect(save(db, { ...action, newSource: 'Signed attendance log' }).join()).toContain(
      'Signed attendance log',
    )
    const before = ready(db.read())
    const proof = before.evidence('OC1')[0]
    expect(proof.verified_on).toBeTruthy()
    expect(proof.evidence_ref).toBe(before.data.sources[0].id)
    expect(() => save(db, { ...action, level: 'disputed' })).toThrow('爭議')
    save(db, { ...action, level: 'disputed', issue: 'Participation under review.' })
    const open = ready(db.read())
    expect(open.blocked('OC1')).toContain('爭議')
    expect(open.evidence('OC1')[0].verified_on).toBeNull()
    expect(open.evidence('OC1')[0].evidence_ref).toBe(proof.evidence_ref)
    expect(() => save(db, { ...action, reference: proof.evidence_ref })).toThrow('待確認')
    save(db, { kind: 'resolve', id: open.data.decisions[0].id, answer: 'Reviewed the signed list.' })
    expect(ready(db.read()).evidence('OC1')[0].evidence_status).toBe('pending-review')
    save(db, { ...action, reference: proof.evidence_ref })
    expect(ready(db.read()).evidence('OC1')[0].evidence_status).toBe('verified')
  })
  it('withholds positive verification labels while the source is pending or has open questions', () => {
    const db = fixture(example())
    add(db, {
      ...envelope,
      sources: [{ id: 'log', title: 'Attendance log' }],
      evidence: [
        {
          id: 'participation',
          title: 'Participation',
          subject_id: 'pier',
          claim_ids: ['OC1'],
          evidence_status: 'verified',
          evidence_ref: 'log',
          verified_on: '2026-08-01',
        },
      ],
    })
    const level = () => {
      const lib = ready(db.read())
      return lib.evidenceLevel(lib.evidence('OC1')[0])
    }
    expect(level()).toBe('pending-review')
    save(db, { kind: 'evidence', id: 'participation', level: 'verified', reference: 'log' })
    expect(level()).toBe('verified')
    revise(db, (d) => {
      d.decisions.push({ id: 'M1', state: 'open', description: 'Verify attendance' })
      d.evidence[0].gaps.push('M1')
    })
    expect(level()).toBe('pending-review')
  })
  it('presents the measurement basis and full sentence before making an imported metric usable', () => {
    const doc = sample()
    doc.claims.find((c) => c.id === 'LS6')!.text = 'Reduced query latency by {{measurement}}.'
    const proof = doc.evidence.find((e) => e.id === 'result-search')!
    proof.measurement = { claim_id: 'LS6', basis: 'Compared equivalent workloads.', value: '18%' }
    const store = fixture(doc)
    const action = { kind: 'evidence', id: proof.id, level: 'verified', reference: proof.evidence_ref }
    const s = store.read()
    const preview = recordPreview(s, s.stamp, 'edit', action)
    expect(preview.summary.join()).toContain('Compared equivalent workloads.')
    expect(preview.summary.join()).toContain('Reduced query latency by 18%.')
    expect(ready(store.read()).blocked('LS6')).toBeTruthy()
    recordSave(store, s.stamp, 'edit', action, preview.digest)
    expect(ready(store.read()).blocked('LS6')).toBeUndefined()
    expect(ready(store.read()).claims.get('LS6')!.text).toContain('18%')
    save(store, { kind: 'evidence', id: proof.id, level: 'pending-review' })
    expect(ready(store.read()).claims.get('LS6')!.text).not.toContain('18%')
  })
  it('tells the user which approval will be withdrawn before a change or external addition', () => {
    const db = fixture()
    const s = db.read()
    setApproval(db, s.stamp, 'catalogue', reviewCase(s, s.stamp, 'catalogue').digest)
    const approved = db.read()
    const ordinary = recordPreview(approved, approved.stamp, 'edit', {
      kind: 'claim',
      id: 'EV2',
      text: 'Reviewed an unrelated activity.',
    })
    expect(ordinary.summary.join()).not.toContain('批准會撤回')
    const edit = recordPreview(approved, approved.stamp, 'edit', {
      kind: 'claim',
      id: 'LS6',
      text: 'Refined filters for lookup.',
    })
    expect(edit.summary.join()).toContain('需重新審批 · catalogue')
    const input = {
      ...envelope,
      evidence: [
        { id: 'new-source', title: 'New supporting note', subject_id: 'project-ls', claim_ids: ['LS6'] },
      ],
    }
    expect(importPreview(approved, approved.stamp, input).warnings.join()).toContain('需重新審批 · catalogue')
    expect(db.read().approvals).toHaveLength(1)
    add(db, input)
    expect(db.read().approvals).toHaveLength(0)
  })
  it('uses the actual referenced review and relevant roles, with no revocation for unrelated jobs', () => {
    const db = fixture()
    const current = db.read()
    const { digest } = caseProof(ready(current), 'catalogue')
    setApproval(db, current.stamp, 'catalogue', digest)
    revise(db, (d) => {
      d.roles.find((r) => r.id === 'role-north-java')!.title = 'Previous unrelated role'
    })
    expect(db.read().approvals).toHaveLength(1)
    revise(db, (d) => {
      d.reviews[0].notes = 'Revised scope of technical review.'
    })
    expect(db.read().approvals).toHaveLength(0)
  })
})
