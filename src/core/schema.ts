import { z } from 'zod'
import { deliveryLabels, engagements } from '../shared/model.ts'

export class DataError extends Error {}
export function ensure(value: unknown, message: string): asserts value {
  if (!value) throw new DataError(message)
}
export function report(error: unknown) {
  return error instanceof DataError ? error.message : '無法完成操作。請核對工作區及本機儲存空間。'
}
export function normalized(input: string) {
  return input.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
}
export const distinct = (xs: readonly unknown[]) => new Set(xs).size === xs.length
export const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const codePattern = /^[A-Z]{2,12}$/
export const bulletPattern = /^[A-Z]{2,12}[1-9]\d{0,8}$/
const key = z.string().max(120).regex(slug)
const bullet = z.string().regex(bulletPattern)
export const decisionId = z.string().regex(/^[HML]\d{1,9}$/)
const keys = z.array(key).refine(distinct).meta({ uniqueItems: true })
const ids = z.array(bullet).refine(distinct).meta({ uniqueItems: true })
export const line = z
  .string()
  .min(1)
  .max(800)
  .regex(/^[^\p{Cc}\u2028\u2029]+$/u)
  .refine((s) => s === s.trim())
  .meta({ pattern: '^[^\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029]+$' })
const title = line.max(140).meta({ type: 'string' })
const notes = z.string().max(32000).default('')
const day = z.iso.date().refine((v) => !v.startsWith('0000'))
const month = z.string().regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/)
const when = z.union([month, day])
const period = { start_date: when.nullable().default(null), end_date: when.nullable().default(null) }
const skills = { skill_ids: keys.default([]), context_skill_ids: keys.default([]) }
const reviewed = {
  status: z.enum(['draft', 'needs-confirmation', 'user-confirmed']).default('needs-confirmation'),
  gaps: z.array(decisionId).refine(distinct).meta({ uniqueItems: true }).default([]),
  answer_ids: z.array(decisionId).refine(distinct).meta({ uniqueItems: true }).default([]),
  source: key.default('owner'),
  additional_sources: keys.default([]),
  confirmed_on: day.nullish(),
}
const base = { id: key, title, notes, ...reviewed }
const work = {
  ...base,
  private_terms: z.array(title).refine(distinct).meta({ uniqueItems: true }).default([]),
  exclusive_groups: z.array(z.array(bullet).min(2).refine(distinct).meta({ uniqueItems: true })).default([]),
}
const score = line.refine((v) => {
  const parts = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(v)
  return parts && Number.isFinite(+parts[2]) && +parts[2] > 0 && +parts[1] <= +parts[2]
})
export const timezone = z
  .string()
  .min(1)
  .max(80)
  .refine((v) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: v })
      return true
    } catch {
      return false
    }
  })
export const profileSchema = z.strictObject({
  name: title,
  timezone,
  languages: z.array(z.strictObject({ name: title, level: title })).default([]),
  default_position: key.nullish(),
  ...reviewed,
})

