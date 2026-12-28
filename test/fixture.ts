import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach } from 'vitest'
import { Workspace } from '../src/storage/workspace.ts'
import { add, sample } from './support.ts'
export { add, revise, example, sample } from './support.ts'

const dispose: (() => void)[] = []
afterEach(() => {
  for (const close of dispose.splice(0).reverse()) close()
})
export function temporary() {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-test-'))
  dispose.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
export function fixture(initial: unknown = sample(), dir?: string) {
  const store = new Workspace(dir)
  dispose.push(() => store.close())
  if (initial) add(store, initial)
  return store
}
