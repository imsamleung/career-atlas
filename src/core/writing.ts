import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { stringify } from 'yaml'
import { markdownPaths, parseRecord, splitMarkdown, template } from './reader.ts'
import { Library } from './library.ts'
import { resumeData } from './selection.ts'
import { compose } from '../shared/compose.ts'
import { codePattern, DataError, ensure, slug } from './schema.ts'
import { createIndex } from './index.ts'
import type { Format } from '../shared/model.ts'

export function markdown(header: Record<string, unknown>, body: string) {
  // Shared selections (e.g. primary and summary IDs) must serialize as plain arrays.
  return (
    '---\n' +
    stringify(header, { lineWidth: 0, aliasDuplicateObjects: false }) +
    '---\n\n' +
    body.trim() +
    '\n'
  )
}
export function saveIndex(db: Library) {
  const path = join(db.root, 'INDEX.md')
  const previous = lstatSync(path, { throwIfNoEntry: false })
  ensure(!previous || previous.isFile(), 'INDEX.md 必須為普通檔案')
  const text = createIndex(db)
  if (previous && readFileSync(path, 'utf8') === text) return
  // A concurrent refresh sees either the old page or the complete new index.
  const temp = join(db.root, '.INDEX-' + randomUUID() + '.tmp')
  writeFileSync(temp, text, { flag: 'wx', mode: 0o600 })
  try {
    renameSync(temp, path)
  } catch (error) {
    unlinkSync(temp)
    throw error
  }
}
export function availableCode(db: Library, code: string) {
  ensure(codePattern.test(code), '代號請用兩個或以上大寫英文字母')
  const lower = code.toLowerCase()
  const id = 'project-' + lower
  ensure(
    !db.projects.has(code) &&
      !db.records.has(id) &&
      !db.roles.has(id) &&
      ![...db.claims.keys()].some((key) => key.match(/^[A-Z]+/)?.[0] === code),
    '項目代號、紀錄 ID 或原句前綴已被使用',
  )
  ensure(
    !markdownPaths(db.root, '03-projects').some((path) =>
      path
        .split('/')
        .at(-1)!
        .startsWith(lower + '-'),
    ),
    '此代號已有檔案，請重新讀取紀錄',
  )
  const prior = db.history.previouslyUsed(code)
  ensure(!prior, `此代號曾用於本機版本 ${prior}，請另選代號`)
  return id
}
export function newProject(db: Library, rid: string, code: string, purpose: string) {
  const employer = db.roles.get(rid)?.employer
  ensure(employer, '請從任職索引選擇有效職位 ID')
  ensure(slug.test(purpose), '用途請用小寫英數和連字號')
  const id = availableCode(db, code)
  const lower = code.toLowerCase()
  const company = employer.id.slice('employer-'.length)
  const folder = '03-projects/' + company
  const file = `${folder}/${lower}-${purpose}.md`
  const title = purpose
    .split('-')
    .map((s) => s[0].toUpperCase() + s.slice(1))
    .join(' ')
  db.safe(title, '用途')
  const { fields, body } = existsSync(join(db.root, '10-templates/README.md'))
    ? splitMarkdown(template(db.root, 'project'), '項目範本')
    : {
        fields: {
          private_terms: [],
          type: 'project',
          gaps: [],
          start_date: null,
          end_date: null,
          skill_ids: [],
          project_role: null,
          delivery_status: null,
          launch_date: null,
        },
        body: '# Draft\n\n## Scope\n\n## Contribution\n\n## Outcome\n',
      }
  const data = {
    ...fields,
    id,
    code,
    employer_id: employer.id,
    role_id: rid,
    title,
    cv_title: title,
    status: 'draft',
    visibility: 'private',
  }
  const description = body
    .split(/^## CV bullets$/m)[0]
    .replace(/^# .+$/m, '# ' + title)
    .replace('employer-key.md', company + '.md')
  const content = markdown(data, description)
  const parsed = parseRecord(content, file)
  ensure(
    parsed.type === 'project' &&
      !parsed.skill_ids.length &&
      !parsed.context_skill_ids.length &&
      !parsed.additional_role_ids.length,
    '請清除範本的示例資料',
  )
  try {
    const dir = join(db.root, folder)
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 })
    ensure(lstatSync(dir).isDirectory(), '僱主目錄不可使用符號連結')
    writeFileSync(join(db.root, file), content, { flag: 'wx', mode: 0o600 })
  } catch {
    throw new DataError(`無法新建 ${file}，請核對路徑與權限。原有檔案不會被覆寫。`)
  }
  return file
}

export function manifest(db: Library, key: string, format: Format, ids: string[], date = new Date()) {
  const current = new Library(db.root, 'application')
  const ref = current.history.cleanSourceRevision(current.applicationRecords.map((doc) => doc.path))
  ensure(current.sourceStamp === db.sourceStamp, '來源變更，請重新載入後核對選句。')
  compose(resumeData(current), format, key, ids)
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: db.vault.timezone }).format(date)
  const prefix = `${key}-${format}-${day}`
  const local = existsSync(join(db.root, '08-cv')) ? readdirSync(join(db.root, '08-cv')) : []
  const versions = [...local, ...current.history.editionNames(prefix)]
    .filter((f) => f.startsWith(prefix + '-v'))
    .map((f) => Number(f.match(/-v(\d+)\.md$/)?.[1] ?? 0))
  const number = 'v' + String(Math.max(0, ...versions) + 1).padStart(2, '0')
  const stem = prefix + '-' + number
  const path = '08-cv/' + stem + '.md'
  const position = db.positions.get(key)
  ensure(position, '未知方向')
  const title = [position.title, format, day, number].join(' · ')
  const data = {
    id: 'version-' + stem,
    type: 'cv-version',
    title,
    status: 'draft',
    visibility: 'private',
    gaps: [],
    format,
    position_id: position.id,
    source_revision: ref,
    selected_on: day,
    bullet_ids: ids,
  }
  const text = markdown(data, '# ' + title)
  const parsed = parseRecord(text, path)
  ensure(parsed.type === 'cv-version', '履歷清單格式錯誤')
  current.history.edition(parsed)
  ensure(current.history.head() === ref, '來源版本已變更，請重新載入後核對選句。')
  return { path, text }
}
