// Optional local benchmark. No active vault path or private data is used.
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { sample } from '../examples/library.ts'
import { Library } from '../src/core/library.ts'
import { git } from '../src/core/history.ts'
import { markdown, saveIndex } from '../src/core/writing.ts'
import { requireValid } from '../src/core/checks.ts'
import { dashboardServer } from '../src/http.ts'
import type { Snapshot } from '../src/shared/model.ts'

function populate(root: string, approved: number) {
  const run = (...args: string[]) =>
    git(
      root,
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'user.name=Atlas Test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgsign=false',
      ...args,
    )
  const commit = () => {
    run('add', '-A', '--', '.')
    run('commit', '-qm', 'Synthetic benchmark')
    return run('rev-parse', 'HEAD').trim()
  }
  run('init', '-q')
  const common = { visibility: 'private', status: 'user-confirmed', source: 'sample-source' }
  const codes = Array.from(
    { length: 40 },
    (_, i) => 'Q' + String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26)),
  )
  for (const [i, code] of codes.entries()) {
    const title = 'Training programme ' + (i + 1)
    const header = {
      ...common,
      type: 'project',
      id: 'project-' + code.toLowerCase(),
      code,
      title,
      cv_title: title,
      employer_id: 'employer-north',
      role_id: 'role-north-java',
      skill_ids: ['java'],
      start_date: null,
      end_date: null,
    }
    const body = [
      '# ' + title,
      '',
      '## CV bullets',
      '',
      '| ID | Sentence | Skills |',
      '| --- | --- | --- |',
      ...Array.from(
        { length: 5 },
        (_, n) =>
          `| **${code}${n + 1}** | Checked booking ${n + 1} for the programme at branch ${i + 1}. | java |`,
      ),
    ].join('\n')
    writeFileSync(
      join(root, '03-projects/north', code.toLowerCase() + '-programme.md'),
      markdown(header, body),
    )
  }
  const source = commit()
  if (approved) {
    const cases = (review: string | null) => {
      for (const [i, code] of codes.slice(0, approved).entries()) {
        const slug = 'programme-' + (i + 1)
        const title = 'Reading programme ' + (i + 1)
        const header = {
          ...common,
          type: 'website-project',
          id: 'web-' + slug,
          slug,
          title,
          source_project_id: 'project-' + code.toLowerCase(),
          source_revision: source,
          bullet_ids: [code + '1'],
          description: 'Booking review for readers.',
          featured: false,
          visibility: review ? 'public' : 'public-review',
          reviewed_revision: review,
          reviewed_on: review ? '2026-12-27' : null,
        }
        writeFileSync(
          join(root, '09-website', slug + '.md'),
          markdown(header, '# ' + title + '\n\nA regional reading service.'),
        )
      }
    }
    cases(null)
    cases(commit())
    commit()
  }
  saveIndex(new Library(root))
  requireValid(new Library(root))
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
  const { dir, dispose } = sample()
  try {
    populate(dir, approved)
    const server = dashboardServer(dir, 'demo')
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
        format: 'resume',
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
    dispose()
  }
}

console.log('Career Atlas', process.version, process.platform, process.arch, '· median ms')
const profiles = []
for (const approved of [0, 4, 12]) profiles.push(await profile(approved))
console.table(profiles)
