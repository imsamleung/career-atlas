import { createHash } from 'node:crypto'
import type { Snapshot } from '../shared/model.ts'
import { checks } from './checks.ts'
import { hasContact, requireApproval } from './disclosure.ts'
import { claimLinks, read } from './reader.ts'
import { reference, resumeData } from './selection.ts'
import type { Library } from './library.ts'
import { DataError, ensure } from './schema.ts'

// Notes remain private to the local browser. Drop destinations, HTML and unmeasured ratios.
// The browser renders this text as React children, never as markup.
function notes(input: string) {
  let hiddenAt = 0
  return input
    .replace(/^# .+$/m, '')
    .split(/(?=^#{2,6} )/m)
    .filter((section) => {
      const heading = /^(#{2,6})[ \t]+(.+)/.exec(section)
      if (heading) {
        const level = heading[1].length
        if (hiddenAt && level > hiddenAt) return false
        hiddenAt =
          /^(?:CV bullets\s*$|私人|內部|本人提供的頁面例子|private\b|internal\b|confidential\b)/i.test(
            heading[2],
          )
            ? level
            : 0
      }
      return !hiddenAt && !section.includes('| 私人估算 |')
    })
    .join('')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/<[^>]*>|\*\*|`/g, '')
    .replace(/https?:\/\/\S+/gi, '')
    .split('\n')
    .filter((row) => !hasContact(row) && !/(?:\d+\s*[%％]|^\|\s*:?-{3})/.test(row))
    .map((row) =>
      row.startsWith('|')
        ? row
            .slice(1, -1)
            .split('|')
            .map((cell) => cell.trim())
            .join(' · ')
        : row,
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
export function snapshot(db: Library, location: Snapshot['location'] = 'external'): Snapshot {
  ensure(db.scope === 'dashboard', '介面資料必須使用獨立的讀取範圍')
  const guides = [...db.of('capabilities'), ...db.of('practice')]
  const projectNotes = [
    ...db.projects.values(),
    ...db.of('employer'),
    ...db.of('academic-project'),
    ...db.of('git-review'),
    ...db.positions.values(),
    ...guides,
  ]
  const selection = resumeData(db)
  const records = [...db.records.values()].filter(
    (r) => !['website-project', 'positioning', 'navigation'].includes(r.type),
  )
  const data = {
    location,
    vaultTag: db.vault.id.slice(0, 8),
    defaultPosition: db.vault.default_position ?? null,
    versioned: db.history.versioned,
    hasSiteGuide: db.of('navigation').length > 0,
    ...selection,
    ...checks(db, selection),
    guides: guides.map((d) => ({
      ...reference(d),
      claims: [
        ...new Set(
          claimLinks(d.path, d.body)
            .filter((c) => db.claims.get(c.id)?.work.path === c.path)
            .map((c) => c.id),
        ),
      ],
    })),
    academics: db.of('academic-project').map((d) => ({
      id: d.id,
      title: d.title,
      path: d.path,
      skills: d.skill_ids,
      background: d.context_skill_ids,
    })),
    notes: Object.fromEntries(projectNotes.map((p) => [p.id, notes(p.body)])),
    skillNotes: Object.fromEntries([...db.skills.values()].map((s) => [s.id, notes(s.note)])),
    reviews: db.of('git-review').map(reference),
    pending: records.filter((r) => r.status !== 'user-confirmed' || r.gaps.length).map(reference),
    decisions: db.register.open.map((code) => {
      return { code, description: notes(db.register.descriptions.get(code) ?? '待確認') }
    }),
    sites: db.of('website-project').map((d) => {
      const project = db.record(d.source_project_id, 'project')
      let current = false
      let issue: string | undefined
      if (d.source_revision && db.history.versioned) {
        try {
          current = db.history.project(d.source_revision, project) === read(db.root, project.path)
        } catch (error) {
          if (!(error instanceof DataError)) throw error
        }
      }
      if (d.visibility === 'public') {
        try {
          requireApproval(db, d)
        } catch (error) {
          if (!(error instanceof DataError)) throw error
          issue = error.message
        }
      }
      return {
        slug: d.slug,
        title: d.title,
        visibility: d.visibility,
        project: d.source_project_id,
        claims: d.bullet_ids,
        gaps: d.gaps,
        path: d.path,
        reviewed: d.reviewed_on,
        current,
        ready: d.visibility === 'public' && current && !issue,
        issue,
      }
    }),
    evidence: db.of('achievement').map((d) => ({
      ...reference(d),
      subject: d.subject_id,
      claims: d.bullet_ids,
      level: d.evidence_status,
      reviewed: d.reviewed_on,
      verified: d.verified_on,
      review: db.reviews.get(d.id),
      details: notes(d.body),
    })),
  }
  const suspended = data.sites.filter((s) => s.visibility === 'public' && !s.ready)
  if (suspended.length) {
    data.health[0] = {
      ...data.health[0],
      ok: false,
      info: `${suspended.length} 份已標為公開的網站案例須重新核對，詳見網站案例頁。`,
    }
  }
  const stamp = createHash('sha256').update(db.vault.id).update(JSON.stringify(data)).digest('hex')
  return { ...data, stamp }
}
