import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { withWorkspace, example, revise } from '../support.ts'
import { readRecovery, ready } from '../../src/storage/workspace.ts'
import { Library } from '../../src/core/library.ts'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const selectFile = (page: Page, value: unknown) =>
  page.getByLabel('選擇 Atlas JSON 檔案').setInputFiles({
    name: 'independent.atlas.json',
    mimeType: 'application/json',
    buffer: Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)),
  })
async function merge(page: Page, count: number) {
  const ok = button(page, '確認匯入 ' + count + ' 項')
  await expect(ok).toBeDisabled()
  await page.getByLabel(/我已核對資料、來源/).check()
  await ok.click()
}
async function saveEdit(page: Page) {
  await button(page, '預覽修訂').click()
  await expect(button(page, '儲存修訂')).toBeDisabled()
  await page.getByLabel(/我已核對修訂/).check()
  await button(page, '儲存修訂').click()
  await expect(page.locator('.edit-record')).toHaveCount(0)
}

test('獨立示範不建立私人個人檔，統一介面可匯入、取消、追加及完整回讀', async ({ page }) => {
  await withWorkspace(async (url, store) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(url)
    await page.getByLabel('履歷顯示名稱').fill('Sample Person')
    const opening = page.context().waitForEvent('page')
    await page.getByRole('link', { name: '試用示範' }).click()
    const demo = await opening
    await expect(demo.locator('.demo-bar')).toContainText('示範模式')
    await expect(demo.locator('.crumb')).toContainText('示範工作區')
    await expect(demo.locator('.nav-foot').first()).toContainText('示範工作區')
    await expect(demo.getByText('Morgan Lane').first()).toBeAttached()
    await demo.getByRole('link', { name: '返回私人工作區' }).click()
    await expect(demo.getByLabel('履歷顯示名稱')).toHaveValue('')
    await demo.close()
    await expect(page.getByLabel('履歷顯示名稱')).toHaveValue('Sample Person')
    await button(page, '從檔案匯入').click()
    for (const [key, name] of [
      ['下載範例', 'example.atlas.json'],
      ['下載 JSON Schema', 'atlas-v1.schema.json'],
    ]) {
      const pending = page.waitForEvent('download')
      await button(page, key).click()
      const file = await pending
      expect(file.suggestedFilename()).toBe(name)
      const content = JSON.parse(readFileSync(await file.path(), 'utf8'))
      if (key === '下載範例') expect(content).toEqual(example())
      else expect(content.properties.format.const).toBe('career-atlas')
      await file.delete()
    }
    await selectFile(page, '{"version":1,"version":2}')
    await expect(page.getByRole('alert')).toContainText('重複欄位')
    await selectFile(page, example('extend'))
    await expect(page.getByRole('alert')).toContainText('profile')
    await selectFile(page, example())
    await expect(page.getByText('新增 5 項 · 相同 0 項 · 衝突 0 項')).toBeVisible()
    await page.locator('.merge-details summary').filter({ hasText: '履歷原句' }).click()
    await expect(page.getByText(/OC1 · Coordinated weekend/)).toContainText('歸屬 pier / coordinator')
    const incoming = page.locator('.incoming-json:visible')
    await expect(incoming.locator('pre')).toHaveCount(0)
    await incoming.locator('summary').press('Enter')
    await expect(incoming.locator('pre')).toContainText('"role_id": "coordinator"')
    await incoming.locator('summary').press('Enter')
    await expect(incoming.locator('pre')).toHaveCount(0)
    await button(page, '取消').click()
    expect(store.read().library).toBe(null)
    await selectFile(page, example())
    await merge(page, 5)
    await expect(page.locator('main.overview')).toBeVisible()
    await page.goto(url + '/#settings')
    await expect(page.getByRole('heading', { name: 'Alex Taylor' })).toBeVisible()
    const stamp = store.read().stamp
    await selectFile(page, example())
    await expect(page.getByText(/所有項目都已存在/)).toBeVisible()
    const invalid = new Library(example()).data
    invalid.claims[0].text = 'Changed text from another source.'
    invalid.skills.push({ id: 'new-skill', name: 'New skill', group: 'Other', note: '' })
    await selectFile(page, invalid)
    await expect(page.getByRole('alert')).toContainText('整批未寫入')
    await expect(page.locator('.merge-details .warning')).toContainText('OC1 · text')
    await page.locator('.incoming-json:visible summary').click()
    await expect(page.locator('.incoming-json pre')).toContainText('Changed text from another source.')
    await expect(page.locator('.incoming-json pre')).not.toContainText('Coordinated weekend')
    await expect(page.getByRole('button', { name: /確認匯入/ })).toHaveCount(0)
    expect(store.read().stamp).toBe(stamp)
    await selectFile(page, example('extend'))
    await page.locator('.merge-details summary').filter({ hasText: '求職方向' }).click()
    await expect(page.locator('.incoming-records:visible')).toContainText('預選 OC2 · 方向建議 OC1')
    await merge(page, 2)
    await expect(page.getByText(/7 項資料 · 修訂 2/)).toBeVisible()
    await page.getByLabel(/我會把未加密/).check()
    const exported = page.waitForEvent('download')
    await button(page, '匯出私人 JSON').click()
    const file = await exported
    const content = JSON.parse(readFileSync(await file.path(), 'utf8'))
    expect(content).toEqual(ready(store.read()).data)
    expect(content.claims.map((c: { id: string }) => c.id)).toEqual(['OC1', 'OC2'])
    expect(content.skills).toEqual([])
    await file.delete()
    await page.goto(url + '/#builder')
    await page.getByLabel('求職方向', { exact: true }).selectOption('volunteers')
    await expect(page.locator('.paper')).toContainText('Trained volunteers')
    await expect(page.locator('.paper')).not.toContainText('Coordinated weekend')
    await expect(page.locator('.omissions')).toContainText('OC1')
    expect(errors).toEqual([])
  }, null)
})

