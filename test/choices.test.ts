import { describe, expect, it } from 'vitest'
import { preset, reconcile } from '../dashboard/src/choices.ts'
import { Library } from '../src/core/library.ts'
import { snapshot } from '../src/core/snapshot.ts'
import { root } from './fixture.ts'

const data = snapshot(new Library(root, 'dashboard'))
const position = data.positions.find((p) => p.key === data.defaultPosition)!

describe('切換方向及更新選材', () => {
  it('長短版各自跟隨預設，調整過的次序保留至本人作決定', () => {
    const resume = preset(position)
    const cv = preset(position, 'cv')
    const edited = { ...cv, ids: [...cv.ids].reverse() }
    const next = { ...data, positions: [{ ...position, primary: ['EV1', 'EV11'] }] }
    const changed = reconcile([resume, edited], next)
    expect(changed[0].ids).toEqual(['EV1', 'EV11'])
    expect(changed[0].review).toBeUndefined()
    expect(changed[1].review?.missing).toEqual([])
    expect(changed[1].ids).toEqual(edited.ids)
    expect(reconcile(changed, next)[1].review).toBeDefined()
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
    expect(reconcile([draft], { ...data, positions: [] })[0]).toMatchObject({ key: '', ids: [] })
    expect(reconcile([], data)[0]).toEqual(draft)
  })
})
