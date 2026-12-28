import { test, expect, type Page } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ready, type Workspace } from '../../src/storage/workspace.ts'
import { requireValid } from '../../src/core/checks.ts'
import { envelope } from '../../src/core/schema.ts'
import { withWorkspace } from '../support.ts'

const blank = {
  ...envelope,
  profile: { name: 'Avery Sample', timezone: 'Europe/Dublin', status: 'user-confirmed' },
}
function withOwner(run: (url: string, store: Workspace) => Promise<void>) {
  return withWorkspace(run, blank)
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const field = (page: Page, name: string) => page.locator('#entry-' + name)

async function save(page: Page) {
  await button(page, '預覽變更').click()
  await expect(page.locator('.change-review')).toBeVisible()
  await expect(button(page, '儲存紀錄')).toBeDisabled()
  await page.locator('.change-review input[type=checkbox]').check()
  await button(page, '儲存紀錄').click()
  await expect(page.locator('.saved-entry')).toContainText('已儲存至目前的工作區')
}
test('從空白庫建立首段任職就能預覽 CV，再為選句命名、匯出及重開', async ({ page, isMobile }) => {
  await withWorkspace(async (url, store) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.name))
    await page.goto(url)
    await expect(button(page, '建立並開始')).toBeDisabled()
    await page.getByLabel('履歷顯示名稱').fill('Avery Sample')
    await button(page, '建立並開始').click()
    await expect(page.getByRole('heading', { name: '準備第一份履歷' })).toBeVisible()
    await page.goto(url + '/#quality')
    await expect(page.getByText('3 / 3 通過 · 1 未檢查')).toBeVisible()
    await expect(page.locator('.check-list')).toContainText('尚未有可用原句')
    await page.goto(url + '/#overview')
    await page.locator('.start-panel button').click()
    await page.evaluate(() => document.fonts.ready)
    await expect(button(page, '預覽變更')).toBeInViewport({ ratio: 1 })
    await field(page, 'employer').fill('Town Gallery')
    await field(page, 'title').fill('Arts Coordinator')
    await field(page, 'start').fill('2023-06')
    await page.getByText('仍在職', { exact: true }).click()
    await field(page, 'sentence').fill('Planned a programme of community workshops.')
    await button(page, '預覽變更').click()
    await expect(page.locator('.change-review')).toContainText('Town Gallery')
    await expect(page.getByRole('heading', { name: '核對變更' })).toBeFocused()
    expect(ready(store.read()).jobs).toHaveLength(0)
    await button(page, '返回編輯').click()
    await save(page)
    await expect(page.getByRole('heading', { name: '已儲存任職' })).toBeFocused()
    await button(page, '預覽履歷').click()
    await expect(page.locator('.paper')).toBeVisible()
    await expect(page.locator('.paper')).toContainText('Planned a programme of community workshops.')
    await expect(button(page, '保存版本')).toBeEnabled()
    expect(ready(store.read()).data.positions).toHaveLength(0)
    await button(page, '為選句命名或加入簡介').click()
    await expect(page.getByLabel('AC1 用途')).toHaveValue('primary')
    await page.getByLabel('紀錄類型').selectOption('skill')
    await page.getByLabel('紀錄類型').selectOption('position')
    await expect(page.getByLabel('AC1 用途')).toHaveValue('primary')
    await field(page, 'title').fill('Arts Manager')
    await expect(page.getByLabel('AC1 用途')).toHaveValue('primary')
    await save(page)
    await button(page, '預覽履歷').click()
    await expect(page.getByLabel('求職方向', { exact: true })).toHaveValue('arts-manager')
    if (isMobile) await button(page, '預覽').click()
    const paper = page.locator('.paper')
    await expect(paper).toContainText('Town Gallery')
    await expect(paper).not.toContainText(/Skills|Languages|Education|AC1/)
    await button(page, '匯出').click()
    await expect(button(page, '保存版本')).toBeEnabled()
    const download = page.waitForEvent('download')
    await button(page, '英文履歷 · Markdown').click()
    const file = await download
    expect(readFileSync(await file.path(), 'utf8')).toContain('community workshops')
    await file.delete()
    await page.reload()
    if (isMobile) await button(page, '預覽').click()
    await expect(paper).toContainText('Arts Coordinator')
    expect(requireValid(ready(store.read()))).toContain('1 個方向')
    expect(errors).toEqual([])
  }, null)
})

