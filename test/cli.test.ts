import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { appRoot } from '../src/paths.ts'
import { example, fixture, sample, temporary } from './fixture.ts'
import { setApproval, reviewCase } from '../src/service.ts'
import { exchangeSpec } from '../src/core/schema.ts'

function invoke(dir: string, ...args: string[]) {
  const result = spawnSync(process.execPath, ['src/cli.ts', ...args], {
    cwd: appRoot,
    encoding: 'utf8',
    // No interpreter wrappers, network, Git, user config or neighboring data.
    env: { PATH: '', ATLAS_HOME: dir, NODE_NO_WARNINGS: '1', SystemRoot: process.env.SystemRoot },
    maxBuffer: 10 * 1024 * 1024,
  })
  if (result.error) throw result.error
  return result
}
function run(dir: string, ...args: string[]) {
  const result = invoke(dir, ...args)
  expect(result.status, result.stderr).toBe(0)
  return result.stdout
}
const first = 'examples/first.atlas.json'
const extra = 'examples/extend.atlas.json'

describe('Standalone CLI with an empty search path', () => {
  it('documents and validates independent input before touching a workspace', () => {
    const dir = join(temporary(), 'never-created')
    expect(JSON.parse(run(dir, 'schema'))).toEqual(exchangeSpec())
    expect(JSON.parse(run(dir, 'example'))).toEqual(example())
    expect(JSON.parse(run(dir, 'validate', first)).valid).toBe(true)
    expect(JSON.parse(run(dir, 'validate', extra, '--against', first)).valid).toBe(true)
    expect(invoke(dir, 'validate', extra).status).toBe(1)
    expect(run(dir, 'where').trim()).toBe(dir)
    expect(existsSync(dir)).toBe(false)
  })
  it('supports direct producer output on stdin, including confirmation and machine-readable conflicts', () => {
    const dir = temporary()
    const send = (doc: unknown, ...args: string[]) =>
      spawnSync(process.execPath, ['src/cli.ts', 'import', '-', ...args], {
        cwd: appRoot,
        encoding: 'utf8',
        input: JSON.stringify(doc),
        env: { PATH: '', ATLAS_HOME: dir },
      })
    const result = send(example())
    expect(result.status).toBe(0)
    const digest = JSON.parse(result.stdout).digest
    expect(send(example(), '--confirm', digest).status).toBe(0)
    const conflicting = send({
      format: 'career-atlas',
      version: 1,
      profile: { name: 'Someone', timezone: 'UTC' },
    })
    expect(conflicting.status).toBe(1)
    expect(JSON.parse(conflicting.stdout)).toMatchObject({ digest: null, conflicts: 1 })
    expect(JSON.parse(run(dir, 'export')).profile.name).toBe('Alex Taylor')
  })
  it('accepts only strict UTF-8 JSON with explicit format and version', () => {
    const dir = temporary()
    const file = join(dir, 'invalid.json')
    for (const body of [
      Buffer.from([0xc0, 0x80]),
      'name: Foo',
      '{"version":1,"version":2}',
      JSON.stringify({ format: 'other', version: 1 }),
    ]) {
      writeFileSync(file, body)
      const result = invoke(dir, 'validate', file)
      expect(result.status).toBe(1)
      expect(result.stdout).toEqual('')
      expect(result.stderr).toMatch(/UTF-8|JSON/)
    }
    expect(existsSync(join(dir, 'workspace.sqlite'))).toBe(false)
  })
  it('can create, preview twice without writing, confirm, export, back up and restore independently', () => {
    const parent = temporary()
    const dir = join(parent, 'Personal Atlas')
    const plan = JSON.parse(run(dir, 'import', first))
    expect(plan.added).toBe(5)
    expect(invoke(dir, 'check').status).toBe(1)
    expect(invoke(dir, 'import', first, '--confirm', '0'.repeat(64)).status).toBe(1)
    expect(JSON.parse(run(dir, 'import', first)).digest).toBe(plan.digest)
    expect(JSON.parse(run(dir, 'import', first, '--confirm', plan.digest)).added).toBe(5)
    expect(invoke(dir, 'import', first, '--confirm', plan.digest).status).toBe(1)
    const next = JSON.parse(run(dir, 'import', extra))
    run(dir, 'import', extra, '--confirm', next.digest)
    expect(run(dir, 'check')).toContain('2 個方向')
    expect(run(dir, 'timeline')).toContain('Outreach Coordinator')
    expect(run(dir, 'find', 'OC2')).toContain('volunteers')
    expect(run(dir, 'preview', 'volunteers')).toContain('補充建議（舊版 cv 會納入）')
    expect(JSON.parse(run(dir, 'cv', 'volunteers', '--json')).experience[0].projects[0].bullets).toHaveLength(
      2,
    )
    expect(run(dir, 'resume', 'volunteers')).toContain('Trained volunteers')
    expect(JSON.parse(run(dir, 'resume', 'volunteers', '--save')).edition.ids).toEqual(['OC2'])
    const file = join(parent, 'private.atlas.json')
    writeFileSync(file, run(dir, 'export'))
    expect(JSON.parse(run(dir, 'validate', file)).valid).toBe(true)
    const backup = JSON.parse(run(dir, 'backup'))
    const dest = join(parent, 'recovered')
    expect(JSON.parse(run(dir, 'restore', backup.path, dest)).versions).toBe(1)
    expect(run(dest, 'export')).toBe(readFileSync(file, 'utf8'))
    expect(run(dest, 'sqlite')).toContain('experience.sqlite')
    expect(run(dest, 'check')).toContain('1 份已保存版本')
  })
  it('prints JSON on stdout and keeps all confirmation warnings on stderr', () => {
    const dir = temporary()
    fixture(sample(), dir)
    const result = invoke(dir, 'resume', 'technical-lead', '--json')
    expect(result.status).toBe(0)
    expect(result.stderr).toContain('待本人覆核')
    expect(JSON.parse(result.stdout).name).toBe('Morgan Lane')
    expect(result.stdout).not.toMatch(/待本人覆核|result-exhibition|private_terms/)
    expect(invoke(dir, 'resume', 'system-analyst', 'EV4', 'EV7').status).toBe(1)
  })
  it('initializes a profile explicitly, never automatically switches an existing one', () => {
    const dir = temporary()
    expect(run(dir, 'init', 'Jordan Lee', 'Asia/Hong_Kong')).toContain('已建立')
    expect(run(dir, 'check')).toContain('尚未測試履歷生成')
    expect(invoke(dir, 'init', 'Second', 'UTC').status).toBe(1)
    expect(JSON.parse(run(dir, 'export')).profile.name).toBe('Jordan Lee')
    expect(invoke(dir, 'use', 'other').status).toBe(1)
    expect(invoke(dir, 'import', first, '--force').status).toBe(1)
  })
  it('exports only independently approved cases, a private listing never serves as consent', () => {
    const dir = temporary()
    const db = fixture(sample(), dir)
    expect(run(dir, 'site')).toContain('私人草稿')
    expect(invoke(dir, 'site', 'catalogue').stdout).toBe('')
    expect(JSON.parse(run(dir, 'site', '--bundle')).projects).toEqual([])
    const state = db.read()
    const proof = reviewCase(state, state.stamp, 'catalogue')
    setApproval(db, state.stamp, 'catalogue', proof.digest)
    expect(JSON.parse(run(dir, 'site', '--bundle'))).toEqual({ version: 1, projects: [proof.fields] })
    expect(JSON.parse(run(dir, 'site', 'catalogue'))).toEqual(proof.fields)
  })
})
