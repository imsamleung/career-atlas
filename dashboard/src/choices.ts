import { defaults, type Format, type Position, type Snapshot } from '../../src/shared/model.ts'

export interface Choice {
  key: string
  format: Format
  ids: string[]
  preset: string[]
  review?: { missing: string[]; previousTarget?: string }
}

function same(a: string[], b: string[]) {
  return a.length === b.length && a.every((id, index) => id === b[index])
}

export function preset(p?: Position, format: Format = 'resume'): Choice {
  const ids = p ? defaults(p, format) : []
  return { key: p?.key ?? '', format, ids, preset: ids }
}

// A reload follows new defaults only for an untouched selection. Keep edits
// and their order until the user decides what to do with a changed preset.
export function reconcile(previous: Choice[], next: Snapshot) {
  const first = next.positions.find((p) => p.key === next.defaultPosition) ?? next.positions[0]
  if (!first || !previous[0]?.key) return [preset(first)]
  const available = new Set(next.claims.map((c) => c.id))
  const retained: Choice[] = []
  for (const draft of previous) {
    const p = next.positions.find((p) => p.key === draft.key)
    if (!p) continue
    const fresh = preset(p, draft.format)
    if (!draft.review && same(draft.ids, draft.preset)) {
      retained.push(fresh)
      continue
    }
    const missing = [
      ...new Set([...(draft.review?.missing ?? []), ...draft.ids.filter((id) => !available.has(id))]),
    ]
    const review =
      draft.review || missing.length || !same(draft.preset, fresh.ids)
        ? { ...draft.review, missing }
        : undefined
    retained.push({ ...draft, ids: draft.ids.filter((id) => available.has(id)), review })
  }
  if (!retained.length) retained.push(preset(first))
  if (retained[0].key !== previous[0].key) {
    const active = retained[0]
    active.review = { missing: active.review?.missing ?? [], previousTarget: previous[0].key }
  }
  return retained
}
