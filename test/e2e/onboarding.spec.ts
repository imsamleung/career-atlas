import { test, expect, type Page } from '@playwright/test'
import { once } from 'node:events'
import { mkdtempSync, rmSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { dashboardServer } from '../../src/http.ts'
import { createVault } from '../../src/core/setup.ts'
import { Library } from '../../src/core/library.ts'
import { requireValid } from '../../src/core/checks.ts'

async function withEmptyVault(run: (url: string, root: string) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-e2e-'))
  const root = createVault(join(dir, 'records'), 'Avery Sample', 'Europe/Dublin')
  const server = dashboardServer(root, 'selected')
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Missing address')
    await run('http://127.0.0.1:' + address.port, root)
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    rmSync(dir, { force: true, recursive: true })
  }
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const field = (page: Page, name: string) => page.locator('#entry-' + name)

async function save(page: Page) {
  await button(page, '預覽變更').click()
  await expect(page.locator('.change-review')).toBeVisible()
  await expect(button(page, '儲存紀錄')).toBeDisabled()
  await page.locator('.change-review input[type=checkbox]').check()
  await button(page, '儲存紀錄').click()
  await expect(page.locator('.saved-entry')).toContainText('經歷索引已更新')
}
test('從空白庫建立首段任職與首個方向，匯出精簡履歷並重開', async ({ page, isMobile }) => {
  await withEmptyVault(async (url, root) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.name))
    await page.goto(url)
    await expect(page.getByRole('heading', { name: '準備第一份履歷' })).toBeVisible()
    await page.locator('.start-panel button').click()
    await field(page, 'employer').fill('Town Gallery')
    await field(page, 'company').fill('town')
    await field(page, 'title').fill('Arts Coordinator')
    await field(page, 'start').fill('2023-06')
    await page.getByText('仍在職', { exact: true }).click()
    await field(page, 'sentence').fill('Planned a programme of community workshops.')
    await field(page, 'code').fill('aw')
    await button(page, '預覽變更').click()
    await expect(page.locator('.change-review')).toContainText('02-employment/town.md')
    expect(existsSync(join(root, '02-employment/town.md'))).toBe(false)
    await button(page, '返回編輯').click()
    await save(page)
    await button(page, '建立求職方向').click()
    await expect(page.getByLabel('AW1 用途')).toHaveValue('primary')
    await page.locator('.entry-kinds').getByRole('button', { name: '技能', exact: true }).click()
    await page.locator('.entry-kinds').getByRole('button', { name: '求職方向', exact: true }).click()
    await expect(page.getByLabel('AW1 用途')).toHaveValue('primary')
    await field(page, 'title').fill('Arts Manager')
    await field(page, 'key').fill('arts-manager')
    await expect(page.getByLabel('AW1 用途')).toHaveValue('primary')
    await save(page)
    await button(page, '預覽履歷').click()
    await expect(page.getByLabel('求職方向', { exact: true })).toHaveValue('arts-manager')
    if (isMobile) await button(page, '預覽').click()
    const paper = page.locator('.paper')
    await expect(paper).toContainText('Town Gallery')
    await expect(paper).not.toContainText(/Skills|Languages|Education|AW1/)
    await button(page, '匯出').click()
    await expect(button(page, '選材清單需 Git 歷史')).toBeDisabled()
    const download = page.waitForEvent('download')
    await button(page, '英文履歷 · Markdown').click()
    const file = await download
    expect(readFileSync(await file.path(), 'utf8')).toContain('community workshops')
    await file.delete()
    await page.reload()
    if (isMobile) await button(page, '預覽').click()
    await expect(paper).toContainText('Arts Coordinator')
    expect(requireValid(new Library(root))).toContain('1 個方向')
    expect(errors).toEqual([])
  })
})

