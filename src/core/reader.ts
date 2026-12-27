import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
import { join, posix } from 'node:path'
import { parseDocument } from 'yaml'
import { DataError, ensure, recordSchema, slug, stem, type Doc, type Scope } from './schema.ts'
import { contactPath, folders, ignored, includesRecord, inputFolders } from './layout.ts'

export const skillRow = /^\| `([a-z0-9-]+)` \| ([^|]+?) \| ([^|]+?) \|\s*$/

export function read(root: string, path: string) {
  try {
    const file = join(root, path)
    ensure(lstatSync(file).isFile(), '')
    return readFileSync(file, 'utf8')
  } catch {
    throw new DataError(`${path} 無法讀取，請確認檔案位置及權限`)
  }
}

// Only named input folders can contribute records. Outputs and symlinks are never followed.
export function markdownPaths(root: string, folder: string): string[] {
  function walk(dir: string): string[] {
    ensure(lstatSync(join(root, dir)).isDirectory(), `${dir} 須為本機目錄`)
    return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
      const path = dir + '/' + entry.name
      if (ignored.has(path) || entry.name.startsWith('.')) return []
      ensure(!entry.isSymbolicLink(), `${path} 紀錄不能使用符號連結`)
      if (entry.isDirectory()) return walk(path)
      if (!/\.md$/i.test(entry.name)) return []
      ensure(entry.isFile() && entry.name.endsWith('.md'), `${path} 請使用小寫 .md 副檔名`)
      ensure(folder === '03-projects' || dir === folder, `${path} 請放在 ${folder} 第一層`)
      return [path]
    })
  }
  return lstatSync(join(root, folder), { throwIfNoEntry: false }) ? walk(folder).sort() : []
}

export function splitMarkdown(raw: string, path: string) {
  const match = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*\n([\s\S]*)$/.exec(raw.replace(/\r\n/g, '\n'))
  ensure(match, `${path} 缺少 YAML 檔首`)
  try {
    const parsed = parseDocument(match[1], { uniqueKeys: true, prettyErrors: false, logLevel: 'silent' })
    if (parsed.errors.length || parsed.warnings.length) throw new Error()
    const fields: unknown = parsed.toJS({ maxAliasCount: 0 })
    ensure(fields && typeof fields === 'object' && !Array.isArray(fields), '')
    return { fields: fields as Record<string, unknown>, body: match[2] }
  } catch {
    // A parser message could contain the original contact field.
    throw new DataError(`${path} YAML 格式錯誤，請檢查重複欄位、縮排或別名`)
  }
}

