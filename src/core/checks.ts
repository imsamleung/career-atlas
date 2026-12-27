import { readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { compose } from '../shared/compose.ts'
import type { Check } from '../shared/model.ts'
import { contactPath, folders, vaultFolders } from './layout.ts'
import {
  claimLinks,
  localTarget,
  markdownPaths,
  parseRecord,
  read,
  skillRow,
  table,
  template,
} from './reader.ts'
import type { Library } from './library.ts'
import { createIndex } from './index.ts'
import { preloadApprovals, requireApproval } from './disclosure.ts'
import { resumeData } from './selection.ts'
import { DataError, ensure } from './schema.ts'

function anchors(body: string) {
  const names = [...body.matchAll(/<a id="([^"]+)">/g)].map((m) => m[1])
  const headings = [...body.matchAll(/^#+ (.+)$/gm)].map((m) =>
    m[1]
      .toLowerCase()
      .replace(/[^\p{L}\p{N} _-]/gu, '')
      .replaceAll(' ', '-'),
  )
  return new Set([...names, ...headings])
}
export function links(root: string, full: boolean, db?: Library) {
  const files = readdirSync(root).filter((p) => p.endsWith('.md'))
  for (const folder of vaultFolders) {
    if (db?.siteIssue && folder === '09-website') continue
    files.push(...markdownPaths(root, folder))
  }
  const pages = new Map<string, { body: string; anchors: Set<string> }>()
  for (const path of files) {
    const skip = !full && (path === contactPath || (path.startsWith('08-cv/') && path !== '08-cv/README.md'))
    const body = skip ? '' : read(root, path).replace(/^```[^\n]*\n[\s\S]*?^```[ \t]*$/gm, '')
    pages.set(path, { body, anchors: anchors(body) })
  }
  const invalid: string[] = []
  for (const [file, { body }] of pages) {
    // Version manifests refer to a previous Git tree. History.edition validates those IDs.
    if (db && (!file.startsWith('08-cv/') || file === '08-cv/README.md')) {
      for (const { id, path } of claimLinks(file, body)) {
        if (db.claims.get(id)?.work.path !== path) invalid.push(file + ' · ' + id)
      }
    }
    for (const [, target] of body.matchAll(/\]\(([^)]+)\)/g)) {
      if (/^https?:\/\//i.test(target)) continue
      const { path, anchor } = localTarget(file, target)
      if (db?.siteIssue && path.startsWith('09-website/')) continue
      if (!anchor && target.endsWith('/') && files.some((f) => f.startsWith(path))) continue
      if (!pages.has(path) || (anchor && !pages.get(path)?.anchors.has(anchor))) invalid.push(file)
    }
  }
  return { count: files.length, errors: [...new Set(invalid)] }
}

export function checks(db: Library, data = resumeData(db)) {
  const problems: string[] = []
  for (const p of data.positions) {
    for (const kind of ['cv', 'resume'] as const) {
      try {
        compose(data, kind, p.key)
      } catch {
        problems.push(p.key + ' / ' + kind)
      }
    }
  }
  const result = links(db.root, db.scope === 'all', db)
  const hasIndex = existsSync(join(db.root, 'INDEX.md'))
  const current =
    !hasIndex || (!db.siteIssue && read(db.root, 'INDEX.md').replace(/\r\n/g, '\n') === createIndex(db))
  const health: Check[] = [
    {
      name: '格式與交叉引用',
      ok: true,
      info: `${db.jobs.length} 段任職、${db.projects.size} 個項目及 ${db.skills.size} 項技能`,
    },
    {
      name: '履歷選材',
      ok: !problems.length,
      info: problems.length
        ? problems.join('、') + ' 有待辦或來源未就緒'
        : data.positions.length
          ? `${data.positions.length} 個方向，長短版均可生成`
          : '尚未建立方向，未進行履歷生成檢查',
    },
    {
      name: '本機連結與錨點',
      ok: !result.errors.length,
      info: result.errors.length
        ? '請核對 ' + result.errors.join('、')
        : db.scope === 'all'
          ? `已核對 ${result.count} 份 Markdown`
          : '已核對可查閱文件的本機連結',
    },
    {
      name: '經歷索引',
      ok: current,
      info: !hasIndex
        ? '可執行 npm run index 建立選用索引'
        : current
          ? 'INDEX.md 與原始紀錄一致'
          : db.siteIssue
            ? '修復網站案例後再核對索引'
            : '請執行 npm run index 更新索引',
    },
  ]
  if (db.siteIssue) health.push({ name: '網站案例暫停讀取', ok: false, info: db.siteIssue })
  for (const [id, info] of db.measurementIssues) {
    const source = db.evidence(id).find((e) => e.measurement?.bullet_id === id) ?? db.claims.get(id)!.work
    health.push({ name: '量度值 · ' + id, ok: false, info: source.path + ' · ' + info })
  }
  return { health, files: result.count }
}

// The production templates live with the data. Fictional application tests alone cannot detect drift here.
function checkTemplates(root: string) {
  if (!existsSync(join(root, '10-templates/README.md')) && !existsSync(join(root, '10-templates/outputs.md')))
    return 0
  const kinds = [
    'employer',
    'project',
    'achievement',
    'positioning',
    'website-project',
    'cv-version',
  ] as const
  for (const kind of kinds) {
    const folder = Object.entries(folders).find(([, types]) => types.includes(kind))![0]
    let text = template(root, kind)
    if (kind === 'cv-version') {
      text = text
        .replace('YYYY-MM-DD', '2000-01-01')
        .replace(/^source_revision: null$/m, 'source_revision: abcdef0')
        .replace(/^selected_on: null$/m, 'selected_on: 2000-01-01')
    }
    try {
      const doc = parseRecord(text, folder + '/' + kind + '.md')
      ensure(
        doc.type === kind && doc.visibility === 'private' && doc.status === 'draft',
        '範本必須為私人草稿',
      )
      if (doc.type === 'project' || doc.type === 'employer') table(doc, 'CV bullets')
    } catch (error) {
      if (!(error instanceof DataError)) throw error
      throw new DataError(`10-templates/ · ${kind} 範本有誤 · ${error.message}`)
    }
  }
  ensure(skillRow.test(template(root, 'skill').trim()), '10-templates/ · skill 範本不符合技能表格式')
  return kinds.length + 1
}

export function requireValid(db: Library) {
  ensure(db.scope === 'all', '完整檢查須讀取全庫')
  const head = preloadApprovals(db)
  for (const page of db.of('website-project')) {
    if (page.visibility === 'public') requireApproval(db, page, head)
  }
  const { health, files } = checks(db)
  const failed = health.filter((c) => !c.ok)
  if (failed.length) throw new DataError(failed.map((c) => c.name + ' · ' + c.info).join('\n'))
  const templates = checkTemplates(db.root)
  return `通過 · ${db.records.size} 筆紀錄 · ${db.jobs.length} 段任職 · ${db.projects.size} 個項目 · ${db.claims.size} 句素材 · ${db.skills.size} 項技能 · ${db.positions.size} 個方向 · ${files} 份 Markdown · ${templates} 個範本`
}
