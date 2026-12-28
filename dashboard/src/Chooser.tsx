import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Check, ChevronRight, Info, Plus } from 'lucide-react'
import { months, type Claim, type Position } from '../../src/shared/model.ts'
import { moveInGroup, selectedGroups, toggleClaim } from './choices.ts'
import { conflict, includes, useAtlas } from './context.ts'
import { Code, Empty, Select, TextSearch } from './ui.tsx'

function Move({ name, groups, index }: { name: string; groups: string[][]; index: number }) {
  const { choice, setChoice } = useAtlas()
  const activated = useRef<HTMLButtonElement | null>(null)
  useLayoutEffect(() => {
    const trigger = activated.current
    activated.current = null
    const controls = trigger?.parentElement
    if (!trigger || !controls?.isConnected) return
    const target = trigger.disabled ? controls.querySelector<HTMLButtonElement>('button:enabled') : trigger
    target?.focus({ preventScroll: true })
    controls.scrollIntoView({ block: 'nearest' })
  }, [choice])
  if (groups.length < 2) return null
  return (
    <div className="move">
      {[-1, 1].map((delta) => {
        const Icon = delta < 0 ? ArrowUp : ArrowDown
        const target = index + delta
        return (
          <button
            key={delta}
            className="icon compact"
            aria-label={(delta < 0 ? '提高' : '降低') + '優先次序 ' + name}
            disabled={target < 0 || target >= groups.length}
            onClick={(event) => {
              activated.current = event.currentTarget
              setChoice(moveInGroup(choice, groups, index, delta))
            }}
          >
            <Icon size={15} />
          </button>
        )
      })}
    </div>
  )
}

function Row({
  claim,
  reason,
  peers,
  index = 0,
  onRemove,
}: {
  claim: Claim
  reason?: string
  peers?: Claim[]
  index?: number
  onRemove?: (button: HTMLButtonElement) => void
}) {
  const { choice, setChoice, inspect } = useAtlas()
  const chosen = choice.ids.includes(claim.id)
  const others = conflict(claim, choice)
  return (
    <div className={'choice-row' + (chosen ? ' chosen' : '')}>
      <div className="choice-meta">
        <button
          className="choice-id"
          onClick={() => inspect('claim', claim.id)}
          title="追溯原句"
          aria-label={'追溯原句 ' + claim.id}
        >
          <Code>{claim.id}</Code>
          <Info size={14} />
        </button>
        {reason && <span>{reason}</span>}
        {peers && <Move name={claim.id} groups={peers.map((c) => [c.id])} index={index} />}
      </div>
      <button
        className="choice-toggle"
        aria-pressed={chosen}
        aria-label={(chosen ? '移除 ' : '加入 ') + claim.id + ' · ' + claim.text}
        disabled={!!claim.blocked && !chosen}
        onClick={(event) => {
          if (chosen) onRemove?.(event.currentTarget)
          setChoice(toggleClaim(choice, claim))
        }}
      >
        <span className="checkbox">{chosen && <Check size={14} strokeWidth={3} />}</span>
        <span lang="en">{claim.text}</span>
      </button>
      {(claim.blocked || others.length > 0) && (
        <small className="warning">{claim.blocked ?? '選取後會替換 ' + others.join('、')}</small>
      )}
    </div>
  )
}

