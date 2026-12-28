import {
  readFileSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
  mkdirSync,
  copyFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { ready } from '../src/storage/workspace.ts'
import { exportSqlite } from '../src/storage/sqlite.ts'
import { find } from '../src/core/search.ts'
import { snapshot } from '../src/core/snapshot.ts'
import { fixture, revise, sample, temporary } from './fixture.ts'

function setup() {
  const dir = temporary()
  const root = fixture(sample(), dir)
  return { root, file: join(dir, 'reports', 'experience.sqlite'), dir }
}
function inspect(file: string, check: (db: DatabaseSync) => void) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    check(db)
  } finally {
    db.close()
  }
}
describe('SQLite 私人查詢檔', () => {
  it('項目原句明確使用的職位技能也可由矩陣、搜尋和報表找回', () => {
    const { root, file } = setup()
    revise(root, (d) => {
      d.roles.find((r) => r.id === 'role-north-senior')!.skill_ids.push('design', 'python')
      d.claims.find((c) => c.id === 'LS6')!.skill_ids.push('design')
    })
    const db = ready(root.read())
    const project = snapshot(root.read(), []).projects.find((p) => p.code === 'LS')!
    expect(project.skills).toEqual(['java', 'sql', 'design'])
    expect(find(db, 'design')).toContain('實作　Pebble Title Search')
    exportSqlite(root)
    inspect(file, (sql) => {
      const skill = sql.prepare('SELECT * FROM skill_matrix WHERE skill_id=?')
      expect(skill.get('design')).toMatchObject({ direct_roles: 1, direct_projects: 1, supporting_claims: 1 })
      expect(skill.get('python')).toMatchObject({ direct_roles: 1, direct_projects: 0, supporting_claims: 0 })
    })
  })
  it('保留多職位項目、無項目的原句、證據覆核狀態及選材次序', () => {
    const { root, file } = setup()
    exportSqlite(root)
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o400)
    inspect(file, (db) => {
      expect(db.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' })
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
      expect(db.prepare('SELECT count(*) AS n FROM claim_catalogue').get()?.n).toBe(29)
      const claim = db.prepare('SELECT * FROM claim_catalogue WHERE claim_id=?')
      expect(claim.get('BK1')).toMatchObject({ project: 'Catalogue Upgrade', role: 'Systems Developer' })
      expect(claim.get('BK9')).toMatchObject({ project: 'Catalogue Maintenance', role: 'Library Engineer' })
      expect(claim.get('ST1')).toMatchObject({ project: null, role: 'Application Assistant' })
      expect(claim.get('LS6')).toMatchObject({ evidence_status: 'corroborated', directions: 2 })
      expect(claim.get('EX13')).toMatchObject({ evidence_review_status: 'needs-confirmation' })
      expect(
        db
          .prepare(
            "SELECT claim_id FROM position_material WHERE direction='system-analyst' AND tier='primary' ORDER BY priority",
          )
          .all()
          .map((r) => r.claim_id),
      ).toEqual(['EV11', 'EV2', 'LS6'])
      expect(() => db.exec('DELETE FROM projects')).toThrow()
    })
  })
  it('分開項目實作、背景、職位與學業技能', () => {
    const { root, file } = setup()
    exportSqlite(root)
    inspect(file, (db) => {
      const skill = db.prepare('SELECT * FROM skill_matrix WHERE skill_id=?')
      expect(skill.get('spring-boot')).toMatchObject({
        direct_projects: 1,
        context_projects: 1,
        supporting_claims: 1,
      })
      expect(skill.get('angular')).toMatchObject({
        direct_projects: 0,
        context_projects: 1,
        supporting_claims: 0,
      })
      expect(skill.get('java')).toMatchObject({ direct_roles: 1 })
      expect(skill.get('python')).toMatchObject({ academic_projects: 1, direct_projects: 0 })
      expect(skill.get('design')).toMatchObject({ academic_context: 1, academic_projects: 0 })
    })
  })
  it('略過個人資料、網站與歷史版本，輸出欄位省略敏感名稱、路徑及備註', () => {
    const { root, file, dir } = setup()
    exportSqlite(root)
    const bytes = readFileSync(file)
    for (const term of [
      'Morgan Lane',
      'private@example.invalid',
      'Pebble',
      'role-north',
      'employer-cedar',
      'Bay School',
      'workspace.sqlite',
      '70%',
      'The change is recorded.',
      dir,
    ]) {
      expect(bytes.includes(term)).toBe(false)
    }
    expect(bytes.includes('Improved title search')).toBe(true)
  })

  it('報表可以重建，刪除報表不會改動工作區', () => {
    const { root, file } = setup()
    const state = root.read()
    exportSqlite(root)
    exportSqlite(root)
    expect(root.read().stamp).toBe(state.stamp)
    unlinkSync(file)
    expect(ready(root.read()).data).toEqual(ready(state).data)
  })
  it('拒絕覆寫主庫副本、外來資料庫或使用中的報表', () => {
    const { root, file, dir } = setup()
    mkdirSync(join(dir, 'reports'))
    copyFileSync(join(dir, 'workspace.sqlite'), file)
    const original = readFileSync(file)
    expect(() => exportSqlite(root)).toThrow('原檔已保留')
    expect(readFileSync(file)).toEqual(original)
    unlinkSync(file)
    writeFileSync(file, 'foreign')
    expect(() => exportSqlite(root)).toThrow('原檔已保留')
    expect(readFileSync(file, 'utf8')).toBe('foreign')
    unlinkSync(file)
    exportSqlite(root)
    const valid = readFileSync(file)
    writeFileSync(file + '-wal', 'active')
    expect(() => exportSqlite(root)).toThrow('關閉')
    expect(readFileSync(file)).toEqual(valid)
  })
  it('拒絕透過符號連結接觸工作區或其他資料夾', () => {
    const { root, file, dir } = setup()
    symlinkSync(temporary(), join(dir, 'reports'), 'dir')
    expect(() => exportSqlite(root)).toThrow('符號連結')
    unlinkSync(join(dir, 'reports'))
    mkdirSync(join(dir, 'reports'))
    symlinkSync(join(dir, 'workspace.sqlite'), file)
    expect(() => exportSqlite(root)).toThrow('符號連結')
    expect(ready(root.read()).claims.size).toBe(29)
  })
})
