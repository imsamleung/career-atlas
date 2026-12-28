import { describe, it, expect } from 'vitest'
import { fixture, sample } from './fixture.ts'
import { ready, type Workspace } from '../src/storage/workspace.ts'
import { snapshot } from '../src/core/snapshot.ts'
import { compose } from '../src/shared/compose.ts'
import { canonical } from '../src/shared/canonical.ts'
import { cvPositions, type CvScope, type SavedEdition } from '../src/shared/model.ts'
import {
  application,
  importPreview,
  recordPreview,
  recordSave,
  reviewCase,
  saveVersion,
  setApproval,
} from '../src/service.ts'
import { fromEdition, moveInGroup, preset, reconcile, selectedGroups } from '../dashboard/src/choices.ts'
const scope: CvScope = { includeJobs: [], omitSchools: [] }
const direction = 'system-analyst'
function data(store: Workspace) {
  return snapshot(store.read(), store.versions())
}
function edit(store: Workspace, entry: unknown) {
  const state = store.read()
  const preview = recordPreview(state, state.stamp, 'edit', entry)
  expect(store.read().stamp).toBe(state.stamp)
  recordSave(store, state.stamp, 'edit', entry, preview.digest)
  return preview.summary.join('\n')
}
function edition(store: Workspace, selected: CvScope = scope) {
  const d = data(store)
  const result = saveVersion(store, d.stamp, direction, 'cv', undefined, selected, 'Autumn application')
  return JSON.parse(result.text).edition as SavedEdition
}
describe('同一份 CV 的選材及版本', () => {
  it('無方向也能列印及保存第一份 CV，不會新增永久方向或修改選材來源', () => {
    const input = sample()
    input.profile.default_position = null
    input.positions = []
    const store = fixture(input)
    const initial = data(store)
    const [first] = cvPositions(initial)
    expect(first.temporary).toBe(true)
    expect(first.primary).toHaveLength(1)
    const choice = preset(first)
    const draft = compose(initial, 'cv', choice.key, choice.ids, choice)
    const request = { key: choice.key, format: 'cv' as const, ids: choice.ids, stamp: initial.stamp, scope }
    expect(JSON.parse(application(store, { ...request, output: 'json' }).text)).toEqual(draft.packet)
    const saved = JSON.parse(application(store, { ...request, output: 'version' }).text).edition
    expect(saved.title).toBe('我的 CV')
    expect(store.read().stamp).toBe(initial.stamp)
    expect(ready(store.read()).data.positions).toHaveLength(0)
    expect(fromEdition(data(store), saved)?.identical).toBe(true)
    const other = initial.jobs.find(
      (j) => j.id !== initial.claims.find((c) => c.id === first.primary[0])?.roleId,
    )!
    const incomplete = {
      ...initial,
      jobs: initial.jobs.map((j) => (j.id === other.id ? j : { ...j, start: null })),
    }
    const selected = cvPositions(incomplete)[0].primary[0]
    expect(initial.claims.find((c) => c.id === selected)?.roleId).toBe(other.id)
  })
  it('網頁只預選原句，歷史 CLI 選句規則不變。輸出不含私人學歷資料及內部代號', () => {
    const d = data(fixture()),
      p = d.positions.find((p) => p.key === direction)!
    expect(compose(d, 'resume', direction).ids).toEqual(p.primary)
    const old = compose(d, 'cv', direction)
    expect(old.ids).toEqual([...p.primary, ...p.extra])
    expect(old.packet.experience).toHaveLength(d.jobs.length)
    const current = compose(d, 'cv', direction, undefined, scope)
    expect(current.ids).toEqual(p.primary)
    expect(current.packet.experience).toHaveLength(1)
    expect(current.packet.education).toEqual([d.schools[0].row])
    expect(JSON.stringify(current.packet)).not.toMatch(
      /education-bay|role-north|blockers|warnings|cv_award_ids|EV11/,
    )
    expect(() => compose(d, 'resume', direction, undefined, scope)).toThrow('CV')
  })
  it('只列額外任職的職銜及月份，略去不想使用的學歷和該學歷的提示，保留其他覆核要求', () => {
    const store = fixture(),
      d = data(store)
    const chosen = { includeJobs: [d.jobs[2].id], omitSchools: [d.schools[0].id] }
    d.schools[0].warnings = ['學歷須覆核']
    d.schools[0].blockers = ['學歷有待辦']
    expect(() => compose(d, 'cv', direction, undefined, scope)).toThrow('學歷有待辦')
    const cv = compose(d, 'cv', direction, undefined, chosen)
    expect(cv.packet.experience).toHaveLength(2)
    expect(cv.packet.experience[1]).toMatchObject({ employer: d.jobs[2].company, projects: [] })
    expect(cv.packet.education).toEqual([])
    expect(cv.warnings).not.toContain('學歷須覆核')
    d.blockers = ['個人檔未確認']
    expect(() => compose(d, 'cv', direction, undefined, chosen)).toThrow('個人檔未確認')
    for (const bad of [
      { includeJobs: ['other'] },
      { omitSchools: ['other'] },
      { includeJobs: [...chosen.includeJobs, ...chosen.includeJobs] },
      { omitSchools: [...chosen.omitSchools, ...chosen.omitSchools] },
    ]) {
      expect(() => compose(d, 'cv', direction, undefined, { ...scope, ...bad })).toThrow('任職及學歷')
    }
  })
  it('顯示的每一次排序都必須改動成稿，涵蓋每個方向的句子和整個項目', () => {
    const d = data(fixture())
    let count = 0
    for (const p of d.positions) {
      const choice = preset(p)
      const packet = (ids: string[]) => compose(d, 'cv', p.key, ids, scope).packet
      for (const { groups } of selectedGroups(d, choice)) {
        const projects = groups.map((g) => g.map((c) => c.id))
        for (const list of [projects, ...projects.map((g) => g.map((id) => [id]))]) {
          for (let i = 0; i < list.length - 1; i++) {
            const moved = moveInGroup(choice, list, i, 1)
            expect(packet(moved.ids)).not.toEqual(packet(choice.ids))
            const reordered = [...list]
            reordered.splice(i, 2, list[i + 1], list[i])
            const back = moveInGroup(moved, reordered, i + 1, -1)
            expect(packet(back.ids)).toEqual(packet(choice.ids))
            count++
          }
        }
      }
    }
    expect(count).toBeGreaterThan(1)
  })
  it('可命名、重開和還原私人版本。欄位次序不影響核對，原句次序必須一致', () => {
    const store = fixture(),
      d = data(store)
    const selected = { includeJobs: [d.jobs[1].id], omitSchools: [d.schools[0].id] }
    const saved = edition(store, selected)
    expect(saved.title).toBe('Autumn application')
    const composed = compose(d, 'cv', direction, undefined, selected)
    expect(canonical(composed.packet)).toBe(canonical(saved.packet))
    expect(fromEdition(d, saved)).toMatchObject({ choice: { ids: saved.ids, ...selected }, identical: true })
    expect(fromEdition(d, { ...saved, ids: [...saved.ids].reverse() })?.identical).toBe(false)
    expect(fromEdition({ ...d, jobs: [...d.jobs, { ...d.jobs[1], id: 'duplicate' }] }, saved)).toBeUndefined()
    const old = JSON.parse(saveVersion(store, d.stamp, direction, 'resume').text).edition
    expect(fromEdition(d, old)?.identical).toBe(true)
    const noSchool = { ...d, schools: [] }
    expect(fromEdition(noSchool, old)).toBeUndefined()
    expect(
      fromEdition({ ...d, schools: [...d.schools, { ...d.schools[0], id: 'duplicate' }] }, old),
    ).toBeUndefined()
    expect(fromEdition({ ...d, claims: [] }, saved)).toBeUndefined()
    expect(() => saveVersion(store, d.stamp, direction, 'cv', undefined, scope, 'Invalid\nlabel')).toThrow(
      '名稱',
    )
    expect(store.versions()).toHaveLength(2)
  })
  it('來源改變時覆核失效的任職及學歷，實際方向名稱即使是 my-cv 也跟一般方向一樣', () => {
    const d = data(fixture())
    const c = { ...preset(d.positions[0]), includeJobs: ['removed-job'], omitSchools: ['removed-school'] }
    const [a] = reconcile([c], d)
    expect(a.review?.missing).toEqual(['removed-job', 'removed-school'])
    expect(a.includeJobs).toEqual([])
    expect(a.omitSchools).toEqual([])
    const [removed] = reconcile([{ ...c, key: 'my-cv' }], { ...d, positions: [] })
    expect(removed.review?.previousTarget).toBe('my-cv')
  })
})
describe('修訂來源時保護引用關係', () => {
  it('僱主改名會列出多個任職、暫停相關簡介、撤銷受影響批准及保留歷史版本', () => {
    const store = fixture()
    const state = store.read()
    setApproval(store, state.stamp, 'catalogue', reviewCase(state, state.stamp, 'catalogue').digest)
    const before = data(store)
    const original = structuredClone(ready(store.read()).data)
    const saved = edition(store)
    const company = { kind: 'employer', id: 'employer-north', title: 'North City Archive' }
    const summary = edit(store, company)
    expect(summary).toContain('2 段任職')
    expect(summary).toContain('Library Engineer')
    expect(summary).toContain('Systems Developer')
    expect(summary).toContain('英文簡介將暫停')
    expect(summary).toContain('批准會撤回')
    const now = data(store)
    expect(now.jobs.filter((j) => j.company === company.title)).toHaveLength(2)
    expect(now.jobs.map((j) => j.id)).toEqual(before.jobs.map((j) => j.id))
    expect(now.jobs.filter((j) => j.employerId !== company.id)).toEqual(
      before.jobs.filter((j) => j.employerId !== company.id),
    )
    expect(store.read().approvals).toEqual([])
    expect(store.version(saved.id)).toEqual(saved)
    expect(saved.packet.experience[0].employer).toBe('North Archive')
    const restored = fromEdition(now, saved)
    expect(restored?.identical).toBe(false)
    expect(restored?.packet.experience[0].employer).toBe(company.title)
    expect(restored?.packet.summary).toBeNull()
    expect(importPreview(store.read(), now.stamp, original).conflicts).toBeGreaterThan(0)
    expect(() => recordSave(store, before.stamp, 'edit', company, 'invalid')).toThrow('資料已更新')
  })
  it('拒絕空白、重複或不存在的僱主，不會默默合併', () => {
    const store = fixture(),
      state = store.read()
    const company = { kind: 'employer', id: 'employer-north' }
    for (const entry of [
      { title: 'cedar   STUDIO' },
      { title: 'North Archive' },
      { title: ' ' },
      { title: 'Unknown', id: 'no-such-id' },
    ]) {
      expect(() => recordPreview(state, state.stamp, 'edit', { ...company, ...entry })).toThrow()
    }
    expect(store.read().stamp).toBe(state.stamp)
  })
  it('修訂學歷保留學業項目及獎項，拒絕無效日期、分數、重複修訂或錯誤確認摘要', () => {
    const store = fixture(),
      state = store.read(),
      d = data(store),
      saved = edition(store)
    const school = d.schools[0]
    const entry = {
      kind: 'education',
      id: school.id,
      title: 'Bay City Institute',
      qualification: 'Diploma in Systems',
      start: '2018-08',
      end: '2020-05',
      classification: 'Distinction',
      cgpa: '3.9 / 4',
    }
    for (const change of [
      { start: '2024-01' },
      { end: '2020-15' },
      { cgpa: undefined },
      { cgpa: '5 / 4' },
      { cgpa: '3.9' },
      { id: 'missing-school' },
    ]) {
      expect(() => recordPreview(state, state.stamp, 'edit', { ...entry, ...change })).toThrow()
    }
    const preview = recordPreview(state, state.stamp, 'edit', entry)
    expect(() =>
      recordSave(store, state.stamp, 'edit', { ...entry, title: 'Another School' }, preview.digest),
    ).toThrow('預覽')
    expect(store.read().stamp).toBe(state.stamp)
    expect(edit(store, entry)).toContain('Bay School → Bay City Institute')
    const now = data(store)
    const row = compose(now, 'cv', direction, undefined, scope).packet.education[0]
    expect(row.results).toEqual(['Distinction', 'CGPA 3.9/4'])
    expect(row.awards).toEqual(school.row.awards)
    expect(now.academics).toEqual(d.academics)
    expect(store.version(saved.id).packet.education[0].school).toBe('Bay School')
    expect(() => recordPreview(store.read(), now.stamp, 'edit', entry)).toThrow('沒有變動')
  })
})
