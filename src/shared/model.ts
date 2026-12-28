// Explicit read models. Only projected fields are available to the workspace interface.
export type Review = 'draft' | 'needs-confirmation' | 'user-confirmed'
export const deliveryLabels = {
  'in-development': '開發中',
  'fully-launched': '已上線',
  'in-progress': '進行中',
  completed: '已完成',
  paused: '暫停',
  cancelled: '已取消',
} as const
export type Delivery = keyof typeof deliveryLabels | null
export const engagements = {
  freelance: ['Freelance', '自由工作'],
  internship: ['Internship', '實習'],
  contract: ['Contract', '合約'],
  'part-time': ['Part-time', '兼職'],
  'self-employed': ['Self-employed', '自僱'],
  volunteer: ['Volunteer', '義務工作'],
} as const
export function engagementSuffix(type?: keyof typeof engagements | null) {
  return type ? ' (' + engagements[type][0] + ')' : ''
}
export type Format = 'resume' | 'cv'
export type EvidenceLevel = 'needs-confirmation' | 'pending-review' | 'corroborated' | 'verified' | 'disputed'
export interface Reference {
  id: string
  title: string
  status: Review
  gaps: string[]
}
export interface Job {
  id: string
  title: string
  company: string
  employerId: string
  start: string | null
  end: string | null
  ongoing: boolean
  skills: string[]
  originalTitle?: string
  source: Reference
}
export interface Project extends Reference {
  code: string
  anonymous: string
  roleIds: string[]
  employerId: string
  delivery: Delivery
  start: string | null
  end: string | null
  launch: string | null
  approximate: boolean
  skills: string[]
  background: string[]
  review?: string
  role: string | null
}
export interface Claim {
  id: string
  text: string
  skills: string[]
  sourceId: string
  roleId: string | null
  title: string | null
  blocked?: string
  exclusive: string[]
  status: Review
  measured?: boolean
  reviewNotes?: string[]
}
export interface Position {
  temporary?: boolean
  key: string
  title: string
  primary: string[]
  extra: string[]
  alternatives: string[]
  skills: string[]
  summary?: string
  summaryPending?: boolean
  supports: string[]
  gaps: string[]
}
export interface Education {
  school: string
  qualification: string
  period: string | null
  results: string[]
  awards: string[]
}
// Editing metadata is kept separate from the public education rows in Packet.
export interface School extends Reference {
  row: Education
  start: string | null
  end: string | null
  classification: string | null
  cgpa: string | null
  warnings: string[]
  blockers: string[]
}
export interface CvScope {
  includeJobs: string[]
  omitSchools: string[]
}
export interface ResumeData {
  name: string
  languages: string[]
  jobs: Job[]
  projects: Project[]
  claims: Claim[]
  positions: Position[]
  skills: { id: string; name: string; group: string }[]
  schools: School[]
  warnings: string[]
  blockers: string[]
}
export interface Evidence extends Reference {
  subject: string
  claims: string[]
  level: EvidenceLevel
  reviewed?: string | null
  verified?: string | null
  review?: string
  evidenceRef?: string | null
  measured: boolean
  details: string
}
export interface Website {
  slug: string
  title: string
  visibility: 'private' | 'public'
  project: string
  claims: string[]
  gaps: string[]
  reviewed: string | null
  eligible: boolean
  ready: boolean
  issue?: string
}
export interface Check {
  name: string
  // No sample was available for this check when ok is null.
  ok: boolean | null
  info: string
}
export interface Edition {
  engine: string
  id: string
  key: string
  title: string
  format: Format
  created: string
  count: number
}
export interface SavedEdition extends Edition {
  ids: string[]
  packet: Packet
  source: string
}
export interface Snapshot extends ResumeData {
  location: 'demo' | 'local'
  employers: Reference[]
  profileStatus: Review
  profileGaps: string[]
  workspaceId: string
  timezone: string
  profileLanguages: { name: string; level: string }[]
  revision: number
  defaultPosition: string | null
  versions: Edition[]
  guides: (Reference & { claims: string[] })[]
  academics: { id: string; title: string; skills: string[]; background: string[] }[]
  notes: Record<string, string>
  skillNotes: Record<string, string>
  evidence: Evidence[]
  sites: Website[]
  pending: Reference[]
  sources: { id: string; title: string }[]
  reviews: (Reference & { subjects: string[] })[]
  decisions: { code: string; description: string }[]
  health: Check[]
  recordCount: number
  stamp: string
}
export interface Packet {
  name: string
  summary: string | null
  skills: string[]
  experience: {
    employer: string
    title: string
    period: string
    projects: { title: string | null; bullets: string[] }[]
  }[]
  education: Education[]
  languages: string[]
}
export const reviewLabels: Record<Review, string> = {
  draft: '草稿',
  'needs-confirmation': '待本人覆核',
  'user-confirmed': '本人確認',
}
export const evidenceLabels: Record<EvidenceLevel, string> = {
  'needs-confirmation': '未有佐證',
  'pending-review': '待審閱',
  corroborated: '部分佐證',
  verified: '已核實',
  disputed: '有爭議',
}
export function deliveryLabel(value: Delivery) {
  return value ? deliveryLabels[value] : '未記錄'
}
export function shortDate(value: string | null) {
  if (!value) return '未提供'
  const [year, month] = value.split('-')
  return (
    ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(month) - 1] +
    ' ' +
    year
  )
}
export function period(job: Pick<Job, 'start' | 'end' | 'ongoing'>) {
  return shortDate(job.start) + ' – ' + (job.ongoing ? 'Present' : shortDate(job.end))
}
export function months(job: Job) {
  return (
    (job.start?.slice(0, 7).replace('-', '.') ?? '未提供') +
    ' – ' +
    (job.ongoing ? '至今' : (job.end?.slice(0, 7).replace('-', '.') ?? '未提供'))
  )
}
export function defaults(p: Position, kind: Format) {
  return [...p.primary, ...(kind === 'cv' ? p.extra : [])]
}
export function jobReady(job: Job) {
  return !!(job.start && (job.end || job.ongoing) && job.source.status !== 'draft' && !job.source.gaps.length)
}
// The first CV is a projection of existing work, never written to Atlas JSON v1.
export function cvPositions(data: ResumeData): Position[] {
  if (data.positions.length) return data.positions
  const jobs = new Set(data.jobs.filter(jobReady).map((j) => j.id))
  const candidates = data.claims.filter((c) => c.roleId && !c.blocked)
  const first = candidates.find((c) => jobs.has(c.roleId!)) ?? candidates[0]
  if (!first) return []
  return [
    {
      temporary: true,
      key: 'my-cv',
      title: '我的 CV',
      primary: [first.id],
      extra: [],
      alternatives: [],
      skills: data.skills.map((s) => s.id),
      supports: [],
      gaps: [],
    },
  ]
}
export function directions(data: ResumeData, id: string) {
  return data.positions.filter((p) => [...p.primary, ...p.extra, ...p.alternatives].includes(id))
}
