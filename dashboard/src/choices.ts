import { canonical } from '../../src/shared/canonical.ts'
import {
  cvPositions,
  period,
  type Claim,
  type CvScope,
  type Position,
  type SavedEdition,
  type Snapshot,
} from '../../src/shared/model.ts'
import { compose } from '../../src/shared/compose.ts'

export interface Choice extends CvScope {
  key: string
  temporary?: boolean
  ids: string[]
  preset: string[]
  saved?: { id: string; stamp: string }
  review?: { missing: string[]; previousTarget?: string }
}

function same(a: string[], b: string[]) {
  return a.length === b.length && a.every((id, index) => id === b[index])
}

export function changed(choice: Choice) {
  return !same(choice.ids, choice.preset) || !!choice.includeJobs.length || !!choice.omitSchools.length
}

export function preset(p?: Position): Choice {
  const ids = p?.primary ?? []
  return { temporary: p?.temporary, key: p?.key ?? '', ids, preset: ids, includeJobs: [], omitSchools: [] }
}

export function scopeOf(choice: Choice): CvScope {
  return { includeJobs: choice.includeJobs, omitSchools: choice.omitSchools }
}

export function toggleClaim(choice: Choice, claim: Claim): Choice {
  if (choice.ids.includes(claim.id)) return { ...choice, ids: choice.ids.filter((id) => id !== claim.id) }
  if (claim.blocked) return choice
  return {
    ...choice,
    ids: [...choice.ids.filter((id) => !claim.exclusive.includes(id)), claim.id],
    includeJobs: choice.includeJobs.filter((id) => id !== claim.roleId),
  }
}

// Match the job and project order used by compose. A sentence can only move
// within its own group. Reordering a whole project moves all its sentences.
export function selectedGroups(data: Snapshot, choice: Choice) {
  const byId = new Map(data.claims.map((c) => [c.id, c]))
  const perRole = new Map<string, Map<string, Claim[]>>()
  for (const id of choice.ids) {
    const c = byId.get(id)
    if (!c?.roleId) continue
    const groups = perRole.get(c.roleId) ?? new Map<string, Claim[]>()
    const list = groups.get(c.sourceId) ?? []
    list.push(c)
    groups.set(c.sourceId, list)
    perRole.set(c.roleId, groups)
  }
  return data.jobs
    .filter((job) => perRole.has(job.id) || choice.includeJobs.includes(job.id))
    .map((job) => ({
      job,
      groups: [...(perRole.get(job.id)?.values() ?? [])],
    }))
}

export function moveInGroup(choice: Choice, group: string[][], index: number, delta: number) {
  const next = index + delta
  if (next < 0 || next >= group.length) return choice
  const ordered = group.slice()
  ordered.splice(next, 0, ...ordered.splice(index, 1))
  const ids = ordered.flat(),
    moved = new Set(ids)
  let i = 0
  return { ...choice, ids: choice.ids.map((id) => (moved.has(id) ? ids[i++] : id)) }
}

// v1 editions contain finished public rows, never database IDs for jobs or
// schools. Reconstruct only unambiguous matches and revalidate all sources.
export function fromEdition(data: Snapshot, edition: SavedEdition, currentKey?: string) {
  const available = cvPositions(data)
  const p = available.find((p) => p.key === edition.key) ?? available.find((p) => p.key === currentKey)
  if (!p) return
  const choice = { ...preset(p), ids: edition.ids }
  for (const row of edition.packet.experience.filter((j) => !j.projects.length)) {
    const matches = data.jobs.filter(
      (j) => j.title === row.title && j.company === row.employer && period(j) === row.period,
    )
    if (matches.length !== 1) return
    choice.includeJobs.push(matches[0].id)
  }
  const included = new Set<string>()
  for (const row of edition.packet.education) {
    const matches = data.schools.filter(
      (s) =>
        s.row.school === row.school &&
        s.row.qualification === row.qualification &&
        s.row.period === row.period,
    )
    if (matches.length !== 1 || included.has(matches[0].id)) return
    included.add(matches[0].id)
  }
  choice.omitSchools = data.schools.filter((s) => !included.has(s.id)).map((s) => s.id)
  try {
    const { packet, warnings } = compose(data, 'cv', choice.key, choice.ids, choice)
    const fields = {
      name: '姓名',
      summary: '簡介',
      skills: '技能',
      experience: '任職及原句',
      education: '學歷',
      languages: '語言',
    }
    const differences = (Object.keys(fields) as (keyof typeof fields)[])
      .filter((k) => canonical(packet[k]) !== canonical(edition.packet[k]))
      .map((k) => fields[k])
    return { choice, packet, warnings, identical: !differences.length, differences, target: p }
  } catch {
    return
  }
}

// Only untouched selections follow new defaults. A missing role or school
// must be reviewed just like a missing sentence before exporting again.
export function reconcile(previous: Choice[], next: Snapshot) {
  const positions = cvPositions(next)
  const first = positions.find((p) => p.key === next.defaultPosition) ?? positions[0]
  if (!first || !previous[0]?.key) return [preset(first)]
  const available = new Set(next.claims.map((c) => c.id))
  const jobs = new Set(next.jobs.map((j) => j.id)),
    schools = new Set(next.schools.map((s) => s.id))
  const retained: Choice[] = []
  for (const draft of previous) {
    // The first named target may arrive via import or a different tab.
    // Keep the in-progress first CV even if the new target is also called my-cv.
    const firstNamed = draft.temporary && !first.temporary
    const p = firstNamed
      ? first
      : positions.find((p) => p.key === draft.key && p.temporary === draft.temporary)
    if (!p) continue
    const fresh = preset(p)
    const saved = draft.saved?.stamp === next.stamp ? draft.saved : undefined
    if (!draft.review && !changed(draft)) {
      retained.push({ ...fresh, saved })
      continue
    }
    const missing = [
      ...new Set([
        ...(draft.review?.missing ?? []),
        ...draft.ids.filter((id) => !available.has(id)),
        ...draft.includeJobs.filter((id) => !jobs.has(id)),
        ...draft.omitSchools.filter((id) => !schools.has(id)),
      ]),
    ]
    const review =
      firstNamed || draft.review || missing.length || !same(draft.preset, fresh.ids)
        ? { ...draft.review, missing }
        : undefined
    retained.push({
      ...fresh,
      saved,
      ids: draft.ids.filter((id) => available.has(id)),
      includeJobs: draft.includeJobs.filter((id) => jobs.has(id)),
      omitSchools: draft.omitSchools.filter((id) => schools.has(id)),
      review,
    })
  }
  if (!retained.length) retained.push(preset(first))
  if (!previous[0].temporary && (retained[0].key !== previous[0].key || retained[0].temporary)) {
    const active = retained[0]
    active.review = { missing: active.review?.missing ?? [], previousTarget: previous[0].key }
  }
  return retained
}
