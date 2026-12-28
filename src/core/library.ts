import { maxExchangeBytes } from '../shared/transfer.ts'
import { guardText } from './disclosure.ts'
import { validateDetails, validatePeriod, validateProject } from './validation.ts'
import {
  DataError,
  collectionNames,
  dataset,
  distinct,
  ensure,
  normalized,
  roleIds,
  type Claim,
  type Dataset,
  type Entity,
  type Employer,
  type Project,
  type Role,
  type Work,
} from './schema.ts'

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

// A validated graph with no knowledge of storage, HTTP or installation paths.
// The original document remains intact even when a measurement is withheld.
export class Library {
  readonly data: Dataset
  readonly skills = new Map<string, Entity<'skills'>>()
  readonly roles = new Map<string, Role>()
  readonly employers = new Map<string, Employer>()
  readonly projects = new Map<string, Project>()
  readonly projectsById = new Map<string, Project>()
  readonly work = new Map<string, Work>()
  readonly claims = new Map<string, Claim>()
  readonly measurementIssues = new Map<string, string>()
  readonly positions = new Map<string, Entity<'positions'>>()
  readonly decisions = new Map<string, Entity<'decisions'>>()
  readonly sources = new Set(['owner'])
  private readonly proof = new Map<string, Entity<'evidence'>[]>()
  readonly safe: ReturnType<typeof guardText>

