import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseDocument } from 'yaml'
import { z } from 'zod'
import { ensure, DataError, recordSchema, slug } from './schema.ts'
import { folders, vaultFolders } from './layout.ts'

export const manifestName = 'career-vault.yml'
export const formatVersion = 1
export const vaultSchema = z.strictObject({
  version: z.literal(formatVersion),
  id: z.uuid(),
  timezone: z
    .string()
    .min(1)
    .max(100)
    .refine((zone) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: zone })
        return true
      } catch {
        return false
      }
    }),
  default_position: z.string().regex(slug).nullable().optional(),
})
export type Vault = z.infer<typeof vaultSchema>

export function readVault(root: string): Vault {
  const path = join(root, manifestName)
  ensure(
    lstatSync(path, { throwIfNoEntry: false })?.isFile(),
    '找不到 career-vault.yml。請選擇經歷庫根目錄或使用 npm run init。',
  )
  let fields: unknown
  try {
    const parsed = parseDocument(readFileSync(path, 'utf8'), {
      uniqueKeys: true,
      prettyErrors: false,
      logLevel: 'silent',
    })
    if (parsed.errors.length || parsed.warnings.length) throw new Error()
    fields = parsed.toJS({ maxAliasCount: 0 })
  } catch {
    throw new DataError('career-vault.yml 格式錯誤，請核對 YAML 格式、重複欄位或別名。')
  }
  ensure(
    fields && typeof fields === 'object' && 'version' in fields && fields.version === formatVersion,
    '經歷庫版本不相容。目前支援 Career Vault v1，請先核對相容性。',
  )
  const result = vaultSchema.safeParse(fields)
  ensure(
    result.success,
    'career-vault.yml 必須包含 version、有效的 UUID id 和 timezone，以及可選的 default_position。',
  )
  for (const dir of vaultFolders) {
    const entry = lstatSync(join(root, dir), { throwIfNoEntry: false })
    ensure(!entry || entry.isDirectory(), dir + ' 須為本機目錄，不可使用符號連結。')
  }
  ensure(
    lstatSync(join(root, '01-profile/profile.md'), { throwIfNoEntry: false })?.isFile(),
    '經歷庫缺少 01-profile/profile.md 或該路徑並非普通檔案。',
  )
  return result.data
}

// JSON Schema describes individual YAML documents. Cross-file rules are checked by Library.
export function standard() {
  return {
    name: 'Career Vault',
    version: formatVersion,
    manifest: z.toJSONSchema(vaultSchema, { io: 'input' }),
    record: z.toJSONSchema(recordSchema, { io: 'input' }),
    folders,
  }
}
