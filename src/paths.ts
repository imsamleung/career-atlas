import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { ensure, DataError } from './core/schema.ts'
import { readVault, manifestName } from './core/format.ts'

export const appRoot = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '')
export const dashboardDist = join(appRoot, 'dashboard', 'dist')
const local = join(appRoot, '.local')
const selection = join(local, 'active.json')

export function within(parent: string, path: string) {
  const part = relative(parent, path)
  return part !== '..' && !part.startsWith('..' + sep) && !isAbsolute(part)
}
export function separate(root: string) {
  ensure(!within(appRoot, root) && !within(root, appRoot), '請把經歷庫放在 Career Atlas 程式目錄以外。')
  for (let parent = dirname(root); parent !== dirname(parent); parent = dirname(parent)) {
    ensure(!existsSync(join(parent, manifestName)), '經歷庫不可建立在另一個經歷庫內，請選用獨立目錄。')
  }
}
function activeVault() {
  const directory = lstatSync(local, { throwIfNoEntry: false })
  ensure(!directory || directory.isDirectory(), '本機設定目錄不可使用符號連結。')
  const file = lstatSync(selection, { throwIfNoEntry: false })
  ensure(
    file,
    '尚未選擇經歷庫。執行 npm run init -- ../career-vault "Your name"、npm run use -- <目錄> 或 npm run demo。',
  )
  ensure(file.isFile(), '本機設定必須為普通檔案。')
  try {
    const value = JSON.parse(readFileSync(selection, 'utf8'))
    if (typeof value.root === 'string' && typeof value.id === 'string')
      return { root: value.root as string, id: value.id as string }
  } catch {
    /* Never echo a private file path or an invalid selection. */
  }
  throw new DataError('本機設定有誤，請重新執行 npm run use -- <目錄>。')
}

// Explicit environment override or this installation's selection. No directory guessing.
export function selectVault(location: string | undefined = process.env.CAREER_VAULT) {
  const selected = location === undefined ? activeVault() : { root: location, id: undefined }
  ensure(isAbsolute(selected.root), 'CAREER_VAULT 請使用經歷庫的完整絕對路徑。')
  ensure(existsSync(selected.root), '找不到經歷庫。請重新選擇路徑或檢查 CAREER_VAULT。')
  const root = realpathSync(selected.root)
  separate(root)
  const vault = readVault(root)
  ensure(
    selected.id === undefined || selected.id === vault.id,
    '目前路徑的經歷庫 ID 已變更。請先核對並重新選擇。',
  )
  return root
}

export function chooseVault(path: string) {
  ensure(path.trim(), '請指定經歷庫目錄')
  ensure(process.env.CAREER_VAULT === undefined, 'CAREER_VAULT 會覆蓋本機選擇。請先取消這個環境變數。')
  const root = selectVault(resolve(path))
  const vault = readVault(root)
  if (!existsSync(local)) mkdirSync(local, { mode: 0o700 })
  ensure(lstatSync(local).isDirectory(), '本機設定目錄不可使用符號連結。')
  const previous = lstatSync(selection, { throwIfNoEntry: false })
  ensure(!previous || previous.isFile(), '本機設定必須為普通檔案。')
  const temp = join(local, randomUUID() + '.tmp')
  writeFileSync(temp, JSON.stringify({ root, id: vault.id }) + '\n', { flag: 'wx', mode: 0o600 })
  try {
    renameSync(temp, selection)
  } catch (error) {
    unlinkSync(temp)
    throw error
  }
  return root
}

export function locationLabel(root: string) {
  const vault = readVault(root)
  return `Career Vault v${vault.version} · ${vault.id.slice(0, 8)}`
}
export function newVaultPath(input: string) {
  ensure(input.trim(), '請指定新經歷庫的目錄。')
  const path = resolve(input)
  ensure(!lstatSync(path, { throwIfNoEntry: false }), '目標已存在，保留原有檔案。請指定一個新目錄。')
  ensure(existsSync(dirname(path)), '上層目錄不存在。')
  const parent = realpathSync(dirname(path))
  const root = join(parent, relative(dirname(path), path))
  separate(root)
  return root
}
