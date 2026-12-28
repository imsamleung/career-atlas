export const maxExchangeBytes = 8 * 1024 * 1024
export const groupLabels = {
  profile: '個人檔',
  sources: '資料來源',
  decisions: '核對事項',
  skills: '技能',
  employers: '僱主',
  roles: '任職',
  projects: '項目',
  claims: '履歷原句',
  education: '學歷',
  academics: '學業項目',
  reviews: '核對紀錄',
  evidence: '成果佐證',
  positions: '求職方向',
  guides: '面試筆記',
  cases: '網站草稿',
} as const
export type Category = keyof typeof groupLabels
export interface MergeGroup {
  group: Category
  added: string[]
  identical: string[]
  conflicts: string[]
  differences: { id: string; fields: string[] }[]
}
export interface MergePreview {
  groups: MergeGroup[]
  added: number
  identical: number
  conflicts: number
  warnings: string[]
  digest: string | null
}

// JSON.parse silently accepts repeated keys. Scan only syntactically valid JSON,
// decoding escapes in property names before checking each object's key set.
export function parseJson(text: string): unknown {
  let value
  try {
    value = JSON.parse(text)
  } catch {
    throw new Error('JSON 格式錯誤，請使用 UTF-8 編碼的 Atlas JSON。')
  }
  const stack: Set<string>[] = []
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') stack.push(new Set())
    else if (text[i] === '}') stack.pop()
    else if (text[i] === '"') {
      const start = i
      while (++i < text.length && text[i] !== '"') if (text[i] === '\\') i++
      let after = i + 1
      while (after < text.length && /\s/.test(text[after])) after++
      if (text[after] !== ':') continue
      const field = JSON.parse(text.slice(start, i + 1)) as string
      const names = stack.at(-1)!
      if (names.has(field)) throw new Error('JSON 物件內有重複欄位，請移除後再試。')
      if (field === '__proto__') throw new Error('JSON 包含不支援的欄位。')
      names.add(field)
    }
  }
  return value
}
