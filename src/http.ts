import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { dashboardDist } from './paths.ts'
import { readVault } from './core/format.ts'
import type { Snapshot } from './shared/model.ts'
import { z } from 'zod'
import { DataError, ensure, report, slug, bulletPattern } from './core/schema.ts'
import { Library } from './core/library.ts'
import { snapshot } from './core/snapshot.ts'
import { resumeData } from './core/selection.ts'
import { release } from './core/disclosure.ts'
import { prepare, saveEntry } from './core/intake.ts'
import { manifest } from './core/writing.ts'
import { compose, markdown, SelectionError } from './shared/compose.ts'

const exportRequest = z.strictObject({
  format: z.enum(['cv', 'resume']),
  key: z.string().regex(slug),
  ids: z.array(z.string().regex(bulletPattern)).min(1),
  stamp: z.string().regex(/^[a-f0-9]{64}$/),
  output: z.enum(['markdown', 'json', 'manifest']),
})

const intakeRequest = z.strictObject({
  stamp: z.string().regex(/^[a-f0-9]{64}$/),
  entry: z.unknown(),
  digest: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  confirmed: z.literal(true).optional(),
})
async function parseRequest<T>(req: IncomingMessage, schema: z.ZodType<T>) {
  let body = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    body += chunk
    ensure(body.length <= 32768, '請求超出限制')
  }
  try {
    return schema.parse(JSON.parse(body))
  } catch {
    throw new DataError('請求格式錯誤')
  }
}
function reply(res: ServerResponse, code: number, content: unknown) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(content))
}

// No general file handler, Vite source server, filesystem endpoint or remote binding.
export function dashboardServer(root: string, location: Snapshot['location'] = 'external') {
  const dist = dashboardDist
  const vaultId = readVault(root).id
  const types: Record<string, string> = {
    css: 'text/css',
    js: 'text/javascript',
    woff2: 'font/woff2',
    svg: 'image/svg+xml',
  }
  const assets = new Map<string, { type: string; content: Buffer }>()
  assets.set('/', { type: 'text/html; charset=utf-8', content: readFileSync(join(dist, 'index.html')) })
  for (const entry of readdirSync(join(dist, 'assets'), { withFileTypes: true })) {
    const type = types[entry.name.split('.').at(-1)!]
    if (entry.isFile() && typeof type === 'string')
      assets.set('/assets/' + entry.name, { type, content: readFileSync(join(dist, 'assets', entry.name)) })
  }
  return createServer(async (req, res) => {
    const local = `127.0.0.1:${req.socket.localPort}`
    const url = req.url ?? ''
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Robots-Tag', 'noindex, nofollow')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    )
    if (req.headers.host !== local || (req.headers.origin && req.headers.origin !== 'http://' + local))
      return reply(res, 403, { error: '僅供本機使用' })
    const asset = assets.get(url)
    if (asset && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': asset.type })
      return res.end(asset.content)
    }
    if (!url.startsWith('/api/')) return reply(res, 404, { error: '找不到頁面' })
    if (
      req.headers['x-career-client'] !== 'dashboard' ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
    ) {
      return reply(res, 403, { error: '請從本機介面查閱' })
    }
    try {
      ensure(readVault(root).id === vaultId, '經歷庫 ID 有變，請核對路徑並重新啟動服務。')
      if (url === '/api/data' && req.method === 'GET')
        return reply(res, 200, snapshot(new Library(root, 'dashboard'), location))
      if ((url === '/api/records/preview' || url === '/api/records/save') && req.method === 'POST') {
        if (
          req.headers.origin !== 'http://' + local ||
          req.headers['content-type']?.split(';')[0] !== 'application/json'
        )
          return reply(res, 403, { error: '請從本機介面操作。' })
        const input = await parseRequest(req, intakeRequest)
        ensure(readVault(root).id === vaultId, '經歷庫已變更，請重新連接。')
        const db = new Library(root, 'dashboard')
        ensure(db.sourceStamp === input.stamp, '資料已更新，請重新載入後核對。')
        if (url === '/api/records/preview') return reply(res, 200, prepare(db, input.entry).preview)
        ensure(input.confirmed && input.digest, '請先預覽並確認內容。')
        return reply(res, 201, saveEntry(db, input.entry, input.digest))
      }
      if (url === '/api/export' && req.method === 'POST') {
        const input = await parseRequest(req, exportRequest)
        ensure(readVault(root).id === vaultId, '經歷庫已變更，請重新連接。')
        const db = new Library(root, 'application')
        ensure(input.stamp === db.sourceStamp, '資料已更新，請重新載入後核對選句。')
        const { packet, ids } = compose(resumeData(db), input.format, input.key, input.ids)
        if (input.output === 'manifest') {
          const file = manifest(db, input.key, input.format, ids)
          return reply(res, 200, { filename: file.path.split('/').at(-1), text: file.text })
        }
        const json = input.output === 'json'
        return reply(res, 200, {
          filename: input.key + '-' + input.format + (json ? '.json' : '.md'),
          text: json ? JSON.stringify(packet, null, 2) + '\n' : markdown(packet),
        })
      }
      const site = /^\/api\/site\/([a-z0-9-]+)$/.exec(url)
      if (site && req.method === 'GET') return reply(res, 200, release(new Library(root, 'site'), site[1]))
      return reply(res, 404, { error: '找不到指定操作' })
    } catch (error) {
      return reply(res, 422, { error: error instanceof SelectionError ? error.message : report(error) })
    }
  })
}
