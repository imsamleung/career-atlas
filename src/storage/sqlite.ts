import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { Library } from '../core/library.ts'
import { DataError, ensure, roleIds } from '../core/schema.ts'
import { appRoot, within } from '../paths.ts'

const schema = readFileSync(new URL('./report.sql', import.meta.url), 'utf8')

// All columns are explicitly selected. Numbers identify roles and employers within this report only.
function populate(sql: DatabaseSync, source: Library) {
  function rows(table: string, width: number) {
    const insert = sql.prepare('INSERT INTO ' + table + ' VALUES (' + Array(width).fill('?').join(',') + ')')
    return (...values: SQLInputValue[]) => insert.run(...values)
  }
  rows('reports', 2)(new Date().toISOString(), 'Career Atlas · private snapshot · regenerate from Markdown')
  const skill = rows('skills', 3)
  for (const item of source.skills.values()) {
    source.safe(item.id.replaceAll('-', ' '), '技能鍵')
    source.safe(item.group, '技能分類')
    skill(item.id, item.name, item.group)
  }
  const role = rows('roles', 8),
    roleSkill = rows('role_skills', 2)
  const employers = source.of('employer')
  const ids = new Map<string, number>()
  for (const [index, job] of source.jobs.entries()) {
    const number = index + 1
    ids.set(job.id, number)
    role(
      number,
      employers.indexOf(job.employer) + 1,
      job.title,
      job.start_date,
      job.end_date,
      job.ongoing == null ? null : Number(job.ongoing),
      job.engagement ?? null,
      job.employer.status,
    )
    for (const key of job.skill_ids) roleSkill(number, key)
  }
  const project = rows('projects', 6),
    stage = rows('project_roles', 3),
    projectSkill = rows('project_skills', 3)
  for (const p of source.projects.values()) {
    project(p.code, p.cv_title, p.delivery_status, p.start_date, p.end_date, p.status)
    for (const id of roleIds(p)) stage(p.code, ids.get(id)!, p.cv_titles_by_role[id] ?? p.cv_title)
    for (const key of source.projectSkills(p)) projectSkill(p.code, key, 'direct')
    for (const key of p.context_skill_ids) projectSkill(p.code, key, 'context')
  }
  const academicSkill = rows('academic_skills', 3)
  for (const [index, p] of source.of('academic-project').entries()) {
    for (const key of p.skill_ids) academicSkill(index + 1, key, 'direct')
    for (const key of p.context_skill_ids) academicSkill(index + 1, key, 'context')
  }
  const claim = rows('claims', 6),
    claimSkill = rows('claim_skills', 2)
  for (const c of source.claims.values()) {
    claim(
      c.id,
      c.work.type === 'project' ? c.work.code : null,
      c.role ? ids.get(c.role.id)! : null,
      c.text,
      c.work.status,
      source.blocked(c.id) ?? null,
    )
    for (const key of c.skills) claimSkill(c.id, key)
  }
  const evidence = rows('evidence', 6),
    reference = rows('claim_evidence', 2)
  for (const [i, item] of source.of('achievement').entries()) {
    evidence(
      i + 1,
      source.records.get(item.subject_id)!.type,
      source.evidenceLevel(item),
      item.status,
      item.reviewed_on ?? null,
      source.evidenceLevel(item) === 'verified' ? (item.verified_on ?? null) : null,
    )
    for (const id of item.bullet_ids) reference(id, i + 1)
  }
  const position = rows('positions', 2),
    selection = rows('selections', 4)
  for (const [key, item] of source.positions) {
    source.safe(key.replaceAll('-', ' '), '方向鍵')
    position(key, item.title)
    for (const [tier, list] of [
      ['primary', item.bullet_ids],
      ['extra', item.cv_extra_ids],
      ['alternative', item.alternative_bullet_ids],
    ] as const) {
      list.forEach((id, i) => selection(key, tier, i + 1, id))
    }
  }
}

function defaultFile(root: string) {
  let path = root
  for (const segment of ['local-only', 'queries']) {
    path = join(path, segment)
    if (!existsSync(path)) mkdirSync(path, { mode: 0o700 })
    ensure(lstatSync(path).isDirectory(), '查詢檔目錄不可使用符號連結')
  }
  const exclude = join(path, '.gitignore')
  if (!lstatSync(exclude, { throwIfNoEntry: false }))
    writeFileSync(exclude, '*\n', { mode: 0o600, flag: 'wx' })
  return join(path, 'career.sqlite')
}

// Replace only an Atlas-managed report. Never open an existing source file for writing.
function checkTarget(file: string) {
  ensure(
    ['-wal', '-shm', '-journal'].every((suffix) => !lstatSync(file + suffix, { throwIfNoEntry: false })),
    '請先關閉正在使用此檔案的 SQLite 工具',
  )
  const existing = lstatSync(file, { throwIfNoEntry: false })
  if (!existing) return
  ensure(existing.isFile(), '查詢檔不可為符號連結或目錄')
  const message = '目標並非 Career Atlas 產生的查詢檔，原檔已保留。'
  try {
    const prior = new DatabaseSync(file, { readOnly: true })
    try {
      ensure(prior.prepare('PRAGMA application_id').get()?.application_id === 1128354892, message)
      ensure(
        prior.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name='reports'").get(),
        message,
      )
    } finally {
      prior.close()
    }
  } catch {
    throw new DataError(message)
  }
}

export function exportSqlite(root: string, target?: string) {
  const source = new Library(root, 'report')
  const raw = target ?? defaultFile(root)
  ensure(
    isAbsolute(raw) && raw.endsWith('.sqlite') && basename(raw) !== '.sqlite',
    '請指定以 .sqlite 結尾的完整絕對路徑。',
  )
  ensure(existsSync(dirname(raw)), '查詢檔的上層目錄不存在。')
  const file = join(realpathSync(dirname(resolve(raw))), basename(raw))
  ensure(!within(appRoot, file), '查詢檔不可寫入程式目錄。')
  ensure(
    !within(root, file) || within(join(root, 'local-only', 'queries'), file),
    '經歷庫中的查詢檔只可存放於 local-only/queries/。',
  )
  checkTarget(file)
  const tmp = mkdtempSync(join(dirname(file), '.atlas-report-'))
  const staged = join(tmp, 'report.sqlite')
  try {
    const db = new DatabaseSync(staged)
    try {
      db.exec(schema)
      db.exec('BEGIN')
      populate(db, source)
      db.exec('COMMIT')
      ensure(
        !db.prepare('PRAGMA foreign_key_check').all().length &&
          db.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok',
        'SQLite 完整性檢查未通過',
      )
    } finally {
      db.close()
    }
    chmodSync(staged, 0o400)
    checkTarget(file)
    renameSync(staged, file)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  return `私人查詢檔已重建 · ${target ?? relative(root, file)} · ${source.projects.size} 個項目 · ${source.claims.size} 句素材 · ${source.skills.size} 項技能`
}
