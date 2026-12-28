import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { sample } from '../examples/library.ts'
import { dashboardDist, appRoot } from './paths.ts'
import { DataError, ensure, report, slug, bulletPattern, exchangeSpec, timezone } from './core/schema.ts'
import { snapshot } from './core/snapshot.ts'
import { release } from './core/disclosure.ts'
import { SelectionError } from './shared/compose.ts'
import { maxExchangeBytes, parseJson } from './shared/transfer.ts'
import { backup } from './storage/backup.ts'
import { Workspace, ready } from './storage/workspace.ts'
import {
  application,
  checkStamp,
  importApply,
  importPreview,
  initialize,
  recordPreview,
  recordSave,
  reviewCase,
  setApproval,
  versionFile,
} from './service.ts'

const hash = z.string().regex(/^[a-f0-9]{64}$/)
const key = z.string().regex(slug).max(120)
const confirmed = { digest: hash, confirmed: z.literal(true) }
const exportRequest = z
  .strictObject({
    format: z.enum(['cv', 'resume']),
    key,
    ids: z.array(z.string().regex(bulletPattern)).min(1).max(20000),
    stamp: hash,
    output: z.enum(['markdown', 'json', 'version']),
    scope: z
      .strictObject({
        includeJobs: z.array(key).max(20000),
        omitSchools: z.array(key).max(20000),
      })
      .optional(),
    label: z.string().min(1).max(100).optional(),
  })
  .refine((input) => input.label === undefined || input.output === 'version')
const intakeRequest = z.strictObject({ stamp: hash, entry: z.unknown() })
const applyRequest = intakeRequest.extend(confirmed)
const exchangeRequest = z.strictObject({ stamp: hash, document: z.unknown() })
const mergeRequest = exchangeRequest.extend(confirmed)
async function readBody<T>(req: IncomingMessage, schema: z.ZodType<T>, max = 65536): Promise<T> {
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of req) {
    bytes += chunk.length
    ensure(bytes <= max, '請求超出限制。')
    chunks.push(chunk)
  }
  let raw
  try {
    raw = parseJson(new TextDecoder('utf8', { fatal: true }).decode(Buffer.concat(chunks)))
  } catch {
    throw new DataError('請使用有效的 UTF-8 JSON，不可重複欄位。')
  }
  const parsed = schema.safeParse(raw)
  ensure(parsed.success, '請求格式錯誤，請重新預覽並確認所有必要資料。')
  return parsed.data
}
function reply(res: ServerResponse, code: number, content: unknown) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(content))
}
export function demoStore() {
  const store = new Workspace()
  const state = store.read()
  const document = sample()
  const preview = importPreview(state, state.stamp, document)
  importApply(store, state.stamp, document, preview.digest!)
  return store
}

