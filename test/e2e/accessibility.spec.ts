import { expect, test, type Page } from '@playwright/test'
import axe from 'axe-core'
import { example, withWorkspace } from '../support.ts'
declare global {
  interface Window {
    axe: typeof axe
  }
}

// The scanner runs only inside a Playwright page served with fictional data.
// Keep manual checks for zoom, focus, print and assistive technology as well.
async function check(page: Page, state: string) {
  if (!(await page.evaluate(() => !!window.axe))) await page.evaluate(axe.source)
  const issues = await page.evaluate(async () => {
    await document.fonts.ready
    const { violations } = await window.axe.run(document, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
      },
      resultTypes: ['violations'],
    })
    return violations.map(({ id, nodes }) => ({
      id,
      failures: nodes.map((item) => ({ target: item.target, reason: item.failureSummary })),
    }))
  })
  expect.soft(issues, state).toEqual([])
}

// axe marks some single characters as incomplete. These two controls have
// opaque sRGB surfaces, so verify their actual colors without rounding.
test('單位數計數及矩陣空格符號在實際底色上清晰可辨', async ({ page }) => {
  for (const [name, selector, surface] of [
    ['versions', '.count', '.count'],
    ['skills', '.matrix-null', 'td'],
  ]) {
    await page.goto('/#' + name)
    if (name === 'skills') await page.getByRole('button', { name: '技能矩陣' }).click()
    const mark = page.locator(selector).first()
    const ratio = await mark.evaluate((el, surface) => {
      function luminance(color: string) {
        if (!color.startsWith('rgb(')) throw new Error('Expected an opaque sRGB color')
        const [r, g, b] = color.match(/\d+/g)!.map((v) => {
          const channel = Number(v) / 255
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      const bg = luminance(getComputedStyle(el.closest(surface)!).backgroundColor)
      const fg = luminance(getComputedStyle(el).color)
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)
    }, surface)
    expect(ratio, selector).toBeGreaterThanOrEqual(4.5)
  }
  await expect(page.getByRole('cell', { name: '尚未關聯' }).first()).toBeAttached()
})

test('各頁、搜尋、詳情和變更提示的自動無障礙檢查', async ({ page, isMobile }) => {
  for (const name of [
    'overview',
    'timeline',
    'projects',
    'education',
    'claims',
    'versions',
    'skills',
    'evidence',
    'portfolio',
    'quality',
    'settings',
    'capture',
    'builder',
  ]) {
    await page.goto('/#' + name)
    await expect(page.locator('main.' + name + ' h1').first()).toBeVisible()
    await check(page, name)
    if (name === 'skills') {
      await page.getByRole('button', { name: '技能矩陣' }).click()
      await check(page, 'matrix')
    }
  }
  const toggle = page.getByRole('button', { name: /移除 EV11 · Documented the booking rules/ })
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: '保存版本', exact: true }).click()
  await check(page, 'save version')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '任職與學歷', exact: true }).click()
  await check(page, 'CV scope')
  await page.getByRole('button', { name: '已選', exact: true }).click()
  await toggle.click()
  await expect(page.locator('.review-note')).toBeVisible()
  await check(page, 'omitted summary')
  await page.getByRole('button', { name: '使用說明', exact: true }).click()
  await check(page, 'editor help')
  await page.keyboard.press('Escape')
  if (isMobile) {
    await page.getByRole('button', { name: '預覽', exact: true }).click()
    await check(page, 'mobile preview')
  }
  await page.getByRole('button', { name: '搜尋全部紀錄' }).click()
  const search = page.getByRole('searchbox', { name: '全庫搜尋' })
  await search.fill('LS6')
  await check(page, 'search')
  await search.press('Enter')
  await expect(page.locator('dialog blockquote')).toBeVisible()
  await check(page, 'claim details')
  await page.keyboard.press('Escape')
  await page.goto('/#capture')
  await page.getByLabel('紀錄類型').selectOption('position')
  await page.locator('#entry-title').fill('Example Manager')
  await page.locator('#entry-summary').fill('Two\nlines')
  await expect(page.locator('#entry-summary')).toHaveAttribute('aria-invalid', 'true')
  await check(page, 'target with validation errors')
})

test('首次使用、匯入預覽及編輯個人檔可以鍵盤操作', async ({ page }) => {
  await withWorkspace(async (url) => {
    await page.goto(url)
    await expect(page.getByRole('heading', { name: '建立個人檔' })).toBeVisible()
    await check(page, 'new workspace')
    const help = page.getByRole('button', { name: '使用說明', exact: true })
    await help.press('Enter')
    await check(page, 'first resume guide')
    await page.getByRole('button', { name: '常見問題' }).press('Enter')
    await page.getByText('能直接匯入 Word 或 PDF 嗎？').press('Enter')
    await check(page, 'expanded guide question')
    await page.keyboard.press('Escape')
    await expect(help).toBeFocused()
    await page.getByRole('button', { name: '從檔案匯入' }).press('Enter')
    await page.getByLabel('選擇 Atlas JSON 檔案').setInputFiles({
      name: 'first.atlas.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(example())),
    })
    await expect(page.getByRole('heading', { name: '核對匯入內容' })).toBeVisible()
    await check(page, 'import preview')
    await help.press('Enter')
    await expect(page.getByRole('dialog', { name: '使用說明' })).toContainText('只接受 Atlas JSON v1')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('checkbox')).not.toBeChecked()
    await page.getByRole('checkbox').press('Space')
    await page.getByRole('button', { name: '確認匯入 5 項' }).press('Enter')
    await expect(page.locator('main.overview')).toBeVisible()
    await page.goto(url + '/#settings')
    await page.getByRole('button', { name: '編輯個人檔' }).press('Enter')
    await page.getByRole('button', { name: '新增語言' }).press('Enter')
    await check(page, 'profile editing')
  }, null)
})
