import { expect, test, type Page } from '@playwright/test'
import { example, withWorkspace } from '../support.ts'

const help = (page: Page) => page.getByRole('button', { name: '使用說明', exact: true })
const guide = (page: Page) => page.getByRole('dialog', { name: '使用說明', exact: true })
const action = (page: Page, name: string) => guide(page).getByRole('button', { name, exact: true })

test('首次說明能另開示範成稿，私人表單與工作區維持原狀', async ({ page, context, isMobile }) => {
  await withWorkspace(async (url, store) => {
    const before = store.read().stamp
    await page.goto(url)
    const name = page.getByLabel('履歷顯示名稱')
    await name.fill('Taylor Example')
    await help(page).click()
    await expect(guide(page).getByRole('listitem')).toHaveCount(4)
    await expect(guide(page)).toContainText('Coordinated weekend reading groups for local families.')
    const open = context.waitForEvent('page')
    await guide(page).getByRole('link', { name: '另開分頁試編示範履歷' }).click()
    const demo = await open
    await expect(demo.locator('.demo-bar')).toContainText('示範模式')
    if (isMobile) await demo.getByRole('button', { name: '預覽', exact: true }).click()
    await expect(demo.getByLabel('英文履歷預覽')).toBeVisible()
    await help(demo).click()
    await expect(guide(demo)).toContainText('暫存示範版本')
    await expect(guide(demo)).not.toContainText('保存私人版本')
    await demo.close()
    await action(page, '填寫個人檔').click()
    await expect(name).toBeFocused()
    await expect(name).toHaveValue('Taylor Example')
    expect(store.read().stamp).toBe(before)
  }, null)
})

test('說明按頁面切換，鍵盤操作不會打開搜尋或重設履歷選句', async ({ page }) => {
  await withWorkspace(async (url, store) => {
    const before = store.read().stamp
    for (const [key, title] of [
      ['timeline', '任職時間線'],
      ['projects', '工作項目'],
      ['skills', '技能'],
      ['claims', '履歷原句'],
      ['education', '學歷'],
      ['versions', '版本紀錄'],
      ['evidence', '成果與證據'],
      ['portfolio', '網站案例'],
      ['settings', '工作區設定'],
      ['quality', '資料檢查'],
    ]) {
      await page.goto(url + '/#' + key)
      await expect(page.locator('main.' + key)).toBeVisible()
      await help(page).press('Enter')
      await expect(guide(page).getByRole('heading', { name: title, exact: true })).toBeVisible()
      await expect(action(page, '關閉使用說明')).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(help(page)).toBeFocused()
    }
    await help(page).press('Enter')
    await expect(guide(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await page.goto(url + '/#overview')
    await expect(page.locator('main.overview')).toBeVisible()
    await help(page).click()
    await action(page, '開啟我的 CV').click()
    await expect(page.locator('main.builder .heading h1')).toBeFocused()
    await page.getByRole('button', { name: '全部原句', exact: true }).click()
    const remove = page.getByRole('button', { name: /^移除 OC1/ })
    await remove.click()
    await help(page).click()
    await page.keyboard.press('Control+k')
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await expect(guide(page)).toContainText('全部原句')
    await action(page, '常見問題').press('Enter')
    await guide(page).getByText('為甚麼找不到原句，或簡介消失了？').press('Enter')
    await expect(guide(page).getByText(/移除支持簡介/)).toBeVisible()
    await action(page, '關閉使用說明').click()
    await expect(guide(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^加入 OC1/ })).toHaveAttribute('aria-pressed', 'false')
    expect(store.read().stamp).toBe(before)
  }, example())
})

test('窄螢幕可看見說明入口、捲到最後一個問題並關閉', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/?demo#builder')
  await expect(help(page)).toBeInViewport()
  await expect(help(page)).toHaveText('使用說明')
  await help(page).click()
  const content = guide(page).getByRole('region', { name: '說明內容' })
  const fits = () => content.evaluate((el) => el.scrollWidth <= el.clientWidth)
  expect(await fits()).toBe(true)
  await action(page, '常見問題').click()
  await guide(page).getByText('網站案例會自動公開嗎？').click()
  const answer = guide(page).getByText(/撤回批准無法收回/)
  await answer.scrollIntoViewIfNeeded()
  await expect(answer).toBeInViewport()
  await expect(action(page, '關閉使用說明')).toBeInViewport()
  expect(await fits()).toBe(true)
  await action(page, '關閉使用說明').click()
  await expect(help(page)).toBeFocused()
})
