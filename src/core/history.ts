import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { DataError, ensure, type Doc } from './schema.ts'
import { read, splitMarkdown, table } from './reader.ts'
import { manifestName } from './format.ts'
import { includesRecord, sourceFolders } from './layout.ts'

export function git(root: string, ...args: string[]) {
  return runGit(root, args).toString('utf8')
}
function runGit(root: string, args: string[], input?: string) {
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
      input,
      maxBuffer: 32 * 1024 * 1024,
      stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'],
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
  private readonly revisions = new Map<string, string>()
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
  cleanSourceRevision(inputs: string[]) {
    const ref = this.command('rev-parse', 'HEAD').trim()
    const prefix = this.prefix(ref)
    const sources = [manifestName, ...sourceFolders].map((p) => prefix + p)
    const changes = this.command('status', '--porcelain', '--untracked-files=all', '--', ...sources)
    ensure(!changes, '須先提交來源變更才能鎖定選材版本')
    // Git status omits ignored files. Verify the complete application input
    // set and exact bytes without opening contact records or staging files.
    const register = '00-governance/decisions.md'
    const required = new Set([manifestName, ...inputs])
    if (existsSync(join(this.root, register))) required.add(register)
    const tree = this.command('ls-tree', '-r', '-z', '--name-only', ref, '--', ...sources)
      .split('\0')
      .filter(Boolean)
      .map((path) => path.slice(prefix.length))
    const tracked = new Set(
      tree.filter(
        (path) =>
          path === manifestName ||
          path === register ||
          (!path.startsWith('00-governance/') &&
            path.endsWith('.md') &&
            !path.split('/').some((s) => s.startsWith('.')) &&
            includesRecord('application', path)),
      ),
    )
    for (const path of required)
      ensure(tracked.has(path), `${path} 未收錄在來源版本，請檢查忽略規則及私隱後再決定是否提交`)
    for (const path of tracked) ensure(required.has(path), `${path} 的來源變更尚未同步，請核對工作目錄`)
    this.prefetch([...required].map((path) => ({ ref, path })))
    for (const path of required)
      ensure(
        this.file(ref, path) === read(this.root, path),
        `${path} 與來源版本不同，請核對未提交內容及換行格式`,
      )
    return ref
  }
  previouslyUsed(code: string) {
    if (!this.versioned) return ''
    const lower = code.toLowerCase()
    const reserved = `^[[:space:]]*((code:[[:space:]]*["']?${code}|id:[[:space:]]*["']?project-${lower})["']?([[:space:]]*(#.*)?)$|(-|[|])[[:space:]]*[*][*]${code}[0-9]+[*][*])`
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
  editionNames(prefix: string) {
    const paths = ['08-cv/', 'vault/08-cv/'].map((folder) => ':(glob)' + folder + prefix + '-v*.md')
    const history = this.command('log', '--all', '--format=', '--name-only', '-z', '--', ...paths)
    return history
      .split('\0')
      .filter(Boolean)
      .map((file) => basename(file))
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
    if (!this.revisions.has(value))
      this.revisions.set(value, this.command('rev-parse', '--verify', value + '^{commit}').trim())
    return this.revisions.get(value)!
  }
  head() {
    return this.command('rev-parse', '--verify', 'HEAD^{commit}').trim()
  }
  // Batch only immutable, explicitly selected blobs for this Library. Byte
  // lengths are from Git, so non-ASCII text and embedded newlines are safe.
  prefetch(files: { ref: string; path: string }[]) {
    const objects = [
      ...new Set(
        files.map(({ ref, path }) => {
          ensure(/^[0-9a-f]{40}$/.test(ref) && !/[\r\n\0]/.test(path), '無效歷史檔案')
          return ref + ':' + this.prefix(ref) + path
        }),
      ),
    ].filter((key) => !this.files.has(key))
    if (!objects.length) return
    const result = runGit(this.repository, ['cat-file', '--batch'], objects.join('\n') + '\n')
    let offset = 0
    for (const key of objects) {
      const end = result.indexOf(10, offset)
      ensure(end >= 0, 'Git 批次讀取不完整')
      const header = result.toString('utf8', offset, end)
      offset = end + 1
      if (header.endsWith(' missing')) continue
      const row = /^[0-9a-f]+ blob (\d+)$/.exec(header)
      ensure(row && result[offset + Number(row[1])] === 10, 'Git 來源並非完整檔案')
      const size = Number(row[1])
      this.files.set(key, result.toString('utf8', offset, offset + size))
      offset += size + 1
    }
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
    if (ref === 'HEAD') ref = this.head()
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
    const first = this.command(
      'log',
      '--reverse',
      '--no-renames',
      '--diff-filter=A',
      '--format=%H',
      'HEAD',
      '--',
      record.path,
      'vault/' + record.path,
    ).split('\n')[0]
    if (first) {
      const saved = splitMarkdown(this.file(first, record.path), record.path).fields
      const locked = ['id', 'position_id', 'selected_on', 'source_revision', 'format', 'bullet_ids'] as const
      ensure(
        locked.every((key) => JSON.stringify(record[key]) === JSON.stringify(saved[key])),
        `${record.path} 已提交的歷史選材不可改寫，請另建版本`,
      )
    }
    let found = false
    const claims = new Set<string>()
    const paths = this.paths(ref)
    this.prefetch(paths.map((path) => ({ ref, path })))
    for (const path of paths) {
      const { fields, body } = splitMarkdown(this.file(ref, path), path)
      if (fields.type === 'positioning') {
        if (fields.id === record.position_id) found = true
        continue
      }
      const section = body.split(/^## CV bullets[ \t]*$/m)[1]?.split(/^## /m)[0] ?? ''
      const rows = /^\s*\|/m.test(section)
        ? table({ path, body }, 'CV bullets').map(([label]) => label)
        : [...section.matchAll(/^[ \t]*-[ \t]+(\*\*[A-Z]+\d+\*\*)/gm)].map((m) => m[1])
      for (const label of rows) {
        const id = /^\*\*([A-Z]+\d+)\*\*$/.exec(label)?.[1]
        ensure(id && !claims.has(id), `${path} 歷史原句代號無效或重複，請核對版本`)
        claims.add(id)
      }
    }
    ensure(
      found && record.bullet_ids.length && record.bullet_ids.every((id) => claims.has(id)),
      `${record.path} 歷史方向或選句與當時版本不符`,
    )
  }
}
