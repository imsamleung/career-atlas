import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { DataError, ensure, type Doc } from './schema.ts'
import { splitMarkdown } from './reader.ts'
import { manifestName } from './format.ts'
import { sourceFolders } from './layout.ts'

export function git(root: string, ...args: string[]) {
  // Shells and Git hooks may point to a different worktree or staging area.
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_OPTIONAL_LOCKS: '0' }
  for (const key of [
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_COMMON_DIR',
    'GIT_INDEX_FILE',
    'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES',
    'GIT_NAMESPACE',
    'GIT_PREFIX',
  ])
    delete env[key]
  try {
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env,
    })
  } catch {
    throw new DataError('無法讀取本機 Git 版本，請確認歷史及指定的檔案是否齊全。')
  }
}

// Cache only immutable objects, never working copies, across reads of the same edition.
export class History {
  readonly root: string
  private readonly repository: string
  private readonly mounted: boolean
  private hasHead?: boolean
  private readonly prefixes = new Map<string, string>()
  private trees = new Map<string, string[]>()
  private files = new Map<string, string>()
  constructor(root: string) {
    this.root = resolve(root)
    // Only the conventional vault/ mount inherits its parent's history.
    // An independent vault always owns its own revisions.
    this.mounted =
      basename(this.root) === 'vault' &&
      !existsSync(join(this.root, '.git')) &&
      existsSync(join(dirname(this.root), '.git'))
    this.repository = this.mounted ? dirname(this.root) : this.root
  }
  get versioned() {
    if (this.hasHead === undefined) {
      this.hasHead = false
      if (existsSync(join(this.repository, '.git'))) {
        try {
          this.hasHead = !!git(this.repository, 'rev-parse', '--verify', 'HEAD^{commit}').trim()
        } catch {
          /* No initial commit yet. */
        }
      }
    }
    return this.hasHead
  }
  private command(...args: string[]) {
    ensure(this.versioned, '這份經歷庫沒有本機 Git 歷史，無法核對指定版本。')
    return git(this.repository, ...args)
  }
  private prefix(ref: string) {
    if (!this.prefixes.has(ref)) {
      const folders = this.command(
        'ls-tree',
        '-d',
        '--name-only',
        ref,
        '--',
        'vault',
        '01-profile',
        '02-employment',
      ).split('\n')
      ensure(
        ['vault', '01-profile', '02-employment'].some((dir) => folders.includes(dir)),
        '指定版本沒有經歷庫。',
      )
      this.prefixes.set(
        ref,
        folders.includes('vault') && !folders.includes('01-profile') && !folders.includes('02-employment')
          ? 'vault/'
          : '',
      )
    }
    return this.prefixes.get(ref)!
  }
  cleanSourceRevision() {
    const changes = this.command(
      'status',
      '--porcelain',
      '--untracked-files=all',
      '--',
      ...[manifestName, ...sourceFolders].map((p) => (this.mounted ? 'vault/' : '') + p),
    )
    ensure(!changes, '須先提交來源變更才能鎖定選材版本')
    return this.command('rev-parse', 'HEAD').trim()
  }
  previouslyUsed(code: string) {
    if (!this.versioned) return ''
    const lower = code.toLowerCase()
    const reserved = `^((code:[[:space:]]*["']?${code}|id:[[:space:]]*["']?project-${lower})["']?([[:space:]]*(#.*)?)$|(-|[|])[[:space:]]+[*][*]${code}[0-9]+[*][*])`
    const prefixes = ['vault/', '']
    const paths = prefixes.map((prefix) => `:(glob)${prefix}03-projects/*/${lower}-*.md`)
    const sources = prefixes.flatMap((prefix) => [prefix + '02-employment', prefix + '03-projects'])
    return (
      this.command('log', '--all', '-1', '--format=%h', '--', ...paths).trim() ||
      this.command(
        'log',
        '--all',
        '-1',
        '--format=%h',
        '--no-renames',
        '-G',
        reserved,
        '--',
        ...sources,
      ).trim()
    )
  }
  nextClaim(prefix: string, active: string[]) {
    ensure(/^[A-Z]+$/.test(prefix), '原句前綴無效')
    const pattern = new RegExp('^' + prefix + '([0-9]+)$')
    const numbers = active.flatMap((id) => {
      const hit = pattern.exec(id)
      return hit ? [Number(hit[1])] : []
    })
    let next = Math.max(0, ...numbers) + 1
    if (this.versioned) {
      const paths = ['02-employment', '03-projects', 'vault/02-employment', 'vault/03-projects']
      // A row deleted from the latest document still reserves its identifier.
      while (
        this.command(
          'log',
          '--all',
          '-1',
          '--format=%h',
          '--no-renames',
          '-G',
          '[*][*]' + prefix + next + '[*][*]',
          '--',
          ...paths,
        ).trim()
      ) {
        next++
        ensure(Number.isSafeInteger(next), '原句編號超出範圍')
      }
    }
    ensure(Number.isSafeInteger(next), '原句編號超出範圍')
    return prefix + next
  }
  revision(value: string) {
    ensure(/^[a-f0-9]{7,40}$/.test(value), '請使用已提交的版本號')
    return this.command('rev-parse', '--verify', value + '^{commit}').trim()
  }
  paths(ref: string) {
    if (!this.trees.has(ref)) {
      const prefix = this.prefix(ref)
      const list = this.command(
        'ls-tree',
        '-r',
        '--name-only',
        ref,
        '--',
        ...['02-employment', '03-projects', '07-positioning'].map((p) => prefix + p),
      )
      this.trees.set(
        ref,
        list
          .split('\n')
          .map((path) => path.slice(prefix.length))
          .filter((file) =>
            /^(?:02-employment|03-projects(?:\/[a-z0-9-]+)?|07-positioning)\/[a-z0-9-]+\.md$/.test(file),
          ),
      )
    }
    return this.trees.get(ref)!
  }
  file(ref: string, path: string) {
    if (ref === 'HEAD') ref = this.command('rev-parse', 'HEAD').trim()
    const object = ref + ':' + this.prefix(ref) + path
    if (!this.files.has(object)) this.files.set(object, this.command('show', object))
    return this.files.get(object)!
  }
  project(value: string, project: Doc<'project'>) {
    const ref = this.revision(value)
    const files = this.paths(ref).filter((path) => path.startsWith('03-projects/'))
    files.sort((a, b) => Number(b === project.path) - Number(a === project.path))
    for (const path of files) {
      const text = this.file(ref, path)
      const { fields } = splitMarkdown(text, path)
      if (fields.type === 'project' && fields.id === project.id) return text
    }
    throw new DataError(`${project.path} 來源版本找不到此項目 ID`)
  }
  edition(record: Doc<'cv-version'>) {
    const ref = this.revision(record.source_revision)
    let found = false
    const claims = new Set<string>()
    for (const path of this.paths(ref)) {
      const { fields, body } = splitMarkdown(this.file(ref, path), path)
      if (fields.type === 'positioning') {
        if (fields.id === record.position_id) found = true
        continue
      }
      const section = body.split(/^## CV bullets[ \t]*$/m)[1]?.split(/^## /m)[0] ?? ''
      for (const m of section.matchAll(/^(?:-|\|) \*\*([A-Z]+\d+)\*\*/gm)) claims.add(m[1])
    }
    ensure(
      found && record.bullet_ids.length && record.bullet_ids.every((id) => claims.has(id)),
      `${record.path} 歷史方向或選句與當時版本不符`,
    )
  }
}
