import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ensure } from './core/schema.ts'

export const appRoot = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '')
export const dashboardDist = join(appRoot, 'dashboard', 'dist')
export function within(parent: string, path: string) {
  const part = relative(parent, path)
  return part !== '..' && !part.startsWith('..' + sep) && !isAbsolute(part)
}
export function atlasHome() {
  const parent =
    process.platform === 'darwin'
      ? join(homedir(), 'Library', 'Application Support')
      : process.platform === 'win32'
        ? process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
        : process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share')
  const path = process.env.ATLAS_HOME ?? join(parent, 'Career Atlas')
  ensure(isAbsolute(path), 'ATLAS_HOME 必須是絕對路徑。')
  return resolve(path)
}
