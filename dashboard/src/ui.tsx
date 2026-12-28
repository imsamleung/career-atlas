import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { ArrowRight, Check, ChevronDown, ChevronRight, Copy, FileSearch, Search, X } from 'lucide-react'
import { deliveryLabel, type Delivery, type Claim } from '../../src/shared/model.ts'
import { useAtlas } from './context.ts'

export function Modal({
  title,
  dismiss,
  children,
  className = '',
}: {
  title: string
  dismiss: () => void
  children: ReactNode
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    const opener = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      className={'atlas-dialog ' + className}
      aria-label={title}
      ref={ref}
      onCancel={(event) => {
        event.preventDefault()
        dismiss()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss()
      }}
    >
      <div className="dialog-body">{children}</div>
    </dialog>
  )
}

export function Heading({
  title,
  description,
  children,
}: {
  title: string
  description?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="heading">
      <div>
        <h1 tabIndex={-1}>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {children}
    </div>
  )
}
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <FileSearch size={24} />
      <span>{children}</span>
    </div>
  )
}
export function TextSearch({
  value,
  onChange,
  label = '搜尋',
}: {
  value: string
  onChange: (value: string) => void
  label?: string
}) {
  return (
    <div className="text-search">
      <Search size={16} />
      <input
        aria-label={label}
        type="search"
        value={value}
        placeholder={label}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button className="icon compact" aria-label="清除搜尋" onClick={() => onChange('')}>
          <X size={15} />
        </button>
      )}
    </div>
  )
}
export function Select({
  value,
  onChange,
  options,
  label,
}: {
  value: string
  onChange: (value: string) => void
  label: string
  options: [string, string][]
}) {
  return (
    <div className="select">
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
      <ChevronDown size={14} />
    </div>
  )
}
export function Action({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button className="text-action" onClick={onClick}>
      {children}
      <ArrowRight size={14} />
    </button>
  )
}
export function Badge({
  children,
  tone = 'muted',
  dot = false,
}: {
  children: ReactNode
  tone?: string
  dot?: boolean
}) {
  return (
    <span className={'badge ' + tone}>
      {dot && <i />}
      {children}
    </span>
  )
}
export function DeliveryBadge({ state }: { state: Delivery }) {
  return (
    <Badge
      dot
      tone={
        state === 'completed' || state === 'fully-launched'
          ? 'green'
          : state === 'paused'
            ? 'amber'
            : !state || state === 'cancelled'
              ? 'muted'
              : 'blue'
      }
    >
      {deliveryLabel(state)}
    </Badge>
  )
}
export function Code({ children }: { children: ReactNode }) {
  return <span className="code">{children}</span>
}
export function SkillTags({ ids, limit }: { ids: string[]; limit?: number }) {
  const { data, inspect } = useAtlas()
  if (!ids.length) return <span className="subtle">未標註</span>
  return (
    <div className="tags">
      {ids.slice(0, limit).map((id) => (
        <button key={id} onClick={() => inspect('skill', id)}>
          {data.skills.find((s) => s.id === id)?.name ?? id}
        </button>
      ))}
      {limit && limit < ids.length ? <span className="more-count">+{ids.length - limit}</span> : null}
    </div>
  )
}
export function ClaimTags({ ids }: { ids: string[] }) {
  const { inspect } = useAtlas()
  return (
    <div className="tags claims">
      {ids.map((id) => (
        <button key={id} onClick={() => inspect('claim', id)}>
          {id}
        </button>
      ))}
    </div>
  )
}
export function CopyButton({ text, label = '複製' }: { text: string; label?: string }) {
  const { toast } = useAtlas()
  return (
    <button
      type="button"
      className="icon"
      title={label}
      aria-label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          toast('已複製到剪貼簿')
        } catch {
          toast('瀏覽器未能複製，請選取文字後手動複製')
        }
      }}
    >
      <Copy size={15} />
    </button>
  )
}
export function RecordRef({ id: reference }: { id: string }) {
  return (
    <div className="file-ref">
      <code>{reference}</code>
      <CopyButton text={reference} label="複製紀錄代號" />
    </div>
  )
}
export function DetailLink({
  name,
  sub,
  onClick,
  tag,
}: {
  name: string
  sub?: string
  onClick: () => void
  tag?: ReactNode
}) {
  return (
    <button className="detail-link" onClick={onClick}>
      <span>
        {name}
        {sub && <small>{sub}</small>}
      </span>
      {tag}
      <ChevronRight size={16} />
    </button>
  )
}
export function ClaimRows({ items }: { items: Claim[] }) {
  const { inspect, choice } = useAtlas()
  return (
    <div className="claim-rows">
      {items.map((c) => (
        <button key={c.id} onClick={() => inspect('claim', c.id)}>
          <Code>{c.id}</Code>
          <span lang="en">{c.text}</span>
          {choice.ids.includes(c.id) ? (
            <Check size={16} aria-label="已選入我的 CV" />
          ) : (
            <ChevronRight size={16} />
          )}
        </button>
      ))}
    </div>
  )
}
export function Notes({ text = '' }: { text?: string }) {
  return (
    <div className="notes">
      {text
        .split('\n')
        .filter(Boolean)
        .map((line, i) =>
          line.startsWith('## ') ? (
            <h4 key={i}>{line.slice(3)}</h4>
          ) : line.startsWith('- ') ? (
            <p key={i} className="note-item">
              {line.slice(2)}
            </p>
          ) : (
            <p key={i}>{line}</p>
          ),
        )}
    </div>
  )
}
