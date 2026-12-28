import { strict as assert } from 'node:assert'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { join } from 'node:path'
import { mkdtempSync, rmSync, readFileSync, existsSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'

// Exercise the packaged launcher twice in a new folder, without touching
// browser preferences, saved app settings or a real user's workspace.
export async function verifyMac(bundle: string) {
  const base = join(bundle, 'Contents')
  const program = join(base, 'MacOS', 'CareerAtlas')
  const root = mkdtempSync(join(tmpdir(), 'atlas-launch-'))
  const home = join(root, 'Test Workspace')
  const env = { PATH: '/usr/bin:/bin', HOME: root, ATLAS_HOME: home }
  const run = (args: string[], input?: string) =>
    execFileSync(program, ['--cli', ...args], { env, cwd: root, input, encoding: 'utf8' })
  const cli = (...args: string[]) => run(args)
  async function check(initial: boolean) {
    const child = spawn(program, ['--check-launch'], { cwd: root, env, stdio: ['pipe', 'pipe', 'pipe'] })
    const exit = once(child, 'exit')
    let errors = ''
    child.stderr.setEncoding('utf8').on('data', (s) => {
      errors += s
    })
    const timer = setTimeout(() => child.kill(), 20000)
    try {
      const response = await Promise.race([once(child.stdout, 'data'), exit])
      const url = String(response[0]).trim()
      assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/, errors || 'Missing launch URL')
      const landing = await fetch(url)
      assert.match(await landing.text(), /Career Atlas/)
      async function get(route: string) {
        const res = await fetch(url + 'api/' + route, { headers: { 'X-Career-Client': 'dashboard' } })
        assert.equal(res.status, 200)
        return res.json()
      }
      const state = await get('data')
      if (initial) {
        assert.equal(state.setup, true)
        assert.equal((await get('demo/data')).name, 'Morgan Lane')
        assert.equal((await get('data')).setup, true)
        const first = join(base, 'Resources/examples/first.atlas.json')
        assert.deepEqual(await get('exchange/example'), JSON.parse(readFileSync(first, 'utf8')))
        assert.deepEqual(await get('exchange/schema'), JSON.parse(cli('schema')))
        const preview = JSON.parse(cli('import', first))
        assert.equal(JSON.parse(cli('import', first, '--confirm', preview.digest)).added, 5)
        assert.equal((await get('data')).name, 'Alex Taylor')
        const additions = readFileSync(join(base, 'Resources/examples/extend.atlas.json'), 'utf8')
        const pending = JSON.parse(run(['import', '-'], additions))
        assert.equal(pending.added, 2)
        assert.equal(JSON.parse(run(['import', '-', '--confirm', pending.digest], additions)).added, 2)
        assert.equal(JSON.parse(run(['import', '-'], additions)).identical, 2)
      } else {
        assert.equal(state.name, 'Alex Taylor')
        assert.equal(state.claims[0].id, 'OC1')
        assert.equal(state.claims.length, 2)
        assert.equal(JSON.parse(cli('cv', 'volunteers', '--save')).edition.ids.length, 2)
        const { path } = JSON.parse(cli('backup'))
        assert.equal(JSON.parse(cli('restore', path, join(root, 'Recovered'))).versions, 1)
        assert.match(cli('resume', 'outreach'), /weekend reading groups/)
      }
      child.stdin.end()
      const [code] = await exit
      assert.equal(code, 0, errors)
      await assert.rejects(fetch(url, { signal: AbortSignal.timeout(1000) }))
    } finally {
      clearTimeout(timer)
      if (child.exitCode === null && !child.signalCode) {
        child.kill()
        await exit
      }
    }
  }
  try {
    assert.match(readFileSync(join(base, 'Resources/Guide.txt'), 'utf8'), /從本機備份還原副本/)
    assert.equal(cli('where').trim(), home)
    copyFileSync(join(base, 'Resources/examples/first.atlas.json'), join(root, '首批 資料.json'))
    assert.equal(JSON.parse(cli('validate', '首批 資料.json')).valid, true)
    assert.equal(JSON.parse(run(['validate', '-'], cli('example'))).valid, true)
    assert.equal(existsSync(home), false)
    await check(true)
    await check(false)
    console.log('已驗證內置 CLI、啟動、示範隔離、兩批匯入、重開、匯出、版本、備份、還原及結束。')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
