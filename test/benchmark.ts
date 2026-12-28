// Local benchmark using only synthetic records and an isolated on-disk database.
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { sample, add } from './support.ts'
import { requireValid } from '../src/core/checks.ts'
import { collections } from '../src/core/schema.ts'
import { ready, Workspace } from '../src/storage/workspace.ts'
import { reviewCase, setApproval } from '../src/service.ts'
import { dashboardServer } from '../src/http.ts'
import type { Snapshot } from '../src/shared/model.ts'

function populate(store: Workspace, approved: number) {
  const doc = sample()
  const codes = Array.from(
    { length: 40 },
    (_, i) => 'Q' + String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26)),
  )
  for (const [i, code] of codes.entries()) {
    const title = 'Training programme ' + (i + 1)
    const id = 'project-' + code.toLowerCase()
    const role = 'role-north-java'
    doc.projects.push(
      collections.projects.parse({
        id,
        code,
        title,
        cv_title: title,
        employer_id: 'employer-north',
        status: 'user-confirmed',
        role_ids: [role],
        skill_ids: ['java'],
      }),
    )
    for (let j = 1; j <= 5; j++)
      doc.claims.push({
        id: code + j,
        work_id: id,
        role_id: role,
        skill_ids: ['java'],
        text: 'Checked booking ' + j + ' for the programme at branch ' + (i + 1) + '.',
      })
    if (i < approved)
      doc.cases.push({
        id: 'programme-' + i,
        title,
        project_id: id,
        claim_ids: [code + '1'],
        description: 'Community reading project.',
        body: 'A regional library service.',
        featured: false,
      })
  }
  add(store, doc)
  for (let i = 0; i < approved; i++) {
    const state = store.read()
    const id = 'programme-' + i
    const { digest } = reviewCase(state, state.stamp, id)
    setApproval(store, state.stamp, id, digest)
  }
  requireValid(ready(store.read()))
}
async function median(action: () => Promise<unknown>, n = 7) {
  await action()
  const times: number[] = []
  for (let i = 0; i < n; i++) {
    const start = performance.now()
    await action()
    times.push(performance.now() - start)
  }
  return Number(times.sort((a, b) => a - b)[Math.floor(n / 2)].toFixed(1))
}

async function profile(approved: number) {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-bench-'))
  const store = new Workspace(dir)
  try {
    populate(store, approved)
    const server = dashboardServer(store)
    try {
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      const address = server.address()
      assert(address && typeof address === 'object')
      const origin = 'http://127.0.0.1:' + address.port
      async function call<T>(path: string, body?: object): Promise<T> {
        const result = await fetch(origin + '/api/' + path, {
          method: body ? 'POST' : 'GET',
          headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Career-Client': 'dashboard' },
          body: JSON.stringify(body),
        })
        const data = await result.json()
        assert(result.ok, 'Unexpected response from ' + path + ' · ' + result.status)
        return data as T
      }
      const data = await call<Snapshot>('data')
      const stamp = data.stamp
      assert.equal(data.sites.filter((p) => p.ready).length, approved)
      const download = {
        key: 'system-analyst',
        format: 'cv',
        scope: { includeJobs: [], omitSchools: [] },
        ids: ['EV11', 'EV2', 'LS6'],
        output: 'json',
        stamp,
      }
      const entry = { kind: 'skill', key: 'scheduling', name: 'Scheduling', group: 'Planning' }
      assert.match((await call<{ text: string }>('export', download)).text, /Improved title search/)
      return {
        claims: data.claims.length,
        approved,
        readMs: await median(() => call('data')),
        exportMs: await median(() => call('export', download)),
        previewMs: await median(() => call('records/preview', { stamp, entry }), 5),
      }
    } finally {
      server.closeAllConnections()
      await new Promise<void>((done) => server.close(() => done()))
    }
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

console.log('Career Atlas', process.version, process.platform, process.arch, '· median ms')
const profiles = []
for (const approved of [0, 4, 12]) profiles.push(await profile(approved))
console.table(profiles)
