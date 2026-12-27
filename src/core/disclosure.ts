import { normalized, ensure, type Doc } from './schema.ts'
import { read, splitMarkdown } from './reader.ts'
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

// These checks supplement manual review. Only explicit output fields pass through here.
export function guardText(companies: Doc<'employer'>[], projects: Doc<'project'>[]) {
  const clients = projects.flatMap((p) => p.private_terms).map(normalized)
  const terms = [
    ...new Set([...clients, ...companies.flatMap((c) => [c.title, ...c.private_terms]).map(normalized)]),
  ]
  return (text: string, path: string, employer = false) => {
    const value = normalized(text)
    const forbidden = /[<>]|\]\(|\d+\s*%/
    ensure(
      value &&
        !hasContact(value) &&
        !forbidden.test(value) &&
        !(employer ? clients : terms).some((term) => nameMatch(value, term)),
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
  for (const field of [display.slug, display.title, display.description, ...display.body.split(/\n+/)]) {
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

export function requireApproval(db: Library, page: Doc<'website-project'>) {
  ensure(page.visibility === 'public', '未獲公開批准')
  checkVersions(db, page)
  const content = read(db.root, page.path)
  ensure(db.history.file('HEAD', page.path) === content, `${page.path} 有未提交的修改，須重新審閱`)
}

export function release(db: Library, slug: string) {
  ensure(db.scope === 'site', '公開匯出必須使用獨立網站讀取範圍')
  const page = db.of('website-project').find((p) => p.slug === slug)
  ensure(page?.visibility === 'public', '案例不存在或未獲公開批准')
  validatePage(db, page)
  requireApproval(db, page)
  return siteFields(page)
}

// Return the complete approved set in a stable order. A failed review aborts the entire export.
export function siteBundle(db: Library) {
  ensure(db.scope === 'site', '公開匯出必須使用獨立網站讀取範圍')
  const projects = db
    .of('website-project')
    .filter((p) => p.visibility === 'public')
    .map((p) => release(db, p.slug))
  return { version: 1 as const, projects }
}