test('跳過首句後，說明引導補上原句即可預覽，查閱期間保留草稿與核對畫面', async ({ page, isMobile }) => {
  await withOwner(async (url) => {
    const guide = page.getByRole('dialog', { name: '使用說明' })
    async function follow(step: string) {
      await expect(page.locator('.start-panel button')).toHaveText(step)
      await button(page, '使用說明').click()
      await guide.getByRole('button', { name: step, exact: true }).click()
      await expect(guide).toHaveCount(0)
      await expect(page.getByRole('heading', { name: '新增紀錄', exact: true })).toBeFocused()
    }
    await page.goto(url)
    await follow('新增任職')
    await field(page, 'employer').fill('North Pier Library')
    await field(page, 'title').fill('Outreach Coordinator')
    await field(page, 'start').fill('2023-06')
    await page.getByText('仍在職', { exact: true }).click()
    await button(page, '使用說明').click()
    await expect(guide.locator('.guide-hint')).toContainText('第一句履歷素材')
    await page.keyboard.press('Escape')
    await expect(field(page, 'employer')).toHaveValue('North Pier Library')
    await save(page)
    await expect(page.locator('.saved-entry')).toContainText('補上一句英文成果')

    await page.goto(url + '/#builder')
    await follow('新增履歷原句')
    const text = 'Coordinated weekend reading groups for local families.'
    await field(page, 'sentence').fill(text)
    await button(page, '預覽變更').click()
    await expect(page.locator('.change-review')).toBeVisible()
    await button(page, '使用說明').click()
    await expect(guide.locator('.guide-hint')).toContainText('原句歸屬')
    await button(page, '關閉使用說明').click()
    await expect(button(page, '儲存紀錄')).toBeDisabled()
    await page.locator('.change-review input[type=checkbox]').check()
    await button(page, '儲存紀錄').click()
    await expect(page.locator('.saved-entry')).toBeVisible()

    await page.goto(url + '/#overview')
    await button(page, isMobile ? '預覽履歷' : '編輯 CV').click()
    await expect(page.getByLabel('英文履歷預覽')).toBeVisible()
    if (isMobile) await expect(button(page, '預覽')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByLabel('英文履歷預覽')).toContainText(text)
  })
})

test('不讓其他來源、過期畫面、遭更換的經歷庫或不明欄位儲存資料', async ({ request }) => {
  await withOwner(async (url, store) => {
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
    const identity = join(store.directory!, 'workspace.id')
    const valid = readFileSync(identity, 'utf8')
    writeFileSync(identity, 'a0d177be-c296-414e-aa27-364f78f56d50')
    expect((await submit('save', { ...input, digest, confirmed: true })).status()).toBe(422)
    writeFileSync(identity, valid)
    expect(ready(store.read()).skills.size).toBe(0)
  })
})

test('由任職依次加入技能、同名項目、原句、學歷、佐證和私人網站稿，再檢查實際輸出', async ({
  page,
  isMobile,
}) => {
  await withOwner(async (url, store) => {
    const kind = (title: string) => page.getByLabel('紀錄類型').selectOption({ label: title })
    const fill = async (values: Record<string, string>) => {
      for (const [key, value] of Object.entries(values)) {
        if (await field(page, key).isHidden())
          await page.locator('.advanced-fields:not([open]) summary').click()
        await field(page, key).fill(value)
      }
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
    await fill({ code: 'ex', title: 'Neighbourhood Show', anonymous: 'Local exhibition' })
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
    await page.getByLabel('WK2 用途').selectOption('alternative')
    await save(page)
    await button(page, '預覽履歷').click()
    if (isMobile) await button(page, '預覽').click()
    const paper = page.locator('.paper')
    await expect(paper).toContainText('Facilitation')
    await expect(paper).toContainText('Diploma in Event Design')
    await expect(paper).toContainText('Led workshops for families.')
    await expect(page.locator('.pick-list .omissions')).toContainText('WK2')
    await expect(paper).not.toContainText(
      /Trained visiting guides|CitySponsor|Neighbourhood Show|Internal team log|Hosted workshops|Attendance log|WK1/,
    )
    const db = ready(store.read())
    expect(requireValid(db)).toContain('2 個項目')
    expect(db.data.cases).toHaveLength(1)
    expect(store.read().approvals).toHaveLength(0)
    expect(db.data.evidence[0].evidence_status).toBe('needs-confirmation')
    expect(db.positions.get('community')?.extra).toEqual([])
    expect(db.positions.get('community')?.alternatives).toEqual(['WK2'])
    expect(db.projects.get('WK')?.start_date).toBe('2024-03')
    expect(db.projects.get('EX')?.title).toBe(db.projects.get('WK')?.title)
  })
})