function Scope({ find }: { find: (role: string) => void }) {
  const { choice, data, setChoice, inspect, capture } = useAtlas()
  const selected = new Set(data.claims.filter((c) => choice.ids.includes(c.id)).map((c) => c.roleId))
  const toggle = (field: 'includeJobs' | 'omitSchools', id: string) => {
    const values = choice[field]
    setChoice({ ...choice, [field]: values.includes(id) ? values.filter((v) => v !== id) : [...values, id] })
  }
  return (
    <div className="scope">
      <h2>列出的任職</h2>
      <p>已選成果會帶出所屬任職。其他任職可以只列職銜、僱主和日期。</p>
      {data.jobs.map((job) => (
        <div key={job.id} className="scope-row">
          <button className="group-link" onClick={() => inspect('job', job.id)}>
            {job.title}
            <ChevronRight size={15} />
          </button>
          <small>
            {job.company} · {months(job)}
          </small>
          {selected.has(job.id) ? (
            <button className="text-action" onClick={() => find(job.id)}>
              已選原句 · 調整選句
            </button>
          ) : (
            <label className="entry-check">
              <input
                type="checkbox"
                aria-label={'只列職銜及日期 ' + job.title + ' ' + job.company}
                checked={choice.includeJobs.includes(job.id)}
                onChange={() => toggle('includeJobs', job.id)}
              />
              只列職銜及日期
            </label>
          )}
        </div>
      ))}
      <h2>列出的學歷</h2>
      {data.schools.map((s) => (
        <div key={s.id} className="scope-row">
          <button className="group-link" onClick={() => inspect('notes', s.id)}>
            {s.title}
            <ChevronRight size={15} />
          </button>
          <label className="entry-check">
            <input
              type="checkbox"
              aria-label={'列出學歷 ' + s.title + ' ' + s.row.qualification}
              checked={!choice.omitSchools.includes(s.id)}
              onChange={() => toggle('omitSchools', s.id)}
            />
            {s.row.qualification}
          </label>
        </div>
      ))}
      <button className="text-action" onClick={() => capture('education')}>
        <Plus size={14} />
        新增學歷
      </button>
    </div>
  )
}

