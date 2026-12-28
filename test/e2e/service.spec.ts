import { expect, test } from '@playwright/test'
import { readdirSync, readFileSync } from 'node:fs'
import type { Snapshot } from '../../src/shared/model.ts'

const headers = { 'X-Career-Client': 'dashboard' }

test('本機伺服器只提供指定介面和建置檔', async ({ request }) => {
  const landing = await request.get('/')
  expect(landing.status()).toBe(200)
  expect(landing.headers()['cache-control']).toBe('no-store')
  expect(landing.headers()['content-security-policy']).toContain("frame-ancestors 'none'")
  for (const path of [
    '/workspace.id',
    '/workspace.sqlite',
    '/backups/',
    '/reports/experience.sqlite',
    '/app/src/paths.ts',
    '/.git/config',
    '/README.md',
    '/src/cli.ts',
    '/examples/demo.atlas.json',
    '/api/files',
    '/api/data?raw=true',
  ]) {
    expect((await request.get(path, { headers })).status(), path).toBe(404)
  }
  for (const extra of [
    {},
    { ...headers, Origin: 'https://example.invalid' },
    { ...headers, 'Sec-Fetch-Site': 'cross-site' },
  ]) {
    expect((await request.get('/api/data', { headers: extra })).status()).toBe(403)
  }
  expect((await request.post('/api/data', { headers })).status()).toBe(404)
  const response = await request.get('/api/data', { headers })
  expect(response.status()).toBe(200)
  const data: Snapshot = await response.json()
  expect(data.name).toBe('Morgan Lane')
  expect(data.location).toBe('local')
  expect(data.workspaceId).toMatch(/^[a-f0-9-]{36}$/)
  expect(data.claims.length).toBeGreaterThan(0)
  expect(
    /private_terms|full_name|https?:\/\/|@|SAMPLE123|\d+\s*%|source_revision|reviewed_revision/.test(
      JSON.stringify(data),
    ),
  ).toBe(false)
  for (const site of data.sites) {
    expect(Object.keys(site)).not.toContain('body')
    const res = await request.get('/api/site/' + site.slug, { headers })
    if (site.visibility !== 'public') expect(res.status()).toBe(422)
  }
  const assets = 'dashboard/dist/assets'
  for (const name of readdirSync(assets).filter((name) => /\.(js|css|svg)$/.test(name))) {
    const file = readFileSync(assets + '/' + name, 'utf8')
    for (const value of [data.name, ...data.jobs.map((j) => j.company), ...data.claims.map((c) => c.text)])
      expect(file.includes(value)).toBe(false)
  }
})

test('匯出時重驗版本、互斥規則及欄位，不接受任意內容', async ({ request, baseURL }) => {
  const snapshot = await request.get('/api/data', { headers })
  const { stamp }: Snapshot = await snapshot.json()
  const choice = { key: 'system-analyst', format: 'resume', ids: ['LS6'], output: 'markdown', stamp }
  const send = (override: object) =>
    request.post('/api/export', {
      headers: { ...headers, Origin: baseURL! },
      data: { ...choice, ...override },
    })
  for (const change of [
    { ids: [] },
    { ids: ['LS6', 'LS6'] },
    { ids: ['EV7', 'EV4'] },
    { ids: ['ZZ999'] },
    { text: 'test' },
    { output: 'public' },
    { label: 'Label only valid when saving' },
    { scope: { includeJobs: [], omitSchools: [] } },
    { format: 'cv', scope: { includeJobs: ['missing-role'], omitSchools: [] } },
    { format: 'cv', scope: { includeJobs: [], omitSchools: ['missing-school'] } },
    { format: 'cv', scope: { includeJobs: [], omitSchools: [], extra: true } },
  ]) {
    expect((await send(change)).status()).toBe(422)
  }
  const stale = await send({ stamp: '0'.repeat(64) })
  expect(stale.status()).toBe(422)
  expect(await stale.json()).toEqual({ error: '資料已更新，請重新載入後核對。' })
  const ok = await send({})
  expect(ok.status()).toBe(200)
  const result = await ok.json()
  expect(result.text).toContain('## Professional Experience')
  expect(result.text).not.toContain('LS6')
})