  constructor(input: unknown) {
    const d = (this.data = dataset(input))
    ensure(
      Buffer.byteLength(JSON.stringify(d)) + 1 <= maxExchangeBytes,
      '正規化後的完整工作區超過 8 MiB，無法完整匯出，未有寫入。',
    )
    const references = new Set<string>()
    for (const key of collectionNames) {
      const keys = new Set<string>()
      for (const item of d[key]) {
        ensure(!keys.has(item.id), key + ' 代號重複 · ' + item.id)
        keys.add(item.id)
        if (!['sources', 'decisions', 'skills', 'cases', 'claims'].includes(key)) {
          ensure(!references.has(item.id), '不同紀錄共用了同一代號 · ' + item.id)
          references.add(item.id)
        }
      }
    }
    for (const item of d.sources) {
      ensure(
        !this.sources.has(item.id) && !d.reviews.some((r) => r.id === item.id),
        '來源代號重複或與核對紀錄相同',
      )
      this.sources.add(item.id)
    }
    for (const decision of d.decisions) this.decisions.set(decision.id, decision)
    for (const work of d.employers) {
      const item: Employer = { ...work, type: 'employer', roles: [] }
      this.employers.set(item.id, item)
      this.work.set(item.id, item)
    }
    for (const project of d.projects) {
      ensure(!this.projects.has(project.code), '項目代號重複 · ' + project.code)
      const item: Project = { ...project, type: 'project' }
      this.projects.set(item.code, item)
      this.projectsById.set(item.id, item)
      this.work.set(item.id, item)
    }
    this.safe = guardText([...this.employers.values()], [...this.projects.values()])
    const names = new Set<string>()
    for (const skill of d.skills) {
      const name = normalized(skill.name)
      ensure(!names.has(name), '技能名稱重複 · ' + skill.id)
      names.add(name)
      for (const v of [skill.id.replaceAll('-', ' '), skill.name, skill.group]) this.safe(v, skill.id)
      this.skills.set(skill.id, skill)
    }
    const roles = new Set<string>()
    for (const item of d.roles) {
      const employer = this.employers.get(item.employer_id)
      ensure(employer, item.id + ' 僱主不存在')
      validatePeriod(item, item.id)
      ensure(!item.ongoing || !item.end_date, item.id + ' 在職期間不可有結束日')
      this.safe(item.title, item.id)
      this.checkSkills(item.skill_ids, item.id)
      const identity = JSON.stringify([
        employer.id,
        normalized(item.title),
        item.start_date?.slice(0, 7),
        item.end_date?.slice(0, 7),
        item.ongoing,
        item.engagement,
      ])
      ensure(!roles.has(identity), '同一僱主已有相同職稱、任期及聘用形式，請沿用原有職位。')
      roles.add(identity)
      employer.roles.push(item)
      this.roles.set(item.id, { ...item, employer })
    }
    for (const item of this.employers.values()) this.safe(item.title, item.id, 'employer')
    for (const p of this.projects.values()) validateProject(this, p)
    this.loadClaims()
    for (const e of d.evidence) {
      for (const id of e.claim_ids) {
        const list = this.proof.get(id) ?? []
        list.push(e)
        this.proof.set(id, list)
      }
    }
    for (const p of d.positions) this.positions.set(p.id, p)
    validateDetails(this)
    this.resolveMeasurements()
  }
  get jobs() {
    return [...this.roles.values()].sort(byRecent)
  }
  forWork(work: Work) {
    return [...this.claims.values()].filter((c) => c.work === work)
  }
  projectSkills(p: Project) {
    return [...new Set([...p.skill_ids, ...this.forWork(p).flatMap((c) => c.skills)])]
  }
  forRole(role: Role) {
    return [role.employer, ...this.projects.values()].filter((p) =>
      p.type === 'project' ? p.role_ids.includes(role.id) : this.forWork(p).some((c) => c.role === role),
    )
  }
  evidence(id: string) {
    return this.proof.get(id) ?? []
  }
  evidenceLevel(d: Entity<'evidence'>) {
    if (d.evidence_status === 'verified' || d.evidence_status === 'corroborated') {
      if (d.status !== 'user-confirmed' || d.gaps.length) return 'pending-review'
      if (d.measurement && this.measurementIssues.has(d.measurement.claim_id)) return 'pending-review'
    }
    return d.evidence_status
  }
  blocked(id: string): string | undefined {
    const c = this.claims.get(id)
    if (!c) return '原句不存在'
    if (this.measurementIssues.has(id)) return this.measurementIssues.get(id)
    if ([c.work, c.role.employer].some((s) => s.status === 'draft' || s.gaps.length))
      return '所屬來源仍為草稿或有待辦'
    if (this.evidence(id).some((e) => e.evidence_status === 'disputed' || e.gaps.length))
      return '證據有爭議或有待辦'
  }
  checkSkills(ids: string[], label: string) {
    ensure(
      distinct(ids) && ids.every((id) => this.skills.has(id)),
      label + ' 技能代號無效、重複或同時標記為實作及背景',
    )
  }
  private loadClaims() {
    const prefixes = new Map<string, string>()
    const used = new Set<string>()
    for (const c of this.data.claims) {
      const work = this.work.get(c.work_id)
      const role = this.roles.get(c.role_id)
      ensure(work && role && roleIds(work).includes(role.id), c.id + ' 職位歸屬錯誤')
      const prefix = c.id.match(/^[A-Z]+/)![0]
      const owner = prefixes.get(prefix)
      ensure(!owner || owner === work.id, c.id + ' 原句前綴已屬另一份紀錄')
      ensure(
        work.type === 'project' ? prefix === work.code : !this.projects.has(prefix),
        c.id + ' 前綴與項目代號衝突',
      )
      prefixes.set(prefix, work.id)
      const allowed = new Set([...role.skill_ids, ...(work.type === 'project' ? work.skill_ids : [])])
      ensure(
        c.skill_ids.every(
          (key) => allowed.has(key) && !(work.type === 'project' && work.context_skill_ids.includes(key)),
        ),
        c.id + ' 技能缺少直接實作依據',
      )
      const name = JSON.stringify([work.id, normalized(c.text)])
      ensure(!used.has(name), c.id + ' 所屬紀錄已有相同原句，請沿用原有代號。')
      used.add(name)
      this.safe(c.text, c.id)
      this.claims.set(c.id, { id: c.id, text: c.text, skills: c.skill_ids, work, role })
    }
    for (const work of this.work.values())
      for (const id of work.exclusive_groups.flat()) {
        ensure(this.claims.get(id)?.work === work, id + ' 不屬於這個互斥組合')
      }
  }
  // A number used in a sentence has one source. Free-form percentages remain disallowed.
  private resolveMeasurements() {
    const marker = '{{measurement}}'
    const measured = new Map<string, Entity<'evidence'>>()
    for (const d of this.data.evidence) {
      if (!d.measurement) continue
      const id = d.measurement.claim_id
      const claim = this.claims.get(id)
      ensure(
        claim && claim.work.id === d.subject_id && !measured.has(id),
        `${d.id} 量度值須有唯一且同屬一項工作的原句`,
      )
      measured.set(id, d)
    }
    for (const claim of this.claims.values()) {
      const { id, text } = claim
      const evidence = measured.get(id)
      const measure = evidence?.measurement
      if (!measure && !/[{}]/.test(text)) continue
      const blocked = this.blocked(id)
      if (!measure || !text.includes(marker) || /[{}]/.test(text.replace(marker, '')))
        this.measurementIssues.set(id, `量度值須有一份已核實的證據及一個 ${marker}`)
      else if (/\d\s*\{\{measurement\}\}|\{\{measurement\}\}\s*[\d%％]/.test(text))
        this.measurementIssues.set(id, '請勿在量度值旁另加數字或百分號')
      else if (
        blocked ||
        claim.work.status !== 'user-confirmed' ||
        claim.role?.employer.status !== 'user-confirmed'
      )
        this.measurementIssues.set(id, blocked ?? '量度值的工作來源尚未確認')
      else if (evidence?.status !== 'user-confirmed' || evidence.evidence_status !== 'verified')
        this.measurementIssues.set(id, '量度值的證據尚未確認或已撤回核實')
      else if (text.replace(marker, measure.value) !== measure.verified_sentence)
        this.measurementIssues.set(id, '請重新核實量度值及整句，更新證據的 measurement.verified_sentence')
      else {
        try {
          this.safe(text, claim.work.id, { measurement: measure.value })
          claim.text = measure.verified_sentence
        } catch (error) {
          if (!(error instanceof DataError)) throw error
          this.measurementIssues.set(id, '代入量度值後可能含私人名稱或聯絡資料，請重新核對整句')
        }
      }
      if (this.measurementIssues.has(id)) claim.text = text.replaceAll(marker, '[量度值待核]')
    }
  }
}
