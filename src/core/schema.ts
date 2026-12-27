import { z } from 'zod'

export const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const codePattern = /^[A-Z]{2,}$/
export const bulletPattern = /^[A-Z]+\d+$/
export const line = z
  .string()
  .min(1)
  .regex(/^[^\r\n|]+$/)
  .refine((v) => v.trim().length > 0)
const key = z.string().regex(slug)
const bullet = z.string().regex(bulletPattern)
const decision = z.string().regex(/^[HML]\d+$/)
export const distinct = (xs: readonly unknown[]) => new Set(xs).size === xs.length
const keys = z.array(key).refine(distinct)
const ids = z.array(bullet).refine(distinct)
const revision = z.string().regex(/^[0-9a-f]{7,40}$/)
const day = z.iso.date().refine((v) => !v.startsWith('0000'))
const month = z.string().regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/)
const when = z.union([month, day])
const period = { start_date: when.nullable(), end_date: when.nullable() }
const skills = { skill_ids: keys, context_skill_ids: keys.default([]) }
const common = {
  id: key,
  title: line,
  status: z.enum(['draft', 'needs-confirmation', 'user-confirmed']),
  visibility: z.literal('private'),
  gaps: z.array(decision).refine(distinct).default([]),
  answer_ids: z.array(decision).refine(distinct).default([]),
  source: key.nullish(),
  source_lines: z
    .string()
    .regex(/^\d+(?:-\d+)?(?:, ?\d+(?:-\d+)?)*$/)
    .refine((value) =>
      value.split(',').every((s) => {
        const [a, b = a] = s.split('-').map(Number)
        return a > 0 && b >= a
      }),
    )
    .nullish(),
  additional_sources: keys.default([]),
  confirmed_on: day.nullish(),
}
const work = {
  private_terms: z.array(line).refine(distinct).default([]),
  bullet_role_ids: z.record(bullet, key).default({}),
  exclusive_groups: z.array(z.array(bullet).min(2).refine(distinct)).default([]),
}
const role = z.strictObject({
  id: key,
  title: line,
  ...period,
  ongoing: z.boolean().nullable(),
  engagement: z
    .enum(['freelance', 'internship', 'contract', 'part-time', 'self-employed', 'volunteer'])
    .nullish(),
  skill_ids: keys,
})
const score = line.refine((v) => {
  const parts = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(v)
  return parts && +parts[2] > 0 && +parts[1] <= +parts[2]
})
const contactField = z.enum(['email', 'phone', 'linkedin', 'github'])
const git_review = z
  .string()
  .regex(/^[a-z0-9-]+#[a-z0-9-]+$/)
  .optional()
const reviewed_on = day.nullable()
const route = z.strictObject({ path: z.string().regex(/^\/(?:[a-z0-9-]+\/)*$/), label: line })
export const recordSchema = z.discriminatedUnion('type', [
  z.strictObject({ ...common, type: z.literal('profile'), full_name: line.optional() }),
  z.strictObject({
    ...common,
    type: z.literal('contact'),
    profile_id: key,
    preferred_fields: z.array(contactField).refine(distinct),
    email: line.nullish(),
    phone: line.nullish(),
    linkedin: line.nullish(),
    github: line.nullish(),
  }),
  z.strictObject({ ...common, ...work, type: z.literal('employer'), roles: z.array(role).min(1) }),
  z.strictObject({
    ...common,
    ...work,
    ...period,
    ...skills,
    type: z.literal('project'),
    code: z.string().regex(codePattern),
    employer_id: key,
    role_id: key,
    additional_role_ids: keys.default([]),
    project_role: line.nullish(),
    cv_title: line,
    cv_titles_by_role: z.record(key, line).default({}),
    delivery_status: z
      .enum(['in-development', 'fully-launched', 'in-progress', 'completed', 'paused', 'cancelled'])
      .nullable()
      .default(null),
    launch_date: when.nullable().default(null),
    approximate_launch_month: month.nullish(),
    core_phase: z.strictObject({ ...period, scope: line }).nullish(),
    git_review,
    attributes: z.record(key, z.union([line, z.array(line).min(1)])).optional(),
    // Accepted for existing archives only. New domain details live in attributes.
    java_targets: z.array(line).optional(),
    java_version: line.nullish(),
  }),
  z.strictObject({ ...common, type: z.literal('skill-catalog') }),
  z.strictObject({ ...common, type: z.literal('practice'), skill_ids: keys }),
  z.strictObject({ ...common, type: z.literal('capabilities') }),
  z.strictObject({
    ...common,
    type: z.literal('education'),
    ...period,
    qualification: line,
    abbreviation: line.optional(),
    programme_code: line.nullish(),
    classification: line.nullish(),
    cgpa: score.nullish(),
    cv_award_ids: keys.default([]),
  }),
  z.strictObject({ ...common, ...period, ...skills, type: z.literal('academic-project'), education_id: key }),
  z.strictObject({ ...common, type: z.literal('credential-note') }),
  z.strictObject({
    ...common,
    type: z.literal('achievement'),
    subject_id: key,
    bullet_ids: ids,
    evidence_status: z.enum(['needs-confirmation', 'pending-review', 'corroborated', 'verified', 'disputed']),
    evidence_ref: key.nullish(),
    measurement: z
      .strictObject({
        bullet_id: bullet,
        value: z.string().regex(/^(?:0|[1-9]\d{0,6})(?:\.\d{1,4})?%?$/),
        basis: line,
        verified_sentence: line.optional(),
      })
      .optional(),
    reviewed_on: reviewed_on.optional(),
    verified_on: day.nullish(),
    event_name: line.optional(),
    award_year: z
      .string()
      .regex(/^\d{4}$/)
      .optional(),
    recipient_type: z.enum(['team', 'individual']).optional(),
    git_review,
  }),
  z.strictObject({ ...common, type: z.literal('git-review'), reviewed_on: day }),
  z.strictObject({
    ...common,
    type: z.literal('positioning'),
    skill_ids: keys,
    bullet_ids: ids,
    cv_extra_ids: ids.default([]),
    alternative_bullet_ids: ids.default([]),
    summary: line.optional(),
    summary_ids: ids.default([]),
  }),
  z.strictObject({
    ...common,
    type: z.literal('cv-version'),
    format: z.enum(['cv', 'resume']),
    position_id: key,
    source_revision: revision,
    selected_on: day,
    bullet_ids: ids,
  }),
  z.strictObject({ ...common, type: z.literal('navigation'), routes: z.array(route) }),
  z.strictObject({
    ...common,
    type: z.literal('website-project'),
    visibility: z.enum(['private', 'public-review', 'public']),
    source_project_id: key,
    source_revision: revision.nullable(),
    bullet_ids: ids,
    slug: key,
    description: line,
    featured: z.boolean(),
    reviewed_on,
    reviewed_revision: revision.nullable(),
  }),
])
export type Header = z.infer<typeof recordSchema>
export type Kind = Header['type']
export type Doc<K extends Kind = Kind> = Extract<Header, { type: K }> & { path: string; body: string }
export type Role = z.infer<typeof role> & { employer: Doc<'employer'> }
export type Work = Doc<'project' | 'employer'>
export interface Skill {
  id: string
  name: string
  group: string
  note: string
}
export interface Claim {
  id: string
  text: string
  skills: string[]
  work: Work
  role?: Role
}
export type Scope = 'all' | 'work' | 'browse' | 'application' | 'site' | 'dashboard' | 'report'

export class DataError extends Error {}
export function ensure(value: unknown, message: string): asserts value {
  if (!value) throw new DataError(message)
}
export function report(error: unknown) {
  return error instanceof DataError ? error.message : '無法完成操作。請檢查本機檔案及 Git 狀態。'
}
export function normalized(input: string) {
  return input.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
}
export function stem(path: string) {
  return path.slice(path.lastIndexOf('/') + 1, -3)
}
export function roleIds(item: Work) {
  return item.type === 'employer' ? item.roles.map((r) => r.id) : [item.role_id, ...item.additional_role_ids]
}
