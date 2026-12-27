import { mkdirSync, readdirSync, realpathSync, renameSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { fixture } from './fixture.ts'
import { appRoot, selectVault } from '../src/paths.ts'
import { git } from '../src/core/history.ts'
import { Library } from '../src/core/library.ts'
import { manifest, newProject } from '../src/core/writing.ts'
import { release } from '../src/core/disclosure.ts'
import { snapshot } from '../src/core/snapshot.ts'
import { template } from '../src/core/reader.ts'

const project = '03-projects/north/ls-title-search.md'
const role = 'role-north-java'
function relocate(dir: string) {
  const next = join(dir, 'vault')
  const entries = readdirSync(dir).filter((p) => !p.startsWith('.'))
  mkdirSync(next)
  for (const name of entries) renameSync(join(dir, name), join(next, name))
  return next
}

describe('經歷庫搬遷', () => {
  it('搬遷前後按同一 ID 找出正確版本，程式改動不妨礙選材', () => {
    const { dir, write, read, commit } = fixture()
    git(dir, 'init', '-q')
    const previous = newProject(new Library(dir), role, 'XA', 'old')
    const old = commit()
    const saved = manifest(new Library(dir, 'application'), 'system-analyst', 'resume', ['LS6'])
    write(saved.path, saved.text)
    unlinkSync(join(dir, previous))
    const next = relocate(dir)
    const base = read('vault/' + project)
    write('vault/' + project, base + '\nOther edition\n')
    const current = commit()
    const db = new Library(next)
    const item = db.record('project-ls', 'project')
    expect(db.one('cv-version').source_revision).toBe(old)
    expect(db.history.project(old, item)).toBe(base)
    expect(db.history.project(current, item)).toBe(base + '\nOther edition\n')
    expect(() => newProject(db, role, 'XA', 'new')).toThrow('曾用於')
    write('app/new.ts', '// Unrelated code')
    expect(manifest(db, 'system-analyst', 'resume', ['LS6']).text).toContain(current)
    write('vault/' + project, base)
    expect(() => manifest(db, 'system-analyst', 'resume', ['LS6'])).toThrow('來源變更')
    const created = newProject(db, role, 'XB', 'other')
    commit()
    unlinkSync(join(next, created))
    commit()
    expect(() => newProject(new Library(next), role, 'XB', 'again')).toThrow('曾用於')
  })
  it('送審版本可留在搬遷前，已批准稿必須屬於新路徑與當前提交', () => {
    const { dir, write, commit } = fixture()
    git(dir, 'init', '-q')
    const origin = commit()
    const path = '09-website/example.md'
    const copy = template(dir, 'website-project')
      .replace('slug: replace', 'slug: example')
      .replace('project-xx', 'project-ls')
      .replace('bullet_ids: []', 'bullet_ids: [LS6]')
      .replace('source_revision: null', 'source_revision: ' + origin)
      .replace('private', 'public-review')
    write(path, copy)
    const reviewed = commit()
    const next = relocate(dir)
    const final = copy
      .replace('draft', 'user-confirmed')
      .replace('public-review', 'public')
      .replace('reviewed_on: null', 'reviewed_on: "2026-12-27"')
      .replace('[L02]', '[]')
      .replace('reviewed_revision: null', 'reviewed_revision: ' + reviewed)
    write('vault/' + path, final)
    commit()
    const output = () => release(new Library(next, 'site'), 'example')
    expect(output().slug).toBe('example')
    write('vault/' + path, final.replace('Readers', 'Other readers'))
    expect(output).toThrow('送審版本')
  })
  it('外置庫只寫入所選位置。路徑有誤時不使用預設經歷庫', () => {
    const { dir, read } = fixture()
    expect(selectVault(dir)).toBe(realpathSync(dir))
    for (const input of ['', appRoot, join(dir, 'missing'), '../vault'])
      expect(() => selectVault(input)).toThrow()
    const result = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'src/cli.ts', 'new-project', role, 'XZ', 'demo'],
      {
        cwd: appRoot,
        env: { ...process.env, CAREER_VAULT: dir },
        encoding: 'utf8',
      },
    )
    expect(result.status).toBe(0)
    expect(read('03-projects/north/xz-demo.md')).toContain('id: project-xz')
  })
  it('切換至獨立經歷庫時只採用該庫的 Git 歷史', () => {
    const external = fixture(),
      unrelated = fixture()
    git(external.dir, 'init', '-q')
    git(unrelated.dir, 'init', '-q')
    unrelated.write('unrelated.txt', 'another repo')
    const elsewhere = unrelated.commit()
    const expected = external.commit()
    const result = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'src/cli.ts', 'resume', 'system-analyst', '--manifest'],
      {
        cwd: appRoot,
        env: {
          ...process.env,
          CAREER_VAULT: external.dir,
          GIT_DIR: join(unrelated.dir, '.git'),
          GIT_WORK_TREE: unrelated.dir,
          GIT_INDEX_FILE: join(unrelated.dir, '.git/index'),
        },
        encoding: 'utf8',
      },
    )
    expect(result.status).toBe(0)
    expect(result.stdout).toContain(expected)
    expect(result.stdout).not.toContain(elsewhere)
  })
  it('單獨的資料副本可以預覽，缺少 Git 歷史時不顯示已核准來源', () => {
    const { dir, edit } = fixture()
    edit('09-website/catalogue.md', 'source_revision: null', 'source_revision: deadbee')
    const data = snapshot(new Library(dir, 'dashboard'))
    expect(data.sites[0].current).toBe(false)
    expect(data.versioned).toBe(false)
    expect(() => new Library(dir)).toThrow('Git 歷史')
    expect(() => manifest(new Library(dir, 'application'), 'system-analyst', 'resume', ['LS6'])).toThrow(
      'Git 歷史',
    )
  })
})
