import { type MergeGroup, type MergePreview, maxExchangeBytes, parseJson } from '../shared/transfer.ts'
import { canonical, fingerprint } from './fingerprint.ts'
import { Library } from './library.ts'
import { DataError, collectionNames, ensure, parseExchange, envelope } from './schema.ts'

export function decode(text: string) {
  ensure(Buffer.byteLength(text) <= maxExchangeBytes, '請把資料拆成每份不超過 8 MiB 的 Atlas JSON。')
  try {
    return parseJson(text)
  } catch (error) {
    throw new DataError((error as Error).message)
  }
}

function difference(group: MergeGroup, id: string, a: Record<string, unknown>, b: Record<string, unknown>) {
  const fields = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
    (k) => canonical(a[k]) !== canonical(b[k]),
  )
  group.conflicts.push(id)
  group.differences.push({ id, fields })
}

// Additive, by (collection, stable ID). Existing rows are never silently
// replaced, deleted, matched by name, or combined field by field.
export function planMerge(current: Library | null, stamp: string, input: unknown) {
  const imported = parseExchange(input)
  const groups: MergeGroup[] = []
  const warnings: string[] = []
  const profile = current?.data.profile ?? imported.profile
  ensure(profile, '首次匯入須包含 profile，或先建立空白工作區。')
  if (imported.profile) {
    const group: MergeGroup = { group: 'profile', added: [], identical: [], conflicts: [], differences: [] }
    if (!current) group.added.push(profile.name)
    else if (canonical(current.data.profile) === canonical(imported.profile))
      group.identical.push(profile.name)
    else difference(group, 'profile', current.data.profile, imported.profile)
    groups.push(group)
  }
  const combined: Record<string, unknown> = { ...envelope, profile }
  for (const key of collectionNames) {
    const entries = imported[key]
    const old = current?.data[key] ?? []
    const rows = new Map(old.map((v) => [v.id, v] as const))
    const seen = new Set<string>()
    const group: MergeGroup = { group: key, added: [], identical: [], conflicts: [], differences: [] }
    for (const item of entries) {
      ensure(!seen.has(item.id), key + ' 內的代號重複 · ' + item.id)
      seen.add(item.id)
      const prior = rows.get(item.id)
      if (!prior) {
        rows.set(item.id, item)
        group.added.push(item.id)
      } else if (canonical(prior) === canonical(item)) group.identical.push(item.id)
      else difference(group, item.id, prior, item)
    }
    if (entries.length) groups.push(group)
    combined[key] = [...rows.values()]
  }
  const count = (name: 'added' | 'identical' | 'conflicts') =>
    groups.reduce((sum, g) => sum + g[name].length, 0)
  const conflicts = count('conflicts')
  const candidate = conflicts ? null : new Library(combined)
  const additions = (key: MergeGroup['group']) => new Set(groups.find((g) => g.group === key)?.added)
  if (additions('cases').size) warnings.push('新網站案例只會儲存為私人草稿，必須在此工作區另行批准。')
  const newEvidence = additions('evidence')
  for (const row of imported.evidence) {
    if (newEvidence.has(row.id) && ['verified', 'corroborated'].includes(row.evidence_status))
      warnings.push(
        row.id + ' · 來源 ' + row.evidence_ref + ' · 已標示有佐證或已核實，請核對證據來源與數字。',
      )
  }
  if (candidate) {
    for (const [id, issue] of candidate.measurementIssues) warnings.push(id + ' · ' + issue)
    for (const id of current?.claims.keys() ?? []) {
      if (!current?.blocked(id) && candidate.blocked(id))
        warnings.push(id + ' 將暫停使用 · ' + candidate.blocked(id))
    }
  }
  const preview: MergePreview = {
    groups,
    added: count('added'),
    identical: count('identical'),
    conflicts,
    warnings,
    digest: candidate ? fingerprint(['merge', stamp, imported]) : null,
  }
  return { preview, candidate }
}