// Only the bundled interface and named operations are addressable. No URL
// or JSON request may choose a database, a filesystem path or a process.
export function dashboardServer(store: Workspace, demoOnly = false) {
  const types: Record<string, string> = {
    css: 'text/css',
    js: 'text/javascript',
    woff2: 'font/woff2',
    svg: 'image/svg+xml',
  }
  const assets = new Map<string, { type: string; content: Buffer }>()
  const index = { type: 'text/html; charset=utf-8', content: readFileSync(join(dashboardDist, 'index.html')) }
  assets.set('/', index)
  assets.set('/?demo', index)
  for (const entry of readdirSync(join(dashboardDist, 'assets'), { withFileTypes: true })) {
    const type = types[entry.name.split('.').at(-1)!]
    if (entry.isFile() && typeof type === 'string')
      assets.set('/assets/' + entry.name, {
        type,
        content: readFileSync(join(dashboardDist, 'assets', entry.name)),
      })
  }
  let sandbox: Workspace | undefined
  const server = createServer(async (req, res) => {
    const local = `127.0.0.1:${req.socket.localPort}`
    const origin = 'http://' + local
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
    if (req.headers.host !== local || (req.headers.origin && req.headers.origin !== origin))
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
    )
      return reply(res, 403, { error: '請從本機介面查閱' })
    try {
      const inDemo = url.startsWith('/api/demo/')
      const path = url.slice(inDemo ? '/api/demo/'.length : '/api/'.length)
      const workspace = inDemo && !demoOnly ? (sandbox ??= demoStore()) : store
      if (req.method === 'GET') {
        if (path === 'data') {
          const state = workspace.read()
          return reply(
            res,
            200,
            state.library
              ? snapshot(state, workspace.versions(), inDemo || demoOnly ? 'demo' : 'local')
              : { setup: true, stamp: state.stamp },
          )
        }
        if (path === 'exchange/schema') return reply(res, 200, exchangeSpec())
        if (path === 'exchange/example')
          return reply(
            res,
            200,
            JSON.parse(readFileSync(join(appRoot, 'examples', 'first.atlas.json'), 'utf8')),
          )
        const site = /^site\/([a-z0-9-]+)$/.exec(path)
        if (site) {
          const state = workspace.read()
          return reply(res, 200, release(ready(state), state.approvals, site[1]))
        }
      }
      if (req.method === 'POST' && path !== 'data') {
        if (
          req.headers.origin !== origin ||
          req.headers['content-type']?.split(';')[0] !== 'application/json'
        )
          return reply(res, 403, { error: '請從本機介面操作。' })
        if (path === 'workspace') {
          const { stamp, name, zone } = await readBody(
            req,
            z.strictObject({ stamp: hash, name: z.string().min(1).max(140), zone: timezone }),
          )
          return reply(res, 201, initialize(workspace, stamp, name, zone))
        }
        if (path === 'exchange/preview') {
          const { stamp, document } = await readBody(req, exchangeRequest, maxExchangeBytes + 1024)
          return reply(res, 200, importPreview(workspace.read(), stamp, document))
        }
        if (path === 'exchange/merge') {
          const { stamp, document, digest } = await readBody(req, mergeRequest, maxExchangeBytes + 1024)
          return reply(res, 200, importApply(workspace, stamp, document, digest))
        }
        if (path === 'backup') {
          const { stamp } = await readBody(req, z.strictObject({ stamp: hash, confirmed: z.literal(true) }))
          return reply(res, 201, backup(workspace, stamp))
        }
        if (path === 'exchange/export') {
          const { stamp } = await readBody(req, z.strictObject({ stamp: hash, confirmed: z.literal(true) }))
          const state = workspace.read()
          checkStamp(state, stamp)
          return reply(res, 200, ready(state).data)
        }
        if (path === 'records/preview' || path === 'edit/preview') {
          const { stamp, entry } = await readBody(req, intakeRequest)
          return reply(
            res,
            200,
            recordPreview(workspace.read(), stamp, path.startsWith('edit') ? 'edit' : 'entry', entry),
          )
        }
        if (path === 'records/save' || path === 'edit/save') {
          const { stamp, entry, digest } = await readBody(req, applyRequest)
          return reply(
            res,
            201,
            recordSave(workspace, stamp, path.startsWith('edit') ? 'edit' : 'entry', entry, digest),
          )
        }
        if (path === 'export')
          return reply(res, 200, application(workspace, await readBody(req, exportRequest, 512 * 1024)))
        if (path === 'versions/open') {
          const { stamp, id } = await readBody(req, z.strictObject({ stamp: hash, id: z.uuid() }))
          checkStamp(workspace.read(), stamp)
          return reply(res, 200, versionFile(workspace.version(id)))
        }
        if (path === 'cases/review') {
          const { stamp, id } = await readBody(req, z.strictObject({ stamp: hash, id: key }))
          return reply(res, 200, reviewCase(workspace.read(), stamp, id))
        }
        if (path === 'cases/approval') {
          const { stamp, id, digest } = await readBody(
            req,
            z.strictObject({ stamp: hash, id: key, confirmed: z.literal(true), digest: hash.nullable() }),
          )
          return reply(res, 200, setApproval(workspace, stamp, id, digest))
        }
      }
      return reply(res, 404, { error: '找不到指定操作' })
    } catch (error) {
      return reply(res, 422, { error: error instanceof SelectionError ? error.message : report(error) })
    }
  })
  server.once('close', () => sandbox?.close())
  return server
}