// Old full-length versions also contained every job heading and "extra"
// sentence. Make any omissions inspectable before committing a new version.
export function NotIncluded({ position: p }: { position: Position }) {
  const { data, choice } = useAtlas()
  const ids = new Set([...p.primary, ...p.extra, ...p.alternatives])
  for (const id of choice.ids) ids.delete(id)
  const claims = data.claims.filter((c) => ids.has(c.id))
  const included = new Set(selectedGroups(data, choice).map(({ job }) => job.id))
  const jobs = data.jobs.filter((j) => !included.has(j.id))
  const schools = data.schools.filter((s) => choice.omitSchools.includes(s.id))
  if (!claims.length && !jobs.length && !schools.length) return null
  return (
    <details className="omissions">
      <summary>
        本次未列出 ·{' '}
        {[
          claims.length && claims.length + ' 句方向建議',
          jobs.length && jobs.length + ' 段任職',
          schools.length && schools.length + ' 項學歷',
        ]
          .filter(Boolean)
          .join('、')}
      </summary>
      {!!claims.length && (
        <>
          <p>在「全部原句」可調整選句。</p>
          <ul>
            {claims.map((c) => (
              <li key={c.id}>
                <Code>{c.id}</Code> <span lang="en">{c.text}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {(!!jobs.length || !!schools.length) && (
        <>
          <p>在「任職與學歷」可只列職銜及日期，或加回學歷。</p>
          <ul>
            {jobs.map((j) => (
              <li key={j.id}>
                {j.title} · {j.company}
                <small>{months(j)}</small>
              </li>
            ))}
            {schools.map((s) => (
              <li key={s.id}>
                {s.title} · {s.row.qualification}
              </li>
            ))}
          </ul>
        </>
      )}
    </details>
  )
}

export function Chooser({ position: p }: { position: Position }) {
  const { data, choice, inspect, capture } = useAtlas()
  const [view, change] = useState<'chosen' | 'all' | 'scope'>('chosen')
  const [query, search] = useState('')
  const [role, filter] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const restore = useRef<number | null>(null)
  const add = useRef<HTMLButtonElement>(null)
  const selected = selectedGroups(data, choice)
  const recommended = new Set([...p.extra, ...p.alternatives])
  const possible = data.claims
    .filter((c) => {
      if (role && role !== c.roleId) return false
      const job = data.jobs.find((j) => j.id === c.roleId)
      return includes(
        query,
        c.id,
        c.text,
        c.title,
        ...c.skills,
        job?.title,
        job?.company,
        data.projects.find((project) => project.id === c.sourceId)?.title,
      )
    })
    .sort((a, b) => Number(recommended.has(b.id)) - Number(recommended.has(a.id)))
  const open = (next: typeof view, job = '') => {
    change(next)
    search('')
    filter(job)
    root.current?.scrollTo(0, 0)
    if (next === 'all') add.current?.focus({ preventScroll: true })
    if (window.matchMedia('(max-width:850px)').matches) window.scrollTo(0, 0)
  }
  useLayoutEffect(() => {
    if (restore.current === null) return
    const buttons = root.current!.querySelectorAll<HTMLButtonElement>('.choice-toggle')
    const target = buttons[Math.min(restore.current, buttons.length - 1)] ?? add.current
    restore.current = null
    target?.focus()
  }, [choice])
  return (
    <section className="panel chooser" aria-label="履歷選材">
      <div className="chooser-tools">
        <div className="segments" role="group" aria-label="選材範圍">
          <button aria-pressed={view === 'chosen'} onClick={() => open('chosen')}>
            已選<span aria-hidden="true"> {choice.ids.length}</span>
          </button>
          <button ref={add} aria-pressed={view === 'all'} onClick={() => open('all')}>
            全部原句
          </button>
          <button aria-pressed={view === 'scope'} onClick={() => open('scope')}>
            任職與學歷
          </button>
        </div>
        {view === 'all' && (
          <>
            <TextSearch label="搜尋此清單" value={query} onChange={search} />
            {data.jobs.length > 1 && (
              <Select
                label="篩選任職"
                value={role}
                onChange={filter}
                options={[
                  ['', '全部任職'],
                  ...data.jobs.map((j) => [j.id, j.title + ' · ' + j.company] as [string, string]),
                ]}
              />
            )}
          </>
        )}
      </div>
      <div className="pick-list" ref={root}>
        {view === 'scope' ? (
          <Scope find={(id) => open('all', id)} />
        ) : view === 'all' ? (
          <>
            {possible.map((c) => (
              <Row
                key={c.id}
                claim={c}
                reason={
                  (recommended.has(c.id) ? '方向建議 · ' : '') +
                  (data.jobs.find((j) => j.id === c.roleId)?.title ?? '')
                }
              />
            ))}
            {!possible.length && <Empty>找不到相符原句</Empty>}
            <button className="more-claims" onClick={() => capture('claim')}>
              <Plus size={15} />
              新增原句
            </button>
          </>
        ) : (
          <>
            {selected.map(({ job, groups }) => (
              <section className="pick-job" key={job.id}>
                <h2>
                  <button className="group-link" onClick={() => inspect('job', job.id)}>
                    <span>
                      {job.title}
                      <small>{job.company}</small>
                    </span>
                    <ChevronRight size={15} />
                  </button>
                </h2>
                {!groups.length && (
                  <button className="text-action only-title" onClick={() => open('scope')}>
                    只列職銜及日期 · 調整
                  </button>
                )}
                {groups.map((group, i) => (
                  <div key={group[0].sourceId}>
                    {(group[0].title || groups.length > 1) && (
                      <div className="group-title">
                        <h3>{group[0].title ?? '本職分工'}</h3>
                        <Move
                          name={'項目 ' + (group[0].title ?? '本職分工')}
                          groups={groups.map((g) => g.map((c) => c.id))}
                          index={i}
                        />
                      </div>
                    )}
                    {group.map((c, index) => (
                      <Row
                        key={c.id}
                        claim={c}
                        peers={group}
                        index={index}
                        onRemove={(button) => {
                          const buttons = [
                            ...root.current!.querySelectorAll<HTMLButtonElement>('.choice-toggle'),
                          ]
                          restore.current = buttons.indexOf(button)
                        }}
                      />
                    ))}
                  </div>
                ))}
              </section>
            ))}
            {!choice.ids.length && <Empty>在「全部原句」加入至少一句英文成果。</Empty>}
            <button className="more-claims" onClick={() => open('all')}>
              <Plus size={15} />
              加入其他原句
            </button>
            <NotIncluded position={p} />
          </>
        )}
      </div>
      <span className="sr-only" aria-live="polite">
        已選 {choice.ids.length} 句
      </span>
    </section>
  )
}
