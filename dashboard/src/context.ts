import type { Entry } from '../../src/core/intake.ts'
import type { Choice } from './choices.ts'
export type IntakeKind = Entry['kind']
import { createContext, useContext } from 'react'
import {
  BookOpenCheck,
  BriefcaseBusiness,
  CalendarRange,
  FileText,
  FilePlus2,
  Database,
  Globe,
  LayoutDashboard,
  ShieldCheck,
  Workflow,
} from 'lucide-react'
import {
  engagements,
  type Claim,
  type Format,
  type Position,
  type Snapshot,
  type Job,
} from '../../src/shared/model.ts'

export const pages = {
  overview: { name: '總覽', icon: LayoutDashboard, group: '資料庫' },
  timeline: { name: '任職時間線', icon: CalendarRange, group: '資料庫' },
  projects: { name: '工作項目', icon: BriefcaseBusiness, group: '資料庫' },
  skills: { name: '技能矩陣', icon: Workflow, group: '資料庫' },
  evidence: { name: '成果與證據', icon: BookOpenCheck, group: '資料庫' },
  builder: { name: '履歷編輯器', icon: FileText, group: '選材與展示' },
  portfolio: { name: '網站案例', icon: Globe, group: '選材與展示' },
  capture: { name: '新增紀錄', icon: FilePlus2, group: '維護' },
  settings: { name: '資料管理', icon: Database, group: '維護' },
  quality: { name: '資料檢查', icon: ShieldCheck, group: '維護' },
}
export type Page = keyof typeof pages
export type PanelType =
  'project' | 'job' | 'skill' | 'claim' | 'evidence' | 'notes' | 'website' | 'search' | 'source'
export type Panel = { type: PanelType; id: string }
interface Atlas {
  data: Snapshot
  go: (page: Page) => void
  inspect: (type: PanelType, id?: string) => void
  builder: (key?: string, all?: boolean) => void
  capture: (kind: IntakeKind, ids?: string[]) => void
  choice: Choice
  stale: string
  pauseOutput: (reason: string) => void
  setChoice: (next: Choice) => void
  selectVersion: (key: string, format: Format, reset?: boolean) => void
  toast: (message: string) => void
  refresh: () => Promise<boolean>
  reload: () => void
  busy: boolean
}
export const AtlasContext = createContext<Atlas | null>(null)
export function useAtlas() {
  const ctx = useContext(AtlasContext)
  if (!ctx) throw new Error('未載入資料庫')
  return ctx
}
export function canUseInPosition(claim: Claim) {
  return !!claim.roleId && !claim.blocked
}
export function nextResumeStep(data: Snapshot) {
  if (!data.jobs.length) return 'job'
  if (!data.claims.some(canUseInPosition)) return 'claim'
  return 'position'
}
export const exampleSentence = 'Coordinated weekend reading groups for local families.'
export const resumeSteps = {
  job: { title: '任職', tip: '先記下最近一份工作的僱主、職銜和月份。可在同一頁用英文寫下第一項成果。' },
  claim: {
    title: '履歷原句',
    tip: '已有任職。選擇你做過的工作，寫一句能直接放進履歷的英文，說明你為誰做了甚麼。',
  },
  position: {
    title: '求職方向',
    tip: '已有可用原句。填寫想申請的職位，將至少一句相關成果設為「首選」，就可以預覽履歷。',
  },
}
export function personBadge(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0])
    .join('')
    .toUpperCase()
}
export function compactTitle(p: Position, positions: Position[]) {
  const normalize = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
  return positions.some((other) => other.key !== p.key && normalize(other.title) === normalize(p.title))
    ? p.title + ' · ' + p.key
    : p.title
}
export function companyIndex(data: Snapshot, id: string) {
  return [...new Set(data.jobs.map((j) => j.employerId))].indexOf(id)
}
export function roleTitle(job: Job) {
  for (const [en, local] of Object.values(engagements)) {
    const suffix = ' (' + en + ')'
    if (job.title.endsWith(suffix)) return job.title.slice(0, -suffix.length) + ' · ' + local
  }
  return job.title
}
export function projectOrder(data: Snapshot) {
  const rank = (roles: string[]) => data.jobs.findIndex((j) => roles.includes(j.id))
  return [...data.projects].sort(
    (a, b) =>
      rank(a.roleIds) - rank(b.roleIds) ||
      Number(b.delivery === 'in-development') - Number(a.delivery === 'in-development') ||
      a.code.localeCompare(b.code),
  )
}
export function claimById(data: Snapshot, id: string) {
  return data.claims.find((c) => c.id === id)!
}
export function conflict(claim: Claim, choice: Choice) {
  return claim.exclusive.filter((id) => choice.ids.includes(id))
}
export function includes(query: string, ...values: (string | null | undefined)[]) {
  const normalized = values.filter(Boolean).join(' ').normalize('NFKC').toLowerCase()
  return query
    .trim()
    .normalize('NFKC')
    .toLowerCase()
    .split(/\s+/)
    .every((word) => normalized.includes(word))
}
export function fileText(name: string, text: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: name.endsWith('.json') ? 'application/json' : 'text/markdown;charset=utf-8' }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
export class RequestError extends Error {}
export async function request<T>(url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const prefix = window.location.search === '?demo' ? '/api/demo/' : '/api/'
  const response = await fetch(prefix + url, {
    signal,
    method: body ? 'POST' : 'GET',
    headers: { 'X-Career-Client': 'dashboard', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  })
  const payload = await response.json()
  if (!response.ok) throw new RequestError(payload.error || '操作未完成')
  return payload as T
}
