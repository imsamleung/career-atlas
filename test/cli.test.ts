import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { root } from './fixture.ts'
import { Library } from '../src/core/library.ts'
import { resumeData } from '../src/core/selection.ts'
import { compose } from '../src/shared/compose.ts'
import { appRoot } from '../src/paths.ts'

function invoke(...args: string[]) {
  return spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', ...args], {
    cwd: appRoot,
    env: { ...process.env, CAREER_VAULT: root },
    encoding: 'utf8',
  })
}

describe('命令列出口', () => {
  it('網站格式不夾帶私人清單，格式說明不需要讀取經歷庫', () => {
    const site = invoke('site', '--bundle')
    expect(site.status).toBe(0)
    expect(JSON.parse(site.stdout)).toEqual({ version: 1, projects: [] })
    const result = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'schema'], {
      cwd: appRoot,
      env: { ...process.env, CAREER_VAULT: 'not-a-vault' },
      encoding: 'utf8',
    })
    expect(result.status).toBe(0)
    expect(JSON.parse(result.stdout).record.oneOf).toHaveLength(16)
  })
  it('JSON 可直接解析，私人的覆核提示只寫到標準錯誤', () => {
    const ids = ['EX13', 'LS6']
    const result = invoke('resume', 'java-backend', ...ids, '--json')
    expect(result.status).toBe(0)
    const expected = compose(resumeData(new Library(root, 'application')), 'resume', 'java-backend', ids)
    expect(JSON.parse(result.stdout)).toEqual(expected.packet)
    expect(result.stderr).toContain('簡介已省略')
    expect(result.stdout).not.toContain('待本人覆核')
  })
  it.each([
    ['cv', 'unknown-direction'],
    ['resume', 'technical-lead', 'EV4', 'EV7'],
    ['resume', 'system-analyst', '--manifest', '--json'],
    ['site', 'example-not-approved'],
    ['find', ''],
  ])('輸入無效時中止 %s %s 且不輸出部分結果', (...args) => {
    const result = invoke(...args)
    expect(result.status).toBe(1)
    expect(result.stdout).toBe('')
    expect(result.stderr.trim()).not.toBe('')
    expect(result.stderr).not.toContain(root)
  })
})
