import { readFileSync, readSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { atlasHome, appRoot } from './paths.ts'
import { Library } from './core/library.ts'
import { DataError, ensure, report, exchangeSpec, profileSchema } from './core/schema.ts'
import { checks, requireValid } from './core/checks.ts'
import { compose, markdown, SelectionError } from './shared/compose.ts'
import { resumeData } from './core/selection.ts'
import { find, preview, timeline } from './core/search.ts'
import { release, siteBundle } from './core/disclosure.ts'
import { decode, planMerge } from './core/exchange.ts'
import { maxExchangeBytes } from './shared/transfer.ts'
import { Workspace, ready } from './storage/workspace.ts'
import { backup, restore } from './storage/backup.ts'
import { exportSqlite } from './storage/sqlite.ts'
import { importApply, importPreview, initialize, saveVersion } from './service.ts'

const help = `Career Atlas · 個人工作區

npm start                                       開啟本機介面
npm run demo                                    試用虛構資料，結束後清除
npm run init -- "姓名" [時區]                    建立空白工作區
npm run check                                   檢查資料和選材
npm run sqlite                                  重建私人查詢副本

npm run -s career -- <指令>
  where                                         本機資料目錄
  schema | example                              Atlas JSON v1 格式或範例
  validate <檔案> [--against <完整資料檔>]       獨立驗證，不存取工作區
  import <檔案>                                 預覽新增、相同、衝突及警告
  import <檔案> --confirm <預覽的 digest>        確認合併，保留現有紀錄
  export                                        匯出未加密的私人 Atlas JSON
  backup                                        建立含已保存履歷版本的本機備份
  restore <備份檔> <新目錄絕對路徑>              還原到新工作區，所有案例須重新批准
  find <代號或關鍵字>                            查詢素材
  timeline                                      任職與項目
  preview <方向>                                對照首選、增補及備選
  cv | resume <方向> [原句代號…] [--json|--save] 完整 CV 或精簡履歷，可保存私人版本
  site [案例代號|--bundle]                      私人清單或已批准的匿名案例

validate 或 import 的檔案可填 - 從標準輸入讀取 Atlas JSON v1。
可用 ATLAS_HOME 指定程式外的獨立絕對路徑。所有外部來源須先轉成 Atlas JSON v1。`

function document(file: string) {
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true })
    if (file === '-') {
      const input = Buffer.alloc(maxExchangeBytes + 1)
      let used = 0
      while (used <= maxExchangeBytes) {
        const count = readSync(0, input, used, Math.min(65536, input.length - used), null)
        if (!count) break
        used += count
      }
      ensure(used <= maxExchangeBytes, '標準輸入請勿超過 8 MiB。')
      return decode(utf8.decode(input.subarray(0, used)))
    }
    const stat = statSync(file)
    ensure(stat.isFile() && stat.size <= maxExchangeBytes, '請指定不超過 8 MiB 的 UTF-8 JSON 檔案。')
    return decode(utf8.decode(readFileSync(file)))
  } catch (error) {
    if (error instanceof DataError) throw error
    throw new DataError('無法讀取檔案，請檢查路徑和 UTF-8 編碼。')
  }
}
const json = (obj: unknown) => JSON.stringify(obj, null, 2)
function run(cmd: string, rest: string[], store: Workspace) {
  const state = store.read()
  if (cmd === 'init' && (rest.length === 1 || rest.length === 2)) {
    const zone = rest[1] ?? Intl.DateTimeFormat().resolvedOptions().timeZone
    ensure(
      profileSchema.safeParse({ name: rest[0].trim(), timezone: zone }).success,
      '請核對顯示名稱和時區。',
    )
    initialize(store, state.stamp, rest[0], zone)
    return '已建立本機工作區。執行 npm start 開始新增任職。'
  }
  if (cmd === 'import' && (rest.length === 1 || (rest.length === 3 && rest[1] === '--confirm'))) {
    const data = document(rest[0])
    if (rest.length === 1) {
      const result = importPreview(state, state.stamp, data)
      if (result.conflicts) process.exitCode = 1
      return json(result)
    }
    return json(importApply(store, state.stamp, data, rest[2]))
  }
  const db = ready(state)
  if (cmd === 'export' && !rest.length) return JSON.stringify(db.data)
  if (cmd === 'backup' && !rest.length) return json(backup(store, state.stamp))
  if (cmd === 'sqlite' && !rest.length) return exportSqlite(store)
  if (cmd === 'check' && !rest.length) {
    const sites = siteBundle(db, state.approvals)
    return (
      requireValid(db) +
      ' · ' +
      sites.projects.length +
      ' 個已批准案例 · ' +
      store.versions().length +
      ' 份已保存版本'
    )
  }
  if (cmd === 'timeline' && !rest.length) return timeline(db)
  if (cmd === 'preview' && rest.length === 1) return preview(db, rest[0])
  if (cmd === 'find') return find(db, rest.join(' '))
  if ((cmd === 'cv' || cmd === 'resume') && rest.length) {
    const flags = rest.filter((arg) => arg.startsWith('--'))
    const [key, ...ids] = rest.filter((arg) => !arg.startsWith('--'))
    ensure(key && flags.length <= 1 && flags.every((f) => f === '--json' || f === '--save'), help)
    const result = compose(resumeData(db), cmd, key, ids.length ? ids : undefined)
    for (const warning of result.warnings) console.error('私人草稿 · ' + warning)
    if (flags[0] === '--save') return saveVersion(store, state.stamp, key, cmd, result.ids).text
    return flags[0] === '--json' ? json(result.packet) : markdown(result.packet)
  }
  if (cmd === 'site' && rest.length <= 1) {
    if (rest[0] === '--bundle') return json(siteBundle(db, state.approvals))
    if (rest.length) return json(release(db, state.approvals, rest[0]))
    siteBundle(db, state.approvals)
    return [
      '網站案例 · 私人審閱清單',
      ...db.data.cases.map(
        (p) => p.id + ' · ' + (state.approvals.some((a) => a.id === p.id) ? '已批准' : '私人草稿'),
      ),
    ].join('\n')
  }
  throw new DataError(help)
}

function main([cmd, ...rest]: string[]) {
  if (!cmd || ['help', '--help', '-h'].includes(cmd)) return help
  if (cmd === 'schema' && !rest.length) return json(exchangeSpec())
  if (cmd === 'example' && !rest.length) return json(document(join(appRoot, 'examples', 'first.atlas.json')))
  if (cmd === 'where' && !rest.length) return atlasHome()
  if (cmd === 'validate' && (rest.length === 1 || (rest.length === 3 && rest[1] === '--against'))) {
    const base = rest.length === 3 ? new Library(document(rest[2])) : null
    const { candidate, preview } = planMerge(base, 'offline', document(rest[0]))
    if (!candidate) process.exitCode = 1
    return json({
      valid: !!candidate,
      groups: preview.groups,
      warnings: preview.warnings,
      checks: candidate ? checks(candidate).health : [],
    })
  }
  if (cmd === 'restore' && rest.length === 2) return json(restore(rest[0], rest[1]))
  ensure(
    [
      'init',
      'import',
      'export',
      'backup',
      'sqlite',
      'check',
      'timeline',
      'preview',
      'find',
      'cv',
      'resume',
      'site',
    ].includes(cmd),
    help,
  )
  const store = new Workspace(atlasHome())
  try {
    return run(cmd, rest, store)
  } finally {
    store.close()
  }
}
try {
  process.stdout.write(main(process.argv.slice(2)).trimEnd() + '\n')
} catch (error) {
  console.error(error instanceof SelectionError ? error.message : report(error))
  process.exitCode = 1
}
