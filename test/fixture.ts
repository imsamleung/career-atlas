import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, cpSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { afterAll, afterEach } from 'vitest'
import { git } from '../src/core/history.ts'
import { sample } from '../examples/library.ts'

const original = sample()
export const root = original.dir
afterAll(original.dispose)
const temporary: string[] = []
afterEach(() => {
  for (const folder of temporary.splice(0)) rmSync(folder, { force: true, recursive: true })
})
export function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-test-'))
  temporary.push(dir)
  cpSync(root, dir, { recursive: true })
  function write(path: string, content: string) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
  function read(path: string) {
    return readFileSync(join(dir, path), 'utf8')
  }
  function edit(path: string, from: string | RegExp, to: string) {
    const original = read(path)
    const text = original.replace(from, to)
    if (original === text) throw new Error('Test fixture no longer matches ' + path)
    write(path, text)
  }
  function commit() {
    git(dir, 'add', '-A', '--', '.')
    git(
      dir,
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'user.name=Local Test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-qm',
      'test(records): Create test data',
    )
    return git(dir, 'rev-parse', 'HEAD').trim()
  }
  return { dir, write, read, edit, commit }
}
