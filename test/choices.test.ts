import { describe, expect, it } from 'vitest'
import { preset, reconcile, selectedGroups, moveInGroup, toggleClaim } from '../dashboard/src/choices.ts'
import { demoStore } from '../src/http.ts'
import { snapshot } from '../src/core/snapshot.ts'

const store = demoStore()
const data = snapshot(store.read(), [])
store.close()
const position = data.positions.find((p) => p.key === data.defaultPosition)!

describe('切換方向及更新選材', () => {
  it('只預選指定的原句，更新時只讓未修改的稿件跟隨預設', () => {
    const current = preset(position)
    expect(current.ids).toEqual(position.primary)
    expect(current.ids).not.toContain(position.extra[0])
    const edited = { ...current, ids: [...current.ids].reverse() }
    const next = { ...data, positions: [{ ...position, primary: ['EV1', 'EV11'] }] }
    const fresh = reconcile([current], next)
    expect(fresh[0].ids).toEqual(['EV1', 'EV11'])
    expect(fresh[0].review).toBeUndefined()
    const changed = reconcile([edited], next)
    expect(changed[0].review?.missing).toEqual([])
    expect(changed[0].ids).toEqual(edited.ids)
    expect(reconcile(changed, next)[0].review).toBeDefined()
  })
  it('首次匯入方向時保留本分頁修改過的選材，待用戶明確核對新預設', () => {
    const [initial] = reconcile([], { ...data, positions: [], defaultPosition: null })
    expect(initial.temporary).toBe(true)
    expect(reconcile([initial], data)[0]).toEqual(preset(position))
    const draft = {
      ...initial,
      ids: ['EV11', 'EV2'],
      includeJobs: [data.jobs[2].id],
      omitSchools: [data.schools[0].id],
    }
    const [current] = reconcile([draft], data)
    expect(current).toMatchObject({
      key: position.key,
      ids: draft.ids,
      includeJobs: draft.includeJobs,
      omitSchools: draft.omitSchools,
      review: { missing: [] },
    })
    expect(current.temporary).toBeFalsy()
    expect(reconcile([current], data)[0]).toEqual(current)
    const sameKey = { ...position, key: initial.key }
    expect(reconcile([draft], { ...data, positions: [sameKey] })[0].review).toBeDefined()
  })
  it('按任職與項目分組，可移動整組或同一組的句子', () => {
    const current = preset(position)
    const [{ groups }] = selectedGroups(data, current)
    expect(groups.map((g) => g.map((c) => c.id))).toEqual([['EV11', 'EV2'], ['LS6']])
    expect(moveInGroup(current, [['EV11'], ['EV2']], 0, 1).ids).toEqual(['EV2', 'EV11', 'LS6'])
    expect(moveInGroup(current, [['EV11', 'EV2'], ['LS6']], 0, 1).ids).toEqual(['LS6', 'EV11', 'EV2'])
    const alt = data.claims.find((c) => c.id === 'LS7')!
    expect(toggleClaim({ ...current, includeJobs: [alt.roleId!] }, alt).includeJobs).toEqual([])
  })
  it('刪除自訂原句時保留其餘順序並明示缺少的代號，重新讀取不能跳過核對', () => {
    const draft = { ...preset(position), ids: ['EV11', 'REMOVED1', 'LS6'] }
    const changed = reconcile([draft], data)
    expect(changed[0].ids).toEqual(['EV11', 'LS6'])
    expect(changed[0].review?.missing).toEqual(['REMOVED1'])
    expect(reconcile(changed, data)[0].review).toEqual(changed[0].review)
  })
  it('目前方向消失時，顯示更換方向的提示，最後一個方向消失也不保留過期選句', () => {
    const next = { ...data, positions: data.positions.filter((p) => p.key !== position.key) }
    const draft = preset(position)
    expect(reconcile([draft], next)[0].review?.previousTarget).toBe(position.key)
    expect(reconcile([draft], { ...data, positions: [], claims: [] })[0]).toMatchObject({ key: '', ids: [] })
    expect(reconcile([], data)[0]).toEqual(draft)
  })
})