test('舊分頁的匯入確認不會覆寫更新或寫入半批紀錄', async ({ page }) => {
  await withWorkspace(async (url, store) => {
    await page.goto(url + '/#settings')
    await selectFile(page, example('extend'))
    await expect(button(page, '確認匯入 2 項')).toBeDisabled()
    revise(store, (d) => {
      d.profile.name = 'Riley Snow'
    })
    await merge(page, 2)
    await expect(page.getByRole('alert')).toContainText('資料已更新')
    const data = ready(store.read()).data
    expect(data.profile.name).toBe('Riley Snow')
    expect(data.claims).toHaveLength(1)
    expect(data.positions).toHaveLength(1)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Riley Snow' })).toBeVisible()
    await expect(page.locator('.merge-preview')).toHaveCount(0)
  }, example())
})

test('修訂姓名、語言及原句，舊成稿保持原樣，備份包含私人版本', async ({ page, isMobile }) => {
  await withWorkspace(async (url, store) => {
    await page.goto(url + '/#builder')
    const downloads: string[] = []
    page.on('download', (file) => downloads.push(file.suggestedFilename()))
    await button(page, '保存版本').click()
    await button(page, '確認保存').click()
    await expect(page.getByRole('status')).toContainText('已保存私人版本')
    const previous = store.version(store.versions()[0].id)
    expect(previous.packet.name).toBe('Alex Taylor')
    await page.goto(url + '/#settings')
    expect(downloads).toHaveLength(0)
    await button(page, '編輯個人檔').click()
    await page.getByLabel('履歷顯示名稱').fill('Riley Snow')
    await button(page, '新增語言').click()
    await page.getByLabel('語言', { exact: true }).fill('Cantonese')
    await page.getByLabel('程度', { exact: true }).fill('Fluent')
    await saveEdit(page)
    await expect(page.getByRole('heading', { name: 'Riley Snow' })).toBeVisible()
    if (isMobile) await button(page, '搜尋全部紀錄').click()
    else await page.keyboard.press('Control+k')
    const search = page.getByRole('searchbox', { name: '全庫搜尋' })
    await search.fill('OC1')
    await search.press('Enter')
    await button(page, '編輯原句').click()
    await page.getByLabel('修訂原句').fill('Organised weekend reading groups for families.')
    await button(page, '預覽修訂').click()
    await expect(page.locator('.edit-record')).toContainText('英文簡介將暫停使用')
    await page.getByLabel(/我已核對修訂/).check()
    await button(page, '儲存修訂').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.goto(url + '/#builder')
    const paper = page.locator('.paper')
    await expect(paper).toContainText('Organised weekend reading groups')
    await expect(paper).toContainText('Cantonese')
    await expect(paper).not.toContainText('Professional Summary')
    await button(page, '編輯方向與簡介').click()
    await page
      .getByRole('textbox', { name: '英文簡介', exact: true })
      .fill('Community organiser supporting reading programmes.')
    await saveEdit(page)
    await expect(paper).toContainText('Community organiser supporting reading programmes.')
    await page.goto(url + '/#versions')
    await page.locator('.saved-version').click()
    const historic = page.getByRole('dialog', { name: '已保存的私人版本' })
    await expect(historic.locator('.paper')).toContainText('Alex Taylor')
    await expect(historic.locator('.paper')).not.toContainText('Riley Snow')
    await expect(historic.locator('.paper')).toContainText('Coordinated weekend reading groups')
    const reopened = page.waitForEvent('download')
    await button(page, '下載私人版本 JSON').click()
    const saved = await reopened
    expect(JSON.parse(readFileSync(await saved.path(), 'utf8')).edition).toEqual(previous)
    expect(downloads).toHaveLength(1)
    await saved.delete()
    await button(page, '關閉已保存版本').click()
    await expect(page.locator('.saved-version')).toBeFocused()
    await page.goto(url + '/#settings')
    await button(page, '建立本機備份').click()
    const path = page.locator('.backup-path')
    await expect(path).toBeVisible()
    const copy = readRecovery(await path.innerText())
    expect(copy.versions).toHaveLength(1)
    expect(copy.library.data).toEqual(ready(store.read()).data)
  }, example())
})

