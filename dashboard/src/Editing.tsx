import { useId, useState, useEffect, useRef, type FormEvent } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { evidenceLabels } from '../../src/shared/model.ts'
import type { Edit } from '../../src/core/edit.ts'
import { compactTitle, request, useAtlas, type Revision } from './context.ts'
import { Modal } from './ui.tsx'

export function Zone({ value, change }: { value: string; change: (v: string) => void }) {
  const list = useId()
  const [zones] = useState(() =>
    typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [],
  )
  return (
    <label>
      時區
      <input
        list={list}
        required
        maxLength={80}
        value={value}
        onChange={(e) => change(e.target.value)}
        autoComplete="off"
        placeholder="Asia/Hong_Kong"
      />
      <datalist id={list}>
        <option value="UTC" />
        {zones.map((zone) => (
          <option key={zone} value={zone} />
        ))}
      </datalist>
    </label>
  )
}
function Fields({ draft, set }: { draft: Edit; set: (value: Edit) => void }) {
  const { data } = useAtlas()
  if (draft.kind === 'resolve')
    return (
      <label>
        處理結果
        <textarea
          rows={3}
          required
          maxLength={800}
          value={draft.answer}
          onChange={(e) => set({ ...draft, answer: e.target.value })}
          placeholder="簡述如何核對，以及確認了甚麼。"
        />
      </label>
    )
  if (draft.kind === 'confirm') return <p>預覽將列出受影響的資料。請核對原始紀錄後才確認。</p>
  if (draft.kind === 'evidence') {
    const item = data.evidence.find((v) => v.id === draft.id)!
    const references = [
      ...data.sources,
      ...data.reviews.filter(
        (r) => r.status === 'user-confirmed' && !r.gaps.length && r.subjects.includes(item.subject),
      ),
    ]
    const requiresSource = draft.level === 'corroborated' || draft.level === 'verified'
    return (
      <>
        <label>
          核對結果
          <select
            value={draft.level}
            onChange={(e) => {
              const level = e.target.value as typeof draft.level
              const reference =
                level === 'verified' || level === 'corroborated'
                  ? references.find((r) => r.id === item.evidenceRef)?.id
                  : undefined
              set({ kind: 'evidence', id: item.id, level, reference })
            }}
          >
            {(['pending-review', 'corroborated', 'verified', 'disputed'] as const).map((v) => (
              <option key={v} value={v}>
                {evidenceLabels[v]}
              </option>
            ))}
          </select>
        </label>
        {requiresSource && (
          <>
            <label>
              獨立證據來源
              <select
                required
                value={draft.newSource === undefined ? (draft.reference ?? '') : '+new'}
                onChange={(e) => {
                  const value = e.target.value
                  set({
                    ...draft,
                    reference: value === '+new' ? undefined : value || undefined,
                    newSource: value === '+new' ? '' : undefined,
                  })
                }}
              >
                <option value="">選擇已核對的來源</option>
                {references.map((r) => (
                  <option value={r.id} key={r.id}>
                    {r.title} · {r.id}
                  </option>
                ))}
                <option value="+new">登記新的證據來源</option>
              </select>
            </label>
            {draft.newSource !== undefined && (
              <label>
                來源名稱
                <input
                  required
                  maxLength={140}
                  placeholder="例如 2025 年度出席報表"
                  value={draft.newSource}
                  onChange={(e) => set({ ...draft, newSource: e.target.value })}
                />
              </label>
            )}
            <small>請先閱讀原始證據。Atlas 只記錄你提供的來源和核對結果，不會上載或查閱外部文件。</small>
          </>
        )}
        {draft.level === 'disputed' && (
          <label>
            待核對事項
            <textarea
              required
              rows={3}
              maxLength={800}
              value={draft.issue ?? ''}
              onChange={(e) => set({ ...draft, issue: e.target.value })}
            />
          </label>
        )}
        {item.measured && <small>量度值只會在整句核實後採用。請在下一步核對口徑與完整原句。</small>}
      </>
    )
  }
  if (draft.kind === 'profile')
    return (
      <>
        <label>
          履歷顯示名稱
          <input
            required
            value={draft.name}
            maxLength={140}
            onChange={(e) => set({ ...draft, name: e.target.value })}
          />
        </label>
        <Zone value={draft.timezone} change={(timezone) => set({ ...draft, timezone })} />
        <label>
          預設求職方向
          <select
            value={draft.defaultPosition ?? ''}
            onChange={(e) => set({ ...draft, defaultPosition: e.target.value || null })}
          >
            <option value="">第一個可用方向</option>
            {data.positions.map((p) => (
              <option key={p.key} value={p.key}>
                {compactTitle(p, data.positions)}
              </option>
            ))}
          </select>
        </label>
        {draft.languages.map((l, i) => (
          <div className="edit-language" key={i}>
            <label>
              語言
              <input
                value={l.name}
                required
                maxLength={140}
                onChange={(e) =>
                  set({
                    ...draft,
                    languages: draft.languages.map((v, j) => (j === i ? { ...v, name: e.target.value } : v)),
                  })
                }
              />
            </label>
            <label>
              程度
              <input
                value={l.level}
                required
                maxLength={140}
                onChange={(e) =>
                  set({
                    ...draft,
                    languages: draft.languages.map((v, j) => (j === i ? { ...v, level: e.target.value } : v)),
                  })
                }
              />
            </label>
            <button
              type="button"
              className="icon"
              aria-label={'移除語言 ' + (i + 1)}
              onClick={() => set({ ...draft, languages: draft.languages.filter((_, j) => i !== j) })}
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="text-action"
          onClick={() => set({ ...draft, languages: [...draft.languages, { name: '', level: '' }] })}
        >
          <Plus size={15} />
          新增語言
        </button>
      </>
    )
  if (draft.kind === 'claim')
    return (
      <label>
        修訂原句
        <textarea
          rows={4}
          value={draft.text}
          maxLength={800}
          required
          onChange={(e) => set({ ...draft, text: e.target.value })}
        />
      </label>
    )
  if (draft.kind === 'position')
    return (
      <>
        <label>
          求職方向名稱
          <input
            value={draft.title}
            maxLength={140}
            required
            onChange={(e) => set({ ...draft, title: e.target.value })}
          />
        </label>
        <label>
          英文簡介
          <textarea
            rows={4}
            value={draft.summary ?? ''}
            maxLength={800}
            onChange={(e) => set({ ...draft, summary: e.target.value || undefined })}
          />
        </label>
        <small>請核對簡介與目前原句。改寫簡介時會以所有預選原句作為依據。</small>
      </>
    )
  const month = (s: string | null) => (s?.length === 10 ? 'date' : 'month')
  if (draft.kind === 'employer')
    return (
      <>
        <label>
          僱主名稱
          <input
            required
            maxLength={140}
            value={draft.title}
            onChange={(e) => set({ ...draft, title: e.target.value })}
          />
        </label>
        <small>同一僱主的所有任職會一併改名。下一步會列出受影響的職位。</small>
      </>
    )
  if (draft.kind === 'education')
    return (
      <>
        <label>
          院校名稱
          <input
            required
            maxLength={140}
            value={draft.title}
            onChange={(e) => set({ ...draft, title: e.target.value })}
          />
        </label>
        <label>
          學歷或資格
          <input
            required
            maxLength={800}
            value={draft.qualification}
            onChange={(e) => set({ ...draft, qualification: e.target.value })}
          />
        </label>
        <div className="edit-pair">
          <label>
            開始日期
            <input
              type={month(draft.start)}
              value={draft.start ?? ''}
              onChange={(e) => set({ ...draft, start: e.target.value || null })}
            />
          </label>
          <label>
            結束日期
            <input
              type={month(draft.end)}
              value={draft.end ?? ''}
              onChange={(e) => set({ ...draft, end: e.target.value || null })}
            />
          </label>
          <label>
            等級
            <input
              maxLength={800}
              value={draft.classification ?? ''}
              onChange={(e) => set({ ...draft, classification: e.target.value || null })}
            />
          </label>
          <label>
            CGPA
            <input
              maxLength={800}
              placeholder="例如 3.6 / 4"
              value={draft.cgpa ?? ''}
              onChange={(e) => set({ ...draft, cgpa: e.target.value || null })}
            />
          </label>
        </div>
        <small>日期、等級和 CGPA 可留空。</small>
      </>
    )
  return (
    <>
      <label>
        職銜
        <input
          required
          maxLength={140}
          value={draft.title}
          onChange={(e) => set({ ...draft, title: e.target.value })}
        />
      </label>
      <label>
        開始日期
        <input
          required
          type={month(draft.start)}
          value={draft.start}
          onChange={(e) => set({ ...draft, start: e.target.value })}
        />
      </label>
      {!draft.ongoing && (
        <label>
          結束日期
          <input
            required
            type={month(draft.end)}
            value={draft.end ?? ''}
            onChange={(e) => set({ ...draft, end: e.target.value || null })}
          />
        </label>
      )}
      <label className="entry-check">
        <input
          type="checkbox"
          checked={draft.ongoing}
          onChange={(e) => set({ ...draft, ongoing: e.target.checked, end: null })}
        />
        目前在職
      </label>
    </>
  )
}
interface Preview {
  digest: string
  summary: string[]
}
export function EditRecord({ initial, label }: Revision) {
  const { edit, busy } = useAtlas()
  return (
    <button
      className="btn"
      type="button"
      disabled={busy}
      onClick={(event) => {
        event.currentTarget.focus({ preventScroll: true })
        edit({ initial, label })
      }}
    >
      <Pencil size={15} />
      {label}
    </button>
  )
}

export function EditDialog({ initial, label, close }: Revision & { close: () => void }) {
  const { data, refresh, toast } = useAtlas()
  const [draft, set] = useState<Edit>(initial)
  const [preview, review] = useState<Preview | null>(null)
  const [discard, askDiscard] = useState(false)
  const title = useRef<HTMLHeadingElement>(null)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const [checked, check] = useState(false)
  useEffect(() => {
    if (preview || discard) title.current?.focus()
    else
      title.current
        ?.closest('form')
        ?.querySelector<HTMLElement>('fieldset input,fieldset textarea,fieldset select')
        ?.focus({ preventScroll: true })
  }, [preview, discard])
  function dismiss() {
    if (busy) return
    if (discard) askDiscard(false)
    else if (preview || JSON.stringify(draft) !== JSON.stringify(initial)) askDiscard(true)
    else close()
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!draft || busy || (preview && !checked)) return
    wait(true)
    warn('')
    try {
      const params = { entry: draft, stamp: data.stamp }
      if (!preview) review(await request<Preview>('edit/preview', params))
      else {
        await request('edit/save', { ...params, confirmed: true, digest: preview.digest })
        close()
        if (await refresh()) toast('已儲存修訂。')
      }
    } catch (e) {
      review(null)
      check(false)
      warn(e instanceof Error ? e.message : '未能儲存資料。')
    } finally {
      wait(false)
    }
  }
  return (
    <Modal title={label} dismiss={dismiss}>
      <form
        className="workspace-form edit-record"
        onSubmit={(e) => {
          if (discard) e.preventDefault()
          else void submit(e)
        }}
      >
        <h2 ref={title} tabIndex={-1}>
          {discard ? '捨棄未儲存的修訂？' : preview ? '核對修訂' : label}
        </h2>
        {discard ? (
          <>
            <p>捨棄後無法找回這次修改。已儲存的資料不受影響。</p>
            <div className="action-row">
              <button className="btn primary" type="button" onClick={() => askDiscard(false)}>
                繼續編輯
              </button>
              <button className="btn discard" type="button" onClick={close}>
                捨棄修改
              </button>
            </div>
          </>
        ) : (
          <>
            {preview ? (
              <>
                <ul>
                  {preview.summary.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
                <label className="entry-check">
                  <input type="checkbox" checked={checked} onChange={(e) => check(e.target.checked)} />
                  我已核對修訂及相關影響。
                </label>
              </>
            ) : (
              <fieldset disabled={busy}>
                <Fields draft={draft} set={set} />
              </fieldset>
            )}
            {error && (
              <p role="alert" className="entry-error">
                {error}
              </p>
            )}
            <div className="action-row">
              <button type="button" className="btn" disabled={busy} onClick={dismiss}>
                取消
              </button>
              {preview && (
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => {
                    review(null)
                    check(false)
                  }}
                >
                  返回編輯
                </button>
              )}
              <button type="submit" className="btn primary" disabled={busy || (!!preview && !checked)}>
                {preview ? '儲存修訂' : '預覽修訂'}
              </button>
            </div>
          </>
        )}
      </form>
    </Modal>
  )
}
