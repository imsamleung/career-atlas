import { selectVault, chooseVault, locationLabel } from './paths.ts'
import { createVault } from './core/setup.ts'
import { standard, readVault } from './core/format.ts'
import { Library } from './core/library.ts'
import { DataError, ensure, report } from './core/schema.ts'
import { requireValid } from './core/checks.ts'
import { compose, markdown, SelectionError } from './shared/compose.ts'
import { resumeData } from './core/selection.ts'
import { find, preview, timeline } from './core/search.ts'
import { approvalIssue, preloadApprovals, release, siteBundle } from './core/disclosure.ts'
import { manifest, newProject, saveIndex } from './core/writing.ts'

const help = `Career Atlas · 本機私人資料庫

npm run init -- ../career-vault "Your name"            在新目錄建立個人經歷庫並選用
npm run use -- <目錄>                                  選擇現有經歷庫，本機記住路徑
npm run -s career -- where                             核對目前經歷庫、路徑和時區
npm run -s career -- schema                            輸出 v1 格式的 JSON Schema
npm run demo                                           試用虛構資料，結束後清除
npm start                                              開啟管理介面
npm run check                                          核對來源、選材、網站公開批准、索引及連結
npm run index                                          更新 INDEX.md
npm run sqlite                                         重建本機 SQLite 查詢檔
npm run -s career -- find <代號或關鍵字>               按項目代號、原句或技能查詢
npm run -s career -- timeline                          任職與項目
npm run -s career -- preview <方向>                    對照首選、增補及備選
npm run -s career -- cv <方向> [原句代號…]             完整任職紀錄
npm run -s career -- resume <方向> [原句代號…]         精簡履歷
npm run -s career -- site [slug]                       私人清單或單一已批准案例
npm run -s career -- site --bundle                     已批准匿名案例的網站 JSON
npm run -s career -- new-project <職位ID> <代號> <用途>  建立私人草稿

cv 及 resume 可加 --json 或 --manifest。自訂選句取代預設清單。
--manifest 另需 Git 已提交全部求職來源。網站案例須完成獨立審批及提交。
可用 CAREER_VAULT 絕對路徑臨時覆蓋本機選擇。init 可在姓名後附加時區。
指令從 Career Atlas 目錄執行。選材方向與職位 ID 見所選經歷庫的 INDEX.md。`

async function run(root: string, args: string[]) {
  const [cmd, ...rest] = args
  if (cmd === 'where' && !rest.length) return [locationLabel(root), root, readVault(root).timezone].join('\n')
  if (cmd === 'sqlite' && rest.length <= 1) {
    const { exportSqlite } = await import('./storage/sqlite.ts')
    return exportSqlite(root, rest[0])
  }
  if (cmd === 'check' && !rest.length) return requireValid(new Library(root))
  if (cmd === 'index' && !rest.length) {
    saveIndex(new Library(root))
    return '已重建經歷索引 · ' + locationLabel(root) + ' · INDEX.md'
  }
  if (cmd === 'new-project' && rest.length === 3) {
    const path = newProject(new Library(root), rest[0], rest[1], rest[2])
    return `已在 ${locationLabel(root)} 建立私人草稿 ${path}。完成後執行 npm run index 和 npm run check。`
  }
  if (cmd === 'timeline' && !rest.length) return timeline(new Library(root, 'work'))
  if (cmd === 'preview' && rest.length === 1) return preview(new Library(root, 'browse'), rest[0])
  if (cmd === 'find') {
    const db = new Library(root, 'browse')
    if (db.siteIssue) console.error('網站案例暫未列入搜尋 · ' + db.siteIssue)
    return find(db, rest.join(' '))
  }
  if ((cmd === 'cv' || cmd === 'resume') && rest.length) {
    const flags = rest.filter((arg) => arg.startsWith('--'))
    const [key, ...ids] = rest.filter((arg) => !arg.startsWith('--'))
    ensure(flags.length <= 1 && flags.every((f) => f === '--json' || f === '--manifest'), help)
    const db = new Library(root, 'application')
    const result = compose(resumeData(db), cmd, key, ids.length ? ids : undefined)
    for (const warning of result.warnings) console.error('私人草稿 · ' + warning)
    if (flags[0] === '--manifest') {
      const saved = manifest(db, key, cmd, result.ids)
      console.error('建議檔名　' + saved.path)
      return saved.text
    }
    return flags[0] === '--json' ? JSON.stringify(result.packet, null, 2) : markdown(result.packet)
  }
  if (cmd === 'site' && rest.length <= 1) {
    const db = new Library(root, 'site')
    if (rest[0] === '--bundle') return JSON.stringify(siteBundle(db), null, 2)
    if (rest.length) return JSON.stringify(release(db, rest[0]), null, 2)
    const head = preloadApprovals(db)
    return [
      '網站案例 · 私人審閱清單',
      ...db.of('website-project').map((p) => {
        const row = [p.slug, p.visibility, p.path]
        if (p.visibility === 'public') {
          const issue = approvalIssue(db, p, head)
          row.push(issue ? '暫停匯出 · ' + issue : '可匯出')
        }
        return row.join(' · ')
      }),
    ].join('\n')
  }
  throw new DataError(help)
}

async function main(args: string[]) {
  const [cmd, ...rest] = args
  if (!cmd || ['help', '--help', '-h'].includes(cmd)) return help
  if (cmd === 'schema' && !rest.length) return JSON.stringify(standard(), null, 2)
  if (cmd === 'init') {
    ensure(
      rest.length === 2 || rest.length === 3,
      '用法 · npm run init -- ../career-vault "Your name" [時區]',
    )
    ensure(process.env.CAREER_VAULT === undefined, '請先取消 CAREER_VAULT，再建立及選擇新經歷庫。')
    const root = createVault(rest[0], rest[1], rest[2])
    try {
      chooseVault(root)
    } catch {
      throw new DataError('新經歷庫已建立，但未能儲存選擇。請用 npm run use 指定新目錄。')
    }
    return '已建立及選擇 ' + locationLabel(root) + '。執行 npm start 開始新增紀錄。'
  }
  if (cmd === 'use') {
    ensure(rest.length === 1, '用法 · npm run use -- <經歷庫目錄>')
    return '已選擇 ' + locationLabel(chooseVault(rest[0])) + '。如服務已啟動，請重新啟動。'
  }
  return run(selectVault(), args)
}
try {
  const value = await main(process.argv.slice(2))
  process.stdout.write(value.trimEnd() + '\n')
} catch (error) {
  console.error(error instanceof SelectionError ? error.message : report(error))
  process.exitCode = 1
}