test('不讓其他來源、過期畫面、遭更換的經歷庫或不明欄位儲存資料', async ({ request }) => {
  await withEmptyVault(async (url, root) => {
    const headers = { Origin: url, 'X-Career-Client': 'dashboard' }
    const { stamp } = await (await request.get(url + '/api/data', { headers })).json()
    const input = { entry: { kind: 'skill', key: 'writing', name: 'Writing', group: 'Communication' }, stamp }
    const submit = (route: string, data: object, origin = url) =>
      request.post(url + '/api/records/' + route, { headers: { ...headers, Origin: origin }, data })
    expect((await submit('preview', input, 'https://example.invalid')).status()).toBe(403)
    expect((await submit('preview', { ...input, entry: { ...input.entry, path: 'escape' } })).status()).toBe(
      422,
    )
    const response = await submit('preview', input)
    expect(response.status()).toBe(200)
    const { digest } = await response.json()
    expect((await submit('save', { ...input, digest })).status()).toBe(422)
    expect(
      (await submit('save', { ...input, digest, confirmed: true, stamp: '0'.repeat(64) })).status(),
    ).toBe(422)
    expect(
      (
        await submit('save', {
          ...input,
          digest,
          confirmed: true,
          entry: { ...input.entry, name: 'Different' },
        })
      ).status(),
    ).toBe(422)
    const manifest = join(root, 'career-vault.yml')
    writeFileSync(
      manifest,
      readFileSync(manifest, 'utf8').replace(/^id: .*$/m, 'id: a0d177be-c296-414e-aa27-364f78f56d50'),
    )
    expect((await submit('save', { ...input, digest, confirmed: true })).status()).toBe(422)
    expect(existsSync(join(root, '04-skills/catalog.md'))).toBe(false)
  })
})

test('由任職依次加入技能、同名項目、原句、學歷、佐證和私人網站稿，再檢查實際輸出', async ({
  page,
  isMobile,
}) => {
  await withEmptyVault(async (url, root) => {
    const kind = (title: string) =>
      page.locator('.entry-kinds').getByRole('button', { name: title, exact: true }).click()
    const fill = async (values: Record<string, string>) => {
      for (const [key, value] of Object.entries(values)) await field(page, key).fill(value)
    }
    await page.goto(url + '/#capture')
    await fill({
      employer: 'Town Gallery',
      company: 'town',
      title: 'Arts Coordinator',
      start: '2023-06',
      end: '2025-07',
    })
    await save(page)
    await kind('技能')
    await fill({ title: 'Facilitation', key: 'facilitation' })
    await page.locator('#skillGroup').fill('Outreach')
    await save(page)
    await kind('工作項目')
    await fill({
      code: 'wk',
      title: 'Neighbourhood Show',
      key: 'workshops',
      anonymous: 'Arts outreach programme',
      terms: 'CitySponsor',
      responsibility: 'Coordinator',
      start: '2024-03',
      end: '2024-04',
      contribution: 'Internal team log.',
      sentence: 'Led workshops for families.',
    })
    await field(page, 'delivery').selectOption('completed')
    await button(page, 'Facilitation').click()
    await save(page)
    await button(page, '繼續新增').click()
    await fill({ code: 'ex', title: 'Neighbourhood Show', key: 'exhibition', anonymous: 'Local exhibition' })
    await save(page)
    await kind('履歷原句')
    await field(page, 'project').selectOption('project-wk')
    await fill({ sentence: 'Trained visiting guides.' })
    await save(page)
    await kind('學歷')
    await fill({ title: 'Art School', key: 'arts', qualification: 'Diploma in Event Design' })
    await save(page)
    await kind('成果佐證')
    await fill({ title: 'Attendance', key: 'records', note: 'Attendance log only.' })
    await field(page, 'claim').selectOption('WK1')
    await save(page)
    await kind('網站草稿')
    await field(page, 'project').selectOption('project-wk')
    await fill({
      title: 'Family workshops',
      key: 'family',
      description: 'A neighbourhood festival.',
      body: 'Hosted workshops for families.',
    })
    await page.getByLabel('選用 WK1').check()
    await save(page)
    await kind('求職方向')
    await fill({
      title: 'Community Relations',
      key: 'community',
      summary: 'Arts coordinator with workshop facilitation experience.',
    })
    await page.getByLabel('WK1 用途').selectOption('primary')
    await page.getByLabel('WK2 用途').selectOption('extra')
    await save(page)
    await button(page, '預覽履歷').click()
    if (isMobile) await button(page, '預覽').click()
    const paper = page.locator('.paper')
    await expect(paper).toContainText('Facilitation')
    await expect(paper).toContainText('Diploma in Event Design')
    await expect(paper).toContainText('Led workshops for families.')
    await expect(paper).not.toContainText(
      /Trained visiting guides|CitySponsor|Neighbourhood Show|Internal team log|Hosted workshops|Attendance log|WK1/,
    )
    const db = new Library(root)
    expect(requireValid(db)).toContain('2 個項目')
    expect(db.one('website-project').visibility).toBe('private')
    expect(db.one('achievement').evidence_status).toBe('needs-confirmation')
    expect(db.positions.get('community')?.cv_extra_ids).toEqual(['WK2'])
    expect(db.projects.get('WK')?.start_date).toBe('2024-03')
    expect(db.projects.get('EX')?.title).toBe(db.projects.get('WK')?.title)
  })
})
