// A CV table cell and a YAML summary must stay on one line. Plain notes can
// contain paragraphs, but must not create new Markdown sections or tables.
export function allowsParagraphs(field: string) {
  return ['contribution', 'note', 'body'].includes(field)
}

export function textIssue(field: string, text: string) {
  if (!allowsParagraphs(field) && /[\r\n]/.test(text)) return '只限單行，請移除換行。'
  if (field === 'sentence' && /[{}]/.test(text))
    return '請移除大括號。量度值須在來源 Markdown 連同證據另行核實。'
  if (/[|<>]/.test(text) || text.includes('](')) return '請移除直線符號、尖括號或 Markdown 連結。'
  if (allowsParagraphs(field) && /^\s*(?:#|```|~~~|---\s*$)/m.test(text))
    return '請使用純文字段落，不可加入標題、分隔線或程式碼區塊。'
  if (text.length > 800) return '請縮短至 800 字以內。'
}
