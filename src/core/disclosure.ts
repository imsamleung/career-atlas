import { DataError, normalized, ensure, type Doc } from './schema.ts'
import { parseRecord, read, splitMarkdown } from './reader.ts'
import type { Library } from './library.ts'

function nameMatch(text: string, term: string) {
  if (!/^[\x20-\x7E]+$/.test(term)) return text.includes(term)
  const quoted = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|[^a-z0-9])${quoted}(?![a-z0-9])`).test(text)
}

// This is a conservative check for common contact formats, not a substitute for review.
export function hasContact(input: string) {
  const text = normalized(input).replace(/\b(?:asp|vb|ado)\.net(?=\s|[,.]?(?:\s|$))/g, 'framework')
  if (
    /(?:\w+:\/\/|www\.|\b(?:mailto|tel):|@|\b[\p{L}0-9-]+\.(?:com|hk|org|net|io|dev|edu|gov|co|me|ca|uk|au|sg|de|fr|in|jp|cn|tw|app|info)\b)/iu.test(
      text,
    )
  )
    return true
  const withoutDates = text.replace(/\b[12]\d{3}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?\b/g, ' ')
  return /(?:^|[^\p{L}\d])(?:\+\s*)?\(?(?:\d[\s().-]*){7,14}\d(?!\d)/u.test(withoutDates)
}

type DisplayField = 'employer' | 'profile' | 'display' | { measurement: string }
// These checks supplement manual review. Only explicit output fields pass through here.
export function guardText(companies: Doc<'employer'>[], projects: Doc<'project'>[]) {
  const clients = projects.flatMap((p) => p.private_terms).map(normalized)
  const aliases = companies.flatMap((c) => c.private_terms).map(normalized)
  const titles = companies.map((c) => normalized(c.title))
  const terms = [...new Set([...clients, ...aliases, ...titles])]
  return (text: string, path: string, field: DisplayField = 'display') => {
    const raw = normalized(text.replace(/[\u200b\u00ad\ufeff]/g, ''))
    const measure = typeof field === 'object' ? field.measurement : undefined
    const value = measure ? raw.replace('{{measurement}}', measure) : raw
    // A verified decimal can have more than seven digits. Keep the phone
    // heuristic for adjacent numbers without treating that decimal as a phone.
    const contact =
      measure && measure.replace(/\D/g, '').length > 7
        ? raw.replace('{{measurement}}', measure.replace(/\D/g, '').slice(0, 7))
        : value
    // A sole trader may use their own name. This exception never applies to
    // aliases, clients, other employers, sentences or public cases.
    const blocked =
      field === 'employer'
        ? clients
        : field === 'profile'
          ? [
              ...clients,
              ...aliases,
              ...titles.filter(
                (title, i) =>
                  title !== value || !companies[i].roles.some((role) => role.engagement === 'self-employed'),
              ),
            ]
          : terms
    const forbidden = /[<>]|\]\(|\d+\s*%/
    ensure(
      value &&
        !hasContact(contact) &&
        !forbidden.test(raw) &&
        !blocked.some((term) => nameMatch(value, term)),
      `${path} 含須檢查的名稱、聯絡資料、連結或百分比`,
    )
  }
}

export function siteFields(page: Doc<'website-project'>) {
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    featured: page.featured,
    body: page.body
      .trim()
      .replace(/^# [^\n]+\n?/, '')
      .trim(),
  }
}

export function validatePage(db: Library, page: Doc<'website-project'>) {
  const label = page.path
  const project = db.record(page.source_project_id, 'project')
  ensure(label === `09-website/${page.slug}.md`, `${label} 網址與檔名不一致`)
  ensure(
    page.bullet_ids.every((id) => db.claims.get(id)?.work === project),
    `${label} 引用其他項目的原句`,
  )
  const display = siteFields(page)
  ensure(display.body, `${label} 案例缺少正文`)
  // A soft line break can render as a space or disappear (notably in CJK).
  const joined = display.body.replace(/[ \t]*\n[ \t]*/g, '')
  for (const field of new Set([display.slug, display.title, display.description, display.body, joined])) {
    db.safe(field, label)
    db.safe(field.replaceAll('-', ' '), label)
    ensure(
      !/[/#`]|\*\*|\b[A-Z]{2,}\d+\b|\b(?:project|role|employer|achievement)-/.test(field),
      `${label} 只可保留匿名展示文字`,
    )
  }
  const approved = page.visibility === 'public'
  ensure(
    approved || (!page.reviewed_on && !page.reviewed_revision),
    `${label} 私人稿或送審稿不可保留批准資料`,
  )
  ensure(page.visibility === 'private' || page.source_revision, `${label} 須指定來源版本`)
  // A stale case must remain visible for repair. Check all pins for a full vault
  // audit and check each selected case again immediately before releasing it.
  if (db.scope === 'all') checkVersions(db, page)
}

