import { chmodSync, linkSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { appRoot, within } from '../paths.ts'
import { DataError, ensure } from '../core/schema.ts'
import { fingerprint } from '../core/fingerprint.ts'
import { Workspace, readRecovery, ready } from './workspace.ts'

// VACUUM INTO takes one consistent SQLite snapshot, including saved editions.
// Staging is private. Hard-link publication never replaces an existing file.
export function backup(store: Workspace, stamp: string) {
  const state = store.read()
  ready(state)
  ensure(state.stamp === stamp, '資料已更新，請重新載入後再備份。')
  ensure(store.directory, '暫存示範不能建立本機備份。')
  const dir = join(store.directory, 'backups')
  if (!lstatSync(dir, { throwIfNoEntry: false })) mkdirSync(dir, { mode: 0o700 })
  ensure(lstatSync(dir).isDirectory(), '備份目錄不可使用符號連結。')
  const stage = mkdtempSync(join(dir, '.atlas-'))
  try {
    const file = join(stage, 'snapshot.sqlite')
    store.copyTo(file)
    chmodSync(file, 0o600)
    const copy = readRecovery(file)
    ensure(copy.stamp === stamp, '備份期間資料已變更，請重新載入後重試。')
    const time = new Date().toISOString().replaceAll(':', '-')
    const path = join(dir, `atlas-${time}-${randomUUID().slice(0, 8)}.sqlite`)
    linkSync(file, path)
    return { path, versions: copy.versions.length }
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}

// Local maintenance only. Never accept a SQLite file over HTTP or merge a
// backup into a running workspace. Recreate known tables and start with new
// identity and no publishing permissions, even when restoring the same owner.
export function restore(source: string, destination: string) {
  const input = lstatSync(source, { throwIfNoEntry: false })
  ensure(input?.isFile(), '請選擇親自建立的本機備份檔案。')
  ensure(
    isAbsolute(destination) && !within(appRoot, resolve(destination)),
    '請指定程式目錄以外的新工作區絕對路徑。',
  )
  ensure(!lstatSync(destination, { throwIfNoEntry: false }), '目標已存在，請指定尚未使用的新目錄。')
  const parent = realpathSync(dirname(destination))
  ensure(!within(realpathSync(appRoot), parent), '還原目錄不可位於程式內。')
  let copy
  try {
    copy = readRecovery(source)
  } catch (error) {
    if (error instanceof DataError) throw error
    throw new DataError('無法讀取這份備份，請檢查檔案完整性和格式。')
  }
  const stage = mkdtempSync(join(parent, '.atlas-restore-'))
  try {
    const store = new Workspace(stage)
    try {
      store.restoreSnapshot(copy.library, copy.versions)
    } finally {
      store.close()
    }
    const restored = readRecovery(join(stage, 'workspace.sqlite'))
    ensure(
      fingerprint([restored.library.data, restored.versions]) ===
        fingerprint([copy.library.data, copy.versions]),
      '還原後的資料核對失敗。',
    )
    mkdirSync(destination, { mode: 0o700 })
    // Publish the marker first so an interrupted restore cannot look empty.
    for (const file of ['workspace.id', 'workspace.sqlite'])
      linkSync(join(stage, file), join(destination, file))
    return { path: destination, versions: copy.versions.length }
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}