export function parseRecord(raw: string, path: string): Doc {
  const { fields, body } = splitMarkdown(raw, path)
  const result = recordSchema.safeParse(fields)
  if (!result.success) {
    const issue = result.error.issues[0]
    const safePath = issue.path
      .filter((key) => typeof key === 'number' || /^[a-z_]{1,36}$/.test(String(key)))
      .join('.')
    throw new DataError(`${path} · ${safePath || '檔首'} 格式不符或有未知欄位（${issue.code}）`)
  }
  const h = result.data
  ensure(folders[path.split('/')[0]]?.includes(h.type), `${path} 類型與目錄不符`)
  if (h.type === 'navigation') ensure(path === '09-website/README.md', `${path} 導覽應放在網站指南`)
  else ensure(slug.test(stem(path)) && stem(path) !== 'readme', `${path} 檔名須為小寫英數及連字號`)
  const headings = body.match(/^# .+$/gm)
  ensure(headings?.length === 1 && headings[0] === '# ' + h.title, `${path} H1 須唯一並符合 title`)
  return { ...h, path, body }
}

export type Candidate = { path: string; text: string }
export function readRecords(
  root: string,
  scope: Scope,
  candidate?: Candidate,
  folders = inputFolders[scope],
) {
  const docs: Doc[] = []
  for (const folder of folders) {
    const files = markdownPaths(root, folder)
    if (candidate?.path.startsWith(folder + '/') && !files.includes(candidate.path))
      files.push(candidate.path)
    for (const file of files.sort()) {
      if (!includesRecord(scope, file)) continue
      const doc = parseRecord(file === candidate?.path ? candidate.text : read(root, file), file)
      if (folder === '01-profile') {
        ensure(
          file === (doc.type === 'profile' ? '01-profile/profile.md' : contactPath),
          `${file} 個人資料位置不符`,
        )
      }
      docs.push(doc)
    }
  }
  return docs
}

const headings = { 'CV bullets': ['ID', '英文原句', '對應技能'], Languages: ['Language', 'Proficiency'] }
export function table(doc: Pick<Doc, 'body' | 'path'>, title: keyof typeof headings) {
  const columns = headings[title].length
  const parts = doc.body.split(new RegExp('^## ' + title + '[ \\t]*$', 'm'))
  if (parts.length === 1) {
    ensure(
      title !== 'CV bullets' || !/^\s*\|\s*\*\*[A-Z]+\d+\*\*/m.test(doc.body),
      `${doc.path} 原句應放在 CV bullets 表`,
    )
    return []
  }
  ensure(parts.length === 2, `${doc.path} 重複 ${title} 段落`)
  const rows = parts[1]
    .split(/^## /m)[0]
    .trim()
    .split('\n')
    .map((s) => s.trim())
  ensure(
    rows.length >= 3 &&
      rows[1]
        .split('|')
        .slice(1, -1)
        .every((t) => /^:?-{3,}:?$/.test(t.trim())),
    `${doc.path} ${title} 表頭不符`,
  )
  const data: string[][] = []
  let ended = false
  for (const [i, row] of rows.entries()) {
    if (!row.startsWith('|') && i > 1) {
      ensure(!/^(?:- |\*\*[A-Z]+\d+)/.test(row), `${doc.path} ${title} 有表外項目`)
      ended = true
      continue
    }
    const cells = row.split('|').map((x) => x.trim())
    ensure(
      !ended &&
        cells.shift() === '' &&
        cells.pop() === '' &&
        cells.length === columns &&
        cells.every(Boolean),
      `${doc.path} ${title} 應有 ${columns} 欄`,
    )
    if (!i)
      ensure(
        cells.every((cell, index) => cell === headings[title][index]) ||
          (title === 'CV bullets' && cells.join('|') === 'ID|Sentence|Skills'),
        `${doc.path} ${title} 欄名或次序有誤`,
      )
    if (i > 1) data.push(cells)
  }
  ensure(data.length, `${doc.path} ${title} 不可留空表`)
  return data
}

export function readDecisions(root: string) {
  if (!existsSync(join(root, '00-governance/decisions.md')))
    return {
      open: [] as string[],
      resolved: [] as string[],
      decisions: [] as string[],
      sources: ['owner'],
      descriptions: new Map<string, string>(),
    }
  const text = read(root, '00-governance/decisions.md')
  const [pending, done, ...duplicates] = text.split(/^## (?:已處理|Resolved)[ \t]*\r?$/m)
  ensure(done !== undefined && !duplicates.length, '核對清單須有一個 ## Resolved 或 ## 已處理 段落')
  function codes(section: string) {
    return [...section.matchAll(/<a id="([hml]\d+)"><\/a>([HML]\d+)/g)].map(([, anchor, code]) => {
      ensure(anchor === code.toLowerCase(), '待辦代號與錨點不符')
      return code
    })
  }
  const open = codes(pending)
  const resolved = codes(done)
  const decisions = [...open, ...resolved]
  const sources = [...text.matchAll(/^\| `([a-z0-9-]+)` \|/gm)].map((m) => m[1])
  ensure(
    new Set(decisions).size === decisions.length && new Set(sources).size === sources.length,
    '重複的來源或待辦代號',
  )
  if (!sources.includes('owner')) sources.push('owner')
  const descriptions = new Map(
    open.map((code) => [
      code,
      pending
        .split('\n')
        .find((line) => line.includes('</a>' + code))
        ?.split('|')[2]
        ?.trim() || '待確認',
    ]),
  )
  return { open, resolved, decisions, sources, descriptions }
}

export function template(root: string, name: string) {
  const guide = ['positioning', 'cv-version', 'website-project'].includes(name) ? 'outputs' : 'README'
  const source = read(root, `10-templates/${guide}.md`).replace(/\r\n/g, '\n')
  const section = source.split(`<a id="${name}"></a>`)[1]?.split('<a id=')[0]
  const block = section?.match(/^```markdown\n([\s\S]*?)^```$/m)?.[1]
  ensure(block, `找不到 ${name} 範本`)
  return block
}

export function localTarget(from: string, link: string) {
  const [file, anchor] = link.split('#', 2)
  return { path: file ? posix.normalize(posix.join(posix.dirname(from), file)) : from, anchor }
}

// Both "XX1–3" and "XX1–XX3" are used in human-readable Markdown link labels.
export function claimLinks(from: string, body: string) {
  const links: { id: string; path: string }[] = []
  for (const [, label, target] of body.matchAll(/\[([^\]\n]+)\]\(([^)\n]*#cv-bullets)\)/g)) {
    if (/^https?:\/\//i.test(target)) continue
    const { path } = localTarget(from, target)
    for (const [, code, first, lastCode, last] of label.matchAll(
      /\b([A-Z]+)(\d+)(?:[–-]([A-Z]+)?(\d+))?\b/g,
    )) {
      if (!last) {
        links.push({ id: code + first, path })
        continue
      }
      const start = Number(first),
        end = Number(last)
      ensure(
        (!lastCode || lastCode === code) && Number.isSafeInteger(end) && end >= start && end - start < 10000,
        `${from} 原句範圍格式有誤`,
      )
      for (let i = start; i <= end; i++) links.push({ id: code + i, path })
    }
  }
  return links
}
