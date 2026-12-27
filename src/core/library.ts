import { readVault, type Vault } from './format.ts'
import type { Candidate } from './reader.ts'
import { History } from './history.ts'
import { readDecisions, readRecords, skillRow, table } from './reader.ts'
import { guardText } from './disclosure.ts'
import { validateDetails, validatePeriod, validateProject } from './validation.ts'
import {
  distinct,
  ensure,
  slug,
  roleIds,
  stem,
  type Claim,
  type Doc,
  type Kind,
  type Role,
  type Scope,
  type Skill,
  type Work,
} from './schema.ts'

function add<T>(map: Map<string, T>, key: string, item: T, label: string) {
  ensure(!map.has(key), `${label} 代號重複 ${key}`)
  map.set(key, item)
}
export function byRecent(
  a: { start_date: string | null; end_date: string | null; ongoing?: boolean | null },
  b: typeof a,
) {
  return (
    Number(!!b.ongoing) - Number(!!a.ongoing) ||
    (b.end_date ?? '').localeCompare(a.end_date ?? '') ||
    (b.start_date ?? '').localeCompare(a.start_date ?? '')
  )
}
export class Library {
  readonly root: string
  readonly scope: Scope
  readonly vault: Vault
  readonly history: History
  readonly register: ReturnType<typeof readDecisions>
  readonly records = new Map<string, Doc>()
  readonly skills = new Map<string, Skill>()
  readonly roles = new Map<string, Role>()
  readonly projects = new Map<string, Doc<'project'>>()
  readonly claims = new Map<string, Claim>()
  private readonly prefixes = new Map<string, string>()
  readonly positions = new Map<string, Doc<'positioning'>>()
  readonly reviews = new Map<string, string>()
  readonly languages: string[][] = []
  readonly safe: ReturnType<typeof guardText>
  constructor(root: string, scope: Scope = 'all', candidate?: Candidate) {
    this.vault = readVault(root)
    this.root = root
    this.scope = scope
    this.history = new History(root)
    this.register = readDecisions(root)
    for (const doc of readRecords(root, scope, candidate)) {
      add(this.records, doc.id, doc, doc.path)
      if (doc.type === 'positioning') add(this.positions, stem(doc.path), doc, doc.path)
    }
    ensure(
      !this.vault.default_position || this.positions.has(this.vault.default_position),
      'career-vault.yml 的 default_position 未能對應現有方向',
    )
    const employers = this.of('employer')
    const projects = this.of('project')
    this.safe = guardText(employers, projects)
    this.loadSkills()
    for (const company of employers) {
      this.safe(company.title, company.path, true)
      for (const job of company.roles) {
        ensure(!this.records.has(job.id), `${company.path} 職位和紀錄代號重複`)
        validatePeriod(job, company.path)
        ensure(!job.ongoing || !job.end_date, `${company.path} 在職期間不可有結束日`)
        this.safe(job.title, company.path)
        this.checkSkills(job.skill_ids, company.path)
        add(this.roles, job.id, { ...job, employer: company }, company.path)
      }
    }
    for (const p of projects) {
      validateProject(this, p)
      add(this.projects, p.code, p, p.path)
    }
    for (const source of [...employers, ...projects]) this.loadClaims(source)
    if (scope !== 'work') this.resolveMeasurements()
    if (['all', 'browse', 'application', 'dashboard'].includes(scope)) {
      const profile = this.one('profile')
      this.safe(profile.title, profile.path)
      const languages = table(profile, 'Languages')
      ensure(distinct(languages.map((row) => row[0])), `${profile.path} 語言表重複`)
      for (const row of languages) this.safe(row.join(' '), profile.path)
      this.languages.push(...languages)
    }
    ensure(this.of('contact').length <= 1 && this.of('navigation').length <= 1, '聯絡檔或網站導覽重複')
    for (const doc of this.records.values()) validateDetails(this, doc)
  }
  of<K extends Kind>(kind: K) {
    return [...this.records.values()].filter((d): d is Doc<K> => d.type === kind)
  }
  one<K extends Kind>(kind: K) {
    const items = this.of(kind)
    ensure(items.length === 1, `須有一份 ${kind} 紀錄`)
    return items[0]
  }
  record<K extends Kind>(id: string, kind: K): Doc<K> {
    const data = this.records.get(id)
    ensure(data?.type === kind, `${kind} 的紀錄 ID 無效 · ${id}`)
    return data as Doc<K>
  }
  get jobs() {
    return [...this.roles.values()].sort(byRecent)
  }
  forWork(work: Work) {
    return [...this.claims.values()].filter((c) => c.work === work)
  }
  forRole(role: Role) {
    return [role.employer, ...this.projects.values()].filter(
      (p) =>
        (p.type === 'project' && roleIds(p).includes(role.id)) ||
        this.forWork(p).some((c) => c.role === role),
    )
  }
  evidence(id: string) {
    return this.of('achievement').filter((d) => d.bullet_ids.includes(id))
  }
  blocked(id: string): string | undefined {
    const c = this.claims.get(id)
    if (!c) return '原句不存在'
    if (!c.role) return '職位歸屬未明'
    if ([c.work, c.role.employer].some((s) => s.status === 'draft' || s.gaps.length))
      return '所屬來源仍為草稿或有待辦'
    if (this.evidence(id).some((e) => e.evidence_status === 'disputed' || e.gaps.length))
      return '證據有爭議或有待辦'
  }
  checkSkills(ids: string[], path: string) {
    ensure(
      distinct(ids) && ids.every((id) => this.skills.has(id)),
      `${path} 技能鍵無效、重複或同時標記為實作及背景`,
    )
  }
  private loadSkills() {
    if (!this.of('skill-catalog').length) return
    const catalog = this.one('skill-catalog')
    ensure(catalog.path === '04-skills/catalog.md', '技能總表應放在 04-skills/catalog.md')
    let group = ''
    for (const line of catalog.body.split('\n')) {
      if (line.startsWith('## ')) group = line.slice(3)
      if (!line.startsWith('|')) continue
      if (/^\| (?:ID \||--- \|)/.test(line)) continue
      const row = skillRow.exec(line)
      ensure(row && group, `${catalog.path} 技能表缺少分類或格式錯誤`)
      const [, id, name, note] = row
      ensure(slug.test(id), `${catalog.path} 技能鍵須用小寫英數及連字號`)
      this.safe(group, catalog.path)
      this.safe(id.replaceAll('-', ' '), catalog.path)
      this.safe(name, catalog.path)
      add(this.skills, id, { id, name, group, note }, catalog.path)
    }
  }
  // A number used in a sentence has one source. Free-form percentages remain disallowed.
  private resolveMeasurements() {
    const marker = '{{measurement}}'
    const measured = new Set<string>()
    for (const d of this.of('achievement')) {
      if (!d.measurement) continue
      const { bullet_id: id, value } = d.measurement
      const claim = this.claims.get(id)
      ensure(
        claim && claim.work.id === d.subject_id && !measured.has(id) && claim.text.split(marker).length === 2,
        `${d.path} 量度值須對應原句中唯一的 ${marker}`,
      )
      ensure(
        claim.work.status === 'user-confirmed' &&
          claim.role?.employer.status === 'user-confirmed' &&
          !this.blocked(id),
        `${d.path} 量度值的工作來源尚未確認`,
      )
      ensure(
        !/\d\s*\{\{measurement\}\}|\{\{measurement\}\}\s*[\d%％]/.test(claim.text),
        `${d.path} 請勿在量度值旁另加數字或百分號`,
      )
      claim.text = claim.text.replace(marker, value)
      measured.add(id)
    }
    for (const claim of this.claims.values()) {
      ensure(
        !/[{}]/.test(claim.text),
        `${claim.work.path} · ${claim.id} 量度值未有唯一的核實來源，或含無效佔位符`,
      )
    }
  }
  private loadClaims(work: Work) {
    const roles = roleIds(work)
    const fallback = work.type === 'project' ? work.role_id : roles.length === 1 ? roles[0] : undefined
    const rows = table(work, 'CV bullets')
    for (const [label, text, tagList] of rows) {
      const match = /^\*\*(([A-Z]+)\d+)\*\*$/.exec(label)
      ensure(match, `${work.path} 原句代號格式錯誤`)
      const [, id, prefix] = match
      const owner = this.prefixes.get(prefix)
      ensure(!owner || owner === work.id, `${work.path} · ${prefix} 的前綴屬於另一份紀錄`)
      this.prefixes.set(prefix, work.id)
      ensure(
        work.type === 'project' ? prefix === work.code : !this.projects.has(prefix),
        `${work.path} · ${id} 的前綴與項目代號衝突`,
      )
      const role = this.roles.get(work.bullet_role_ids[id] ?? fallback ?? '')
      const skills = tagList === '—' ? [] : tagList.split(',').map((s) => s.trim())
      const allowed = [...(role?.skill_ids ?? []), ...(work.type === 'project' ? work.skill_ids : [])]
      ensure(
        distinct(skills) &&
          skills.every(
            (key) =>
              allowed.includes(key) && !(work.type === 'project' && work.context_skill_ids.includes(key)),
          ),
        `${work.path} · ${id} 技能缺少直接實作依據`,
      )
      this.safe(text, `${work.path} · ${id}`)
      add(this.claims, id, { id, text, skills, work, role }, work.path)
    }
    for (const [id, job] of Object.entries(work.bullet_role_ids)) {
      ensure(this.claims.get(id)?.work === work && roles.includes(job), `${work.path} · ${id} 職位歸屬錯誤`)
    }
    for (const id of work.exclusive_groups.flat()) {
      ensure(this.claims.get(id)?.work === work, `${work.path} · ${id} 不屬於這個互斥組合`)
    }
  }
}
