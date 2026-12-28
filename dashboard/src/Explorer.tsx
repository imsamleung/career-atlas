import { ArrowRight, Search } from 'lucide-react'
import { includes, pages, useAtlas, type Page, type PanelType } from './context.ts'
import { Code, DetailLink, Empty } from './ui.tsx'

export function QuickSearch({ term, change }: { term: string; change: (value: string) => void }) {
  const { data, inspect, go, builder } = useAtlas()
  const results: { label: string; title: string; sub: string; open: () => void; exact: boolean }[] = []
  function add(type: PanelType, label: string, id: string, title: string, sub: string, ...more: string[]) {
    if (!includes(term, id, title, sub, ...more)) return
    const key = term.toLowerCase().trim()
    results.push({
      label,
      title,
      sub,
      open: () => inspect(type, id),
      exact: [id, title, type === 'project' ? more[0] : undefined].some((s) => s?.toLowerCase() === key),
    })
  }
  if (term.trim()) {
    for (const p of data.projects)
      add('project', '項目', p.id, p.title, p.anonymous, p.code, data.notes[p.id])
    for (const c of data.claims) add('claim', c.id, c.id, c.text, c.title ?? c.sourceId, ...c.skills)
    for (const s of data.skills) add('skill', '技能', s.id, s.name, s.group)
    for (const j of data.jobs) add('job', '職位', j.id, j.title, j.company)
    for (const a of data.evidence) add('evidence', '證據', a.id, a.title, a.id, a.details, ...a.claims)
    for (const s of data.sites) add('website', '網站', s.slug, s.title, s.slug)
    for (const s of data.schools)
      add('notes', '學歷', s.id, s.title, s.row.qualification, s.classification ?? '', data.notes[s.id])
    for (const a of data.academics) add('notes', '學業', a.id, a.title, a.id)
    for (const a of data.guides) add('notes', '面試', a.id, a.title, a.id, data.notes[a.id])
    for (const a of data.reviews) add('notes', '核對', a.id, a.title, a.id)
    for (const p of data.positions) {
      if (includes(term, p.key, p.title, p.summary))
        results.push({
          label: '方向',
          title: p.title,
          sub: p.key,
          open: () => builder(p.key),
          exact: [p.key, p.title.toLowerCase()].includes(term.trim().toLowerCase()),
        })
    }
    for (const item of data.decisions) add('source', '待辦', item.code, item.description, item.code)
  }
  const matches = results.sort((a, b) => Number(b.exact) - Number(a.exact))
  return (
    <div
      className="quick-search"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || !['ArrowUp', 'ArrowDown'].includes(e.key)) return
        const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('input,button'))
        const index = items.indexOf(e.target as HTMLElement)
        if (index < 0) return
        e.preventDefault()
        items[(index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus()
      }}
    >
      <div className="search-big">
        <Search size={19} />
        <input
          data-focus=""
          type="search"
          placeholder="搜尋代號、技能、任職或工作內容"
          aria-label="全庫搜尋"
          value={term}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              matches[0]?.open()
            }
          }}
        />
      </div>
      {term.trim() ? (
        <>
          <div className="section-label" role="status">
            {matches.length} 筆結果
          </div>
          {matches.map(({ title, label, sub, open }, i) => (
            <button className="hit" key={i} onClick={open}>
              <Code>{label}</Code>
              <span>
                {title}
                <small>{sub}</small>
              </span>
              <ArrowRight size={15} />
            </button>
          ))}
          {!matches.length && <Empty>試試項目代號、英文原句或中文關鍵字</Empty>}
        </>
      ) : (
        <>
          <div className="section-label">快速前往</div>
          {(Object.keys(pages) as Page[]).map((page) => (
            <DetailLink key={page} name={pages[page].name} onClick={() => go(page)} />
          ))}
        </>
      )}
    </div>
  )
}