function checkVersions(db: Library, page: Doc<'website-project'>) {
  const label = page.path
  const project = db.record(page.source_project_id, 'project')
  const original = page.source_revision && db.history.project(page.source_revision, project)
  if (page.visibility !== 'public') return
  ensure(
    page.status === 'user-confirmed' &&
      page.reviewed_on &&
      page.reviewed_revision &&
      !page.gaps.length &&
      page.bullet_ids.length,
    `${label} 尚未完成公開審批`,
  )
  ensure(
    project.status === 'user-confirmed' && !project.gaps.length && original === read(db.root, project.path),
    `${label} 上游資料已改或尚未核准`,
  )
  const ref = db.history.revision(page.reviewed_revision)
  const draft = splitMarkdown(db.history.file(ref, label), label)
  const fields = [
    'id',
    'type',
    'source_project_id',
    'source_revision',
    'bullet_ids',
    'slug',
    'title',
    'description',
    'featured',
  ] as const
  ensure(
    draft.fields.visibility === 'public-review' &&
      draft.body === page.body &&
      fields.every((k) => JSON.stringify(draft.fields[k]) === JSON.stringify(page[k])),
    `${label} 展示文字與送審版本不符`,
  )
  for (const id of page.bullet_ids) ensure(!db.blocked(id), `${label} 原句 ${id} 不可輸出`)
}

// One snapshot can share a source commit and review commit across many pages.
// Fall back to independent checks if a pin is missing so the browser can
// identify the affected page. Preloading never authorizes a release.
export function preloadApprovals(db: Library) {
  const pages = db.of('website-project').filter((p) => p.source_revision || p.visibility === 'public')
  if (pages.length < 2 || !db.history.versioned) return
  try {
    const head = db.history.head()
    const files: { ref: string; path: string }[] = []
    for (const page of pages) {
      if (page.source_revision)
        files.push({
          ref: db.history.revision(page.source_revision),
          path: db.record(page.source_project_id, 'project').path,
        })
      if (page.visibility !== 'public') continue
      files.push({ ref: head, path: page.path })
      if (page.reviewed_revision)
        files.push({ ref: db.history.revision(page.reviewed_revision), path: page.path })
    }
    db.history.prefetch(files)
    return head
  } catch (error) {
    if (!(error instanceof DataError)) throw error
  }
}

export function requireApproval(db: Library, page: Doc<'website-project'>, head = 'HEAD') {
  ensure(page.visibility === 'public', '未獲公開批准')
  checkVersions(db, page)
  const content = read(db.root, page.path)
  ensure(
    JSON.stringify(parseRecord(content, page.path)) === JSON.stringify(page),
    `${page.path} 已更新，請重新載入`,
  )
  const issue = `${page.path} 未提交或與提交內容不符，請核對批准內容及換行格式`
  let committed: string
  try {
    committed = db.history.file(head, page.path)
  } catch (error) {
    if (!(error instanceof DataError)) throw error
    throw new DataError(issue)
  }
  ensure(committed === content, issue)
}

// Review screens keep a suspended page visible for repair. Actual exports
// always run requireApproval again and fail the entire requested output.
export function approvalIssue(db: Library, page: Doc<'website-project'>, head?: string) {
  if (page.visibility !== 'public') return
  try {
    requireApproval(db, page, head)
  } catch (error) {
    if (!(error instanceof DataError)) throw error
    return error.message
  }
}

export function release(db: Library, slug: string) {
  ensure(db.scope === 'site', '公開匯出必須使用獨立網站讀取範圍')
  const page = db.of('website-project').find((p) => p.slug === slug)
  ensure(page?.visibility === 'public', '案例不存在或未獲公開批准')
  return approvedFields(db, page)
}

function approvedFields(db: Library, page: Doc<'website-project'>, head?: string) {
  validatePage(db, page)
  requireApproval(db, page, head)
  return siteFields(page)
}

// Return the complete approved set in a stable order. A failed review aborts the entire export.
export function siteBundle(db: Library) {
  ensure(db.scope === 'site', '公開匯出必須使用獨立網站讀取範圍')
  const head = preloadApprovals(db)
  const projects = db
    .of('website-project')
    .filter((p) => p.visibility === 'public')
    .map((p) => approvedFields(db, p, head))
  ensure(!head || db.history.head() === head, '網站提交已更新，請重新核對後再匯出')
  return { version: 1 as const, projects }
}
