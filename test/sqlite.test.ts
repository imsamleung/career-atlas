import { readFileSync, readdirSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { appRoot, selectVault } from '../src/paths.ts'
import { exportSqlite } from '../src/storage/sqlite.ts'
import { Library } from '../src/core/library.ts'
import { createIndex } from '../src/core/index.ts'
import { find } from '../src/core/search.ts'
import { snapshot } from '../src/core/snapshot.ts'
import { fixture } from './fixture.ts'

function setup() {
  const archive = fixture()
  const root = selectVault(archive.dir)
  const target = fixture().dir
  const file = join(target, 'analysis.sqlite')
  return { archive, root, target, file }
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
  it('項目原句明確使用的職位技能也可由矩陣、搜尋、索引和報表找回', () => {
    const { archive, root, file } = setup()
    archive.edit('02-employment/north.md', 'skill_ids: []', 'skill_ids: [design, python]')
    archive.edit(
      '03-projects/north/ls-title-search.md',
      'Designed the title index. | sql',
      'Designed the title index. | sql, design',
    )
    const db = new Library(root, 'dashboard')
    const project = snapshot(db).projects.find((p) => p.code === 'LS')!
    expect(project.skills).toEqual(['java', 'sql', 'design'])
    expect(find(db, 'design')).toContain('實作　Pebble Title Search')
    expect(
      createIndex(db)
        .split('\n')
        .find((line) => line.includes('`design`')),
    ).toContain('[LS]')
    exportSqlite(root, file)
    inspect(file, (sql) => {
      const skill = sql.prepare('SELECT * FROM skill_matrix WHERE skill_id=?')
      expect(skill.get('design')).toMatchObject({ direct_roles: 1, direct_projects: 1, supporting_claims: 1 })
      expect(skill.get('python')).toMatchObject({ direct_roles: 1, direct_projects: 0, supporting_claims: 0 })
    })
  })
  it('保留多職位項目、無項目的原句、證據覆核狀態及選材次序', () => {
    const { root, file } = setup()
    exportSqlite(root, file)
    expect(statSync(file).mode & 0o777).toBe(0o400)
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
    exportSqlite(root, file)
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
    const { root, file, archive } = setup()
    for (const path of [
      '01-profile/profile.md',
      '01-profile/contact.md',
      '08-cv/sample.md',
      '09-website/catalogue.md',
    ]) {
      archive.write(path, 'Unreadable private document')
    }
    exportSqlite(root, file)
    const bytes = readFileSync(file)
    for (const term of [
      'Unreadable private document',
      'North Archive',
      'Morgan Lane',
      'private@example.invalid',
      'Pebble',
      'role-north',
      'employer-cedar',
      'Bay School',
      '03-projects',
      '70%',
      'The change is recorded.',
      root,
    ]) {
      expect(bytes.includes(term)).toBe(false)
    }
    expect(bytes.includes('Improved title search')).toBe(true)
  })
  it('直接讀取 Markdown，重建失敗保留上一版，刪除查詢檔不會影響經歷庫', () => {
    const { root, file, target, archive } = setup()
    exportSqlite(root, file)
    const original = readFileSync(file)
    const path = '03-projects/north/ls-title-search.md'
    archive.edit(path, 'Improved title search', 'Pebble title search')
    expect(() => exportSqlite(root, file)).toThrow('含須檢查')
    expect(readFileSync(file).equals(original)).toBe(true)
    archive.edit(path, 'Pebble title search', 'Refined title search')
    exportSqlite(root, file)
    expect(readFileSync(file).includes('Refined title search')).toBe(true)
    expect(readdirSync(target).some((x) => x.startsWith('.atlas-report-'))).toBe(false)
    unlinkSync(file)
    expect(new Library(root).claims.get('LS6')?.text).toContain('Refined title search')
  })
  it('快照預設存於私人庫的 local-only/queries，拒絕寫入程式或來源目錄', () => {
    const { root, file, target } = setup()
    expect(exportSqlite(root)).toContain('career.sqlite')
    expect(statSync(join(root, 'local-only/queries/career.sqlite')).mode & 0o777).toBe(0o400)
    symlinkSync(root, join(target, 'alias'), 'dir')
    for (const invalid of [
      'relative.sqlite',
      file + '.txt',
      join(root, 'data.sqlite'),
      join(target, 'alias/data.sqlite'),
      join(appRoot, 'sample.sqlite'),
      join(root, '04-skills', 'test.sqlite'),
    ]) {
      expect(() => exportSqlite(root, invalid)).toThrow()
    }
  })
  it('不覆寫其他資料庫、符號連結、一般檔案或正在使用的查詢檔', () => {
    const { root, file } = setup()
    const unrelated = new DatabaseSync(file)
    unrelated.exec('CREATE TABLE personal(name TEXT)')
    unrelated.close()
    const original = readFileSync(file)
    expect(() => exportSqlite(root, file)).toThrow('原檔已保留')
    expect(readFileSync(file).equals(original)).toBe(true)
    const alias = file + '-alias.sqlite'
    symlinkSync(file, alias)
    expect(() => exportSqlite(root, alias)).toThrow('符號連結')
    writeFileSync(file, 'personal')
    expect(() => exportSqlite(root, file)).toThrow('原檔已保留')
    expect(readFileSync(file, 'utf8')).toBe('personal')
    unlinkSync(file)
    exportSqlite(root, file)
    writeFileSync(file + '-wal', 'open')
    expect(() => exportSqlite(root, file)).toThrow('關閉')
  })
})