// The sole external record contract. Neither storage locations, native workspace
// identity, editions nor permissions can be supplied through this boundary.
export const collections = {
  sources: z.strictObject({ id: key, title }),
  decisions: z.strictObject({
    id: decisionId,
    description: line,
    state: z.enum(['open', 'resolved']),
    resolution: line.optional(),
  }),
  skills: z.strictObject({ id: key, name: title, group: title, note: notes }),
  employers: z.strictObject(work),
  roles: z.strictObject({
    id: key,
    employer_id: key,
    title,
    ...period,
    ongoing: z.boolean(),
    engagement: z.enum(Object.keys(engagements) as (keyof typeof engagements)[]).nullish(),
    skill_ids: keys.default([]),
  }),
  projects: z.strictObject({
    ...work,
    ...period,
    ...skills,
    code: z.string().regex(codePattern),
    employer_id: key,
    role_ids: z.array(key).min(1).refine(distinct).meta({ uniqueItems: true }),
    project_role: line.nullish(),
    cv_title: title,
    cv_titles_by_role: z.record(key, title).default({}),
    delivery_status: z
      .enum(Object.keys(deliveryLabels) as (keyof typeof deliveryLabels)[])
      .nullable()
      .default(null),
    launch_date: when.nullable().default(null),
    approximate_launch_month: month.nullish(),
    core_phase: z.strictObject({ ...period, scope: line }).nullish(),
    review_id: key.nullish(),
    attributes: z.record(key, z.union([line, z.array(line).min(1)])).optional(),
  }),
  claims: z.strictObject({ id: bullet, work_id: key, role_id: key, text: line, skill_ids: keys.default([]) }),
  education: z.strictObject({
    ...base,
    ...period,
    qualification: line,
    classification: line.nullish(),
    cgpa: score.nullish(),
    cv_award_ids: keys.default([]),
  }),
  academics: z.strictObject({ ...base, ...period, ...skills, education_id: key }),
  reviews: z.strictObject({
    ...base,
    reviewed_on: day,
    subject_ids: z.array(key).min(1).refine(distinct).meta({ uniqueItems: true }),
  }),
  evidence: z.strictObject({
    ...base,
    subject_id: key,
    claim_ids: ids.default([]),
    evidence_status: z
      .enum(['needs-confirmation', 'pending-review', 'corroborated', 'verified', 'disputed'])
      .default('needs-confirmation'),
    evidence_ref: key.nullish(),
    reviewed_on: day.nullish(),
    verified_on: day.nullish(),
    measurement: z
      .strictObject({
        claim_id: bullet,
        value: z.string().regex(/^(?:0|[1-9]\d{0,6})(?:\.\d{1,4})?%?$/),
        basis: line,
        verified_sentence: line.optional(),
      })
      .optional(),
    event_name: line.optional(),
    award_year: z
      .string()
      .regex(/^\d{4}$/)
      .optional(),
    recipient_type: z.enum(['team', 'individual']).optional(),
  }),
  positions: z.strictObject({
    ...base,
    skill_ids: keys.default([]),
    primary: z.array(bullet).min(1).refine(distinct).meta({ uniqueItems: true }),
    extra: ids.default([]),
    alternatives: ids.default([]),
    summary: line.optional(),
    summary_ids: ids.default([]),
  }),
  guides: z.strictObject({ ...base, claim_ids: ids.default([]), skill_ids: keys.default([]) }),
  cases: z.strictObject({
    id: key,
    title,
    project_id: key,
    claim_ids: z.array(bullet).min(1).refine(distinct).meta({ uniqueItems: true }),
    description: line,
    body: z.string().min(1).max(12000),
    featured: z.boolean().default(false),
  }),
}
export type Collection = keyof typeof collections
export const collectionNames = Object.keys(collections) as Collection[]
const arrays = Object.fromEntries(
  collectionNames.map((k) => [k, z.array(collections[k]).max(20000).default([])]),
) as {
  [K in Collection]: z.ZodDefault<z.ZodArray<(typeof collections)[K]>>
}
export const envelope = { format: 'career-atlas', version: 1 } as const
export const exchangeSchema = z.strictObject({
  format: z.literal(envelope.format),
  version: z.literal(envelope.version),
  profile: profileSchema.optional(),
  ...arrays,
})
export type ExchangeInput = z.input<typeof exchangeSchema>
export type Exchange = z.output<typeof exchangeSchema>
export type Dataset = Exchange & { profile: z.output<typeof profileSchema> }
export type Entity<K extends Collection> = Dataset[K][number]
export type Profile = Dataset['profile']
export type Role = Entity<'roles'> & { employer: Employer }
export type Employer = Entity<'employers'> & { type: 'employer'; roles: Entity<'roles'>[] }
export type Project = Entity<'projects'> & { type: 'project' }
export type Work = Employer | Project
export interface Claim {
  id: string
  text: string
  skills: string[]
  work: Work
  role: Role
}
export function projectTitle(project: Project, roleId: string) {
  return Object.hasOwn(project.cv_titles_by_role, roleId)
    ? project.cv_titles_by_role[roleId]
    : project.cv_title
}
export function roleIds(item: Work) {
  return item.type === 'employer' ? item.roles.map((r) => r.id) : item.role_ids
}
export function parseExchange(input: unknown): Exchange {
  const result = exchangeSchema.safeParse(input)
  if (!result.success) {
    const issue = result.error.issues[0]
    const at = issue.path
      .map((part) => (typeof part === 'string' && !/^[a-z_]+$/.test(part) ? '?' : String(part)))
      .join('.')
    if (!at || at === 'format' || at === 'version')
      throw new DataError('只接受 Career Atlas JSON v1。請核對 format、version 及頂層欄位。')
    throw new DataError('請核對 ' + at + ' 的格式、必要欄位、重複值或不支援欄位。')
  }
  ensure(
    result.data.profile || collectionNames.some((k) => result.data[k].length),
    '請提供個人檔或至少一項紀錄。',
  )
  return result.data
}
export function dataset(input: unknown): Dataset {
  const data = parseExchange(input)
  ensure(data.profile, '首次建立工作區需要 profile，請提供姓名及時區。')
  return { ...data, profile: data.profile }
}
export function exchangeSpec() {
  const input = z.toJSONSchema(exchangeSchema, { io: 'input', target: 'draft-2020-12', reused: 'ref' })
  return {
    ...input,
    title: 'Career Atlas JSON v1',
    description:
      'One complete profile or a batch of additions. Validate references and business rules with the Atlas validator before import.',
    anyOf: [
      { required: ['profile'], properties: { profile: { type: 'object' } } },
      ...collectionNames.map((key) => ({
        required: [key],
        properties: { [key]: { type: 'array', minItems: 1 } },
      })),
    ],
  }
}
