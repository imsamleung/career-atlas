import { it, describe, expect } from 'vitest'
import { Library } from '../src/core/library.ts'
import { planMerge } from '../src/core/exchange.ts'
import { envelope } from '../src/core/schema.ts'
import { importPreview, importApply, initialize } from '../src/service.ts'
import { compose } from '../src/shared/compose.ts'
import { resumeData } from '../src/core/selection.ts'
import { ready } from '../src/storage/workspace.ts'
import { add, example, fixture, sample } from './fixture.ts'

describe('Additive merge by collection and stable ID', () => {
  it('creates a library from the first file then reuses references in an independent batch', () => {
    const store = fixture(null)
    expect(() => add(store, example('extend'))).toThrow('profile')
    expect(store.read().library).toBeNull()
    expect(add(store, example())).toEqual({ added: 5, identical: 0 })
    expect(add(store, example('extend'))).toEqual({ added: 2, identical: 0 })
    const db = ready(store.read())
    expect(db.jobs).toHaveLength(1)
    expect(db.claims.get('OC2')!.role).toBe(db.claims.get('OC1')!.role)
    expect(compose(resumeData(db), 'cv', 'volunteers').ids).toEqual(['OC2', 'OC1'])
  })
  it('validates an entire batch regardless of property order, preview is read-only', () => {
    const store = fixture(null)
    const state = store.read()
    const d = sample()
    const input = Object.fromEntries(Object.entries(d).reverse())
    const result = importPreview(state, state.stamp, input)
    expect(result.conflicts).toBe(0)
    expect(result.warnings.join()).toContain('私人草稿')
    expect(result.warnings.join()).toContain('result-search')
    expect(store.read().stamp).toBe(state.stamp)
    expect(store.read().library).toBeNull()
    importApply(store, state.stamp, d, result.digest!)
    expect(ready(store.read()).data).toEqual(d)
    expect(store.read().approvals).toEqual([])
  })
  it('replaying identical normalized content does not change the revision or approvals', () => {
    const store = fixture(example())
    const baseline = store.read()
    const normalized = ready(baseline).data
    expect(add(store, normalized)).toEqual({ added: 0, identical: 5 })
    expect(add(store, example())).toEqual({ added: 0, identical: 5 })
    expect(store.read().revision).toBe(1)
    expect(store.read().stamp).toEqual(baseline.stamp)
  })
  it('reports exactly which fields conflict, with no partial insert or automatic replacement', () => {
    const store = fixture(example())
    const s = store.read()
    const input = new Library(example()).data
    input.profile.name = 'Someone Else'
    input.claims[0].text = 'Changed statement.'
    input.skills.push({ id: 'added', name: 'Added', group: 'General', note: '' })
    const result = importPreview(s, s.stamp, input)
    expect(result).toMatchObject({ added: 1, identical: 3, conflicts: 2, digest: null })
    expect(result.groups.flatMap((g) => g.differences)).toEqual([
      { id: 'profile', fields: ['name'] },
      { id: 'OC1', fields: ['text'] },
    ])
    expect(JSON.stringify(result)).not.toMatch(/Changed statement|Someone Else/)
    expect(() => importApply(store, s.stamp, input, '0'.repeat(64))).toThrow('整批未寫入')
    expect(store.read().stamp).toBe(s.stamp)
    expect(ready(store.read()).skills.size).toBe(0)
  })
  it('array order stays meaningful, omitted defaults and object key order do not', () => {
    const sampleData = sample()
    const db = new Library(sampleData)
    const position = sampleData.positions.find((p) => p.id === 'system-analyst')!
    const packet = { ...envelope, positions: [position] }
    const old = planMerge(db, 'x', packet)
    expect(old.preview.identical).toBe(1)
    position.primary.reverse()
    const next = planMerge(db, 'x', packet)
    expect(next.preview.conflicts).toBe(1)
    expect(next.preview.groups[0].differences[0].fields).toEqual(['primary'])
  })
  it('rejects duplicate and orphan IDs even if the rest of the batch is usable', () => {
    const store = fixture(example())
    const s = store.read()
    const record = ready(s).data.claims[0]
    expect(() => add(store, { ...envelope, claims: [record, record] })).toThrow('重複')
    expect(() => add(store, { ...envelope, claims: [{ ...record, id: 'OC2', role_id: 'missing' }] })).toThrow(
      '歸屬',
    )
    expect(() => add(store, { ...envelope, claims: [{ ...record, id: 'OC2' }] })).toThrow('相同原句')
    expect(store.read().stamp).toEqual(s.stamp)
  })
  it('binds consent to the active workspace, its revision and exactly the incoming records', () => {
    const a = fixture(example())
    const b = fixture(example())
    const input = example('extend')
    const state = a.read()
    const plan = importPreview(state, state.stamp, input)
    expect(() => importApply(b, b.read().stamp, input, plan.digest!)).toThrow('預覽')
    expect(() => importApply(a, state.stamp, example(), plan.digest!)).toThrow('預覽')
    add(a, { ...envelope, skills: [{ id: 'write', name: 'Writing', group: 'Communication' }] })
    expect(() => importApply(a, state.stamp, input, plan.digest!)).toThrow('已更新')
    expect(ready(a.read()).claims.size).toBe(1)
    expect(ready(b.read()).claims.size).toBe(1)
  })
  it('an existing ID in another record family cannot redirect references', () => {
    const db = new Library(example())
    expect(() =>
      planMerge(db, 'x', {
        ...envelope,
        education: [{ id: 'pier', title: 'Institute', qualification: 'Degree' }],
      }),
    ).toThrow('同一代號')
  })
  it('new evidence can block a selection and preview explains the effect', () => {
    const store = fixture(example())
    const state = store.read()
    const input = {
      ...envelope,
      decisions: [{ id: 'H1', description: 'Confirm participation', state: 'open' }],
      evidence: [
        {
          id: 'conflict',
          title: 'Scope disputed',
          subject_id: 'pier',
          claim_ids: ['OC1'],
          evidence_status: 'disputed',
          gaps: ['H1'],
        },
      ],
    }
    const plan = importPreview(state, state.stamp, input)
    expect(plan.warnings.join()).toContain('OC1 將暫停使用')
    expect(ready(store.read()).blocked('OC1')).toBeUndefined()
    importApply(store, state.stamp, input, plan.digest!)
    expect(ready(store.read()).blocked('OC1')).toContain('爭議')
  })
  it('a later file can omit profile instead of replacing a manually created one', () => {
    const store = fixture(null)
    initialize(store, store.read().stamp, 'Jordan', 'UTC')
    const { profile, ...pack } = new Library(example()).data
    expect(add(store, pack)).toEqual({ added: 4, identical: 0 })
    expect(ready(store.read()).data.profile.name).not.toBe(profile.name)
    expect(ready(store.read()).data.profile.name).toBe('Jordan')
  })
})
