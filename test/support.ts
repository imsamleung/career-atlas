import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { appRoot } from '../src/paths.ts'
import { Workspace, ready } from '../src/storage/workspace.ts'
import { dashboardServer } from '../src/http.ts'
import { Library } from '../src/core/library.ts'
import type { Dataset } from '../src/core/schema.ts'
import { importPreview, importApply } from '../src/service.ts'
import { sample } from '../examples/library.ts'

export { sample }

export function example(which: 'first' | 'extend' = 'first') {
  return JSON.parse(readFileSync(join(appRoot, 'examples', which + '.atlas.json'), 'utf8')) as unknown
}
export function add(store: Workspace, input: unknown) {
  const state = store.read()
  const { digest } = importPreview(state, state.stamp, input)
  if (!digest) throw new Error('Fixture conflict')
  return importApply(store, state.stamp, input, digest)
}
export function revise(store: Workspace, change: (data: Dataset) => void) {
  store.change(store.read().stamp, (state) => {
    const data = structuredClone(ready(state).data)
    change(data)
    return { kind: 'records', next: new Library(data), result: null }
  })
}
export async function withWorkspace(
  action: (url: string, store: Workspace) => Promise<void>,
  initial: unknown = sample(),
) {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-browser-'))
  const store = new Workspace(dir)
  try {
    if (initial) add(store, initial)
    const server = dashboardServer(store)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Test port unavailable')
    try {
      await action('http://127.0.0.1:' + address.port, store)
    } finally {
      server.close()
      server.closeAllConnections()
      await once(server, 'close')
    }
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
}
