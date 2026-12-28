export function allowsParagraphs(field: string) {
  return ['contribution', 'note', 'body'].includes(field)
}
export function textIssue(field: string, text: string) {
  if (!allowsParagraphs(field) && /[\r\n\u2028\u2029]/.test(text)) return '只限單行，請移除換行。'
  if (field === 'sentence' && /[{}]/.test(text)) return '請移除大括號。量度值須有來源和經核實的完整原句。'
  if (/[<>]/.test(text) || text.includes('](')) return '請移除尖括號或連結。'
  if (text.length > 800) return '請縮短至 800 字以內。'
}
