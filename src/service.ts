import { atlasVersion } from './version.ts'
import { randomUUID } from 'node:crypto'
import { planMerge } from './core/exchange.ts'
import { caseProof, invalidApprovals } from './core/disclosure.ts'
import { prepareEdit } from './core/edit.ts'
import { prepare } from './core/intake.ts'
import { Library } from './core/library.ts'
import { ensure, envelope, line } from './core/schema.ts'
import { resumeData } from './core/selection.ts'
import { compose, markdown } from './shared/compose.ts'
import { cvPositions, type CvScope, type Format, type SavedEdition } from './shared/model.ts'
import { ready, type State, type Workspace } from './storage/workspace.ts'

export function checkStamp(state: State, stamp: string) {
  ensure(state.stamp === stamp, '資料已更新，請重新載入後核對。')
}
export function initialize(store: Workspace, stamp: string, name: string, timezone: string) {
  return store.change(stamp, (state) => {
    ensure(!state.library, '已有工作區，請重新載入。')
    const next = new Library({
      ...envelope,
      profile: { name: name.trim(), timezone, status: 'user-confirmed' },
    })
    return { kind: 'records', next, result: { created: true } }
  })
}

function warnApprovals(state: State, next: Library, summary: string[]) {
  const revoked = invalidApprovals(next, state.approvals)
  if (revoked.length) summary.push('以下網站案例的批准會撤回，需重新審批 · ' + revoked.join('、'))
}
export function importPreview(state: State, stamp: string, document: unknown) {
  checkStamp(state, stamp)
  const { candidate, preview } = planMerge(state.library, stamp, document)
  if (candidate) warnApprovals(state, candidate, preview.warnings)
  return preview
}
export function importApply(store: Workspace, stamp: string, document: unknown, digest: string) {
  return store.change(stamp, (state) => {
    const { preview, candidate } = planMerge(state.library, stamp, document)
    ensure(candidate && !preview.conflicts, '遇到衝突，整批未寫入。請先調整來源資料。')
    ensure(preview.digest === digest, '資料與預覽不符，請重新核對。')
    const next = !preview.added && state.library ? state.library : candidate
    return { kind: 'records', next, result: { added: preview.added, identical: preview.identical } }
  })
}
type Action = 'edit' | 'entry'
function prepareAction(
  state: State,
  kind: Action,
  entry: unknown,
): ReturnType<typeof prepare> | ReturnType<typeof prepareEdit> {
  const lib = ready(state)
  return kind === 'entry' ? prepare(lib, state.stamp, entry) : prepareEdit(lib, state.stamp, entry)
}
export function recordPreview(state: State, stamp: string, kind: Action, entry: unknown) {
  checkStamp(state, stamp)
  const { candidate, preview } = prepareAction(state, kind, entry)
  warnApprovals(state, candidate, preview.summary)
  return preview
}
export function recordSave(store: Workspace, stamp: string, kind: Action, entry: unknown, digest: string) {
  return store.change(stamp, (state) => {
    const { candidate, preview } = prepareAction(state, kind, entry)
    ensure(digest === preview.digest, '資料與預覽不符，請重新核對。')
    const result = 'id' in preview ? { id: preview.id, claimId: preview.claimId } : { updated: true }
    return { kind: 'records', next: candidate, result }
  })
}

export function versionFile(version: SavedEdition) {
  return {
    filename: version.key + '-' + version.format + '-' + version.id.slice(0, 8) + '.json',
    text: JSON.stringify({ format: 'career-atlas-edition', version: 1, edition: version }, null, 2) + '\n',
  }
}
export function saveVersion(
  store: Workspace,
  stamp: string,
  key: string,
  format: Format,
  ids?: string[],
  scope?: CvScope,
  label?: string,
) {
  const id = store.change(stamp, (state) => {
    const db = ready(state)
    const data = resumeData(db)
    const result = compose(data, format, key, ids, scope)
    if (label !== undefined) ensure(line.max(100).safeParse(label).success, '請核對版本名稱。')
    const version: SavedEdition = {
      engine: atlasVersion,
      id: randomUUID(),
      title: label ?? cvPositions(data).find((p) => p.key === key)!.title,
      key,
      format,
      created: new Date().toISOString(),
      count: result.ids.length,
      ids: result.ids,
      packet: result.packet,
      source: state.stamp,
    }
    return { kind: 'edition', version, result: version.id }
  })
  return versionFile(store.version(id))
}
export function application(
  store: Workspace,
  input: {
    output: 'json' | 'markdown' | 'version'
    format: Format
    key: string
    ids: string[]
    stamp: string
    scope?: CvScope
    label?: string
  },
) {
  const { output, key, format, ids, stamp, scope, label } = input
  if (output === 'version') return saveVersion(store, stamp, key, format, ids, scope, label)
  const state = store.read()
  checkStamp(state, stamp)
  const { packet } = compose(resumeData(ready(state)), format, key, ids, scope)
  return {
    filename: key + '-' + format + (output === 'json' ? '.json' : '.md'),
    text: output === 'json' ? JSON.stringify(packet, null, 2) + '\n' : markdown(packet),
  }
}

export function reviewCase(state: State, stamp: string, id: string) {
  checkStamp(state, stamp)
  return caseProof(ready(state), id)
}
export function setApproval(store: Workspace, stamp: string, id: string, digest: string | null) {
  return store.change(stamp, (state) => {
    const proof = caseProof(ready(state), id)
    if (digest) ensure(proof.eligible && proof.digest === digest, '尚未核對或內容已變更，無法批准。')
    else
      ensure(
        state.approvals.some((row) => row.id === id),
        '此案例尚未批准。',
      )
    const approval = digest ? { id, digest, approved: new Date().toISOString() } : null
    return { kind: 'approval', id, approval, result: { approved: !!approval } }
  })
}
