import { z } from 'zod'
import type { DatabaseSync } from 'node:sqlite'
import { bulletPattern, ensure, slug } from '../core/schema.ts'
import { fingerprint } from '../core/fingerprint.ts'
import type { Edition, SavedEdition } from '../shared/model.ts'

const strings = z.array(z.string())
const summary = z.strictObject({
  id: z.uuid(),
  key: z.string().regex(slug),
  title: z.string().min(1),
  format: z.enum(['resume', 'cv']),
  created: z.iso.datetime(),
  count: z.number().int().positive(),
  engine: z.string().min(1),
})
const content = z.strictObject({
  ids: z.array(z.string().regex(bulletPattern)).min(1),
  source: z.string().regex(/^[a-f0-9]{64}$/),
  packet: z.strictObject({
    name: z.string(),
    summary: z.string().nullable(),
    skills: strings,
    languages: strings,
    experience: z.array(
      z.strictObject({
        title: z.string(),
        employer: z.string(),
        period: z.string(),
        projects: z.array(z.strictObject({ title: z.string().nullable(), bullets: strings })),
      }),
    ),
    education: z.array(
      z.strictObject({
        school: z.string(),
        qualification: z.string(),
        period: z.string().nullable(),
        results: strings,
        awards: strings,
      }),
    ),
  }),
})
function metadata(row: Record<string, unknown>): Edition {
  const result = summary.safeParse(JSON.parse(String(row.summary)))
  ensure(
    result.success && result.data.id === row.id && result.data.created === row.created,
    '已保存版本的索引有誤，請核對備份。',
  )
  return result.data
}
export function summaries(db: DatabaseSync): Edition[] {
  return db.prepare('SELECT id,created,summary FROM editions ORDER BY rowid DESC').all().map(metadata)
}
export function readEdition(db: DatabaseSync, id: string): SavedEdition {
  const row = db.prepare('SELECT * FROM editions WHERE id=?').get(id)
  ensure(row, '找不到此版本。')
  const info = metadata(row)
  const result = content.safeParse(JSON.parse(String(row.content)))
  ensure(result.success && info.count === result.data.ids.length, '已保存版本的內容有誤，請核對備份。')
  const value = { ...info, ...result.data }
  ensure(fingerprint(value) === row.digest, '已保存版本的內容不符，請核對備份。')
  return value
}
export function insertEdition(db: DatabaseSync, version: SavedEdition) {
  const { ids, packet, source, ...info } = version
  db.prepare('INSERT INTO editions(id,created,summary,content,digest) VALUES(?,?,?,?,?)').run(
    info.id,
    info.created,
    JSON.stringify(info),
    JSON.stringify({ ids, packet, source }),
    fingerprint(version),
  )
  readEdition(db, version.id)
}