test('網站案例須先檢查內容並明確批准，撤回後停止匯出', async ({ page }) => {
  await withWorkspace(async (url, store) => {
    await page.goto(url + '/#portfolio')
    const open = () => page.locator('.sites .detail-link').first().click()
    await open()
    await expect(button(page, '尚未開放匯出')).toBeDisabled()
    await button(page, '核對匿名內容').click()
    await expect(page.locator('.case-review')).toContainText('Readers can now find books')
    await expect(button(page, '批准匿名案例')).toBeDisabled()
    await page.getByLabel(/我已核對匿名內容/).check()
    await button(page, '批准匿名案例').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(store.read().approvals).toHaveLength(1)
    await open()
    const downloading = page.waitForEvent('download')
    await button(page, '匯出已批准案例').click()
    const file = await downloading
    expect(Object.keys(JSON.parse(readFileSync(await file.path(), 'utf8'))).sort()).toEqual([
      'body',
      'description',
      'featured',
      'slug',
      'title',
    ])
    await file.delete()
    await button(page, '撤回批准').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(store.read().approvals).toEqual([])
    await open()
    await expect(button(page, '尚未開放匯出')).toBeDisabled()
  })
})

test('從證據詳情提出爭議，在資料檢查處理後須另行核對證據來源', async ({ page }) => {
  await withWorkspace(async (url, store) => {
    const row = page.locator('.inner-links button').filter({ hasText: 'Search evidence' })
    await page.goto(url + '/#evidence')
    await row.click()
    await button(page, '審閱佐證').click()
    await page.getByRole('combobox', { name: '核對結果' }).selectOption('disputed')
    await page.getByRole('textbox', { name: '待核對事項' }).fill('Confirm the new scope.')
    await saveEdit(page)
    await expect(row).toContainText('有爭議')
    expect(ready(store.read()).blocked('LS6')).toContain('爭議')
    await page.goto(url + '/#quality')
    await page.locator('button.detail-link').filter({ hasText: 'Confirm the new scope.' }).click()
    await button(page, '記錄處理結果').click()
    await page.getByRole('textbox', { name: '處理結果' }).fill('Scope checked with the team.')
    await saveEdit(page)
    await page.goto(url + '/#evidence')
    await expect(row).toContainText('待審閱')
    await row.click()
    await button(page, '審閱佐證').click()
    await page.getByRole('combobox', { name: '核對結果' }).selectOption('verified')
    await page.getByLabel('獨立證據來源').selectOption('+new')
    await page.getByLabel('來源名稱').fill('Reviewed delivery report')
    await saveEdit(page)
    await expect(row).toContainText('已核實')
    const lib = ready(store.read())
    expect(lib.evidence('LS6')[0].evidence_status).toBe('verified')
    expect(lib.data.sources.at(-1)!.title).toBe('Reviewed delivery report')
  })
})
