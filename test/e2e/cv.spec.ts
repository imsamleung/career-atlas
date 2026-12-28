import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { saveVersion as saveEdition } from '../../src/service.ts'
import { withWorkspace, revise, example, sample } from '../support.ts'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const claim = (page: Page, action: string) =>
  page.getByRole('button', { name: new RegExp('^' + action + ' · ') })
const unloadProtected = (page: Page) =>
  page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
async function saveEdit(page: Page) {
  await button(page, '預覽修訂').click()
  await page.getByLabel(/我已核對修訂/).check()
  await button(page, '儲存修訂').click()
  await expect(page.locator('.edit-record')).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('已儲存修訂')
}
async function saveVersion(page: Page, title: string) {
  await button(page, '保存版本').click()
  const input = page.getByLabel('版本名稱（選填）')
  await expect(input).toBeFocused()
  await input.fill(title)
  await button(page, '確認保存').click()
  await expect(button(page, '查看此版本')).toBeVisible()
}
async function navigate(page: Page, name: string, isMobile: boolean) {
  if (isMobile) await button(page, '開啟選單').click()
  const nav = page.getByRole('navigation', { name: '主選單' })
  await expect(nav.getByRole('button')).toHaveCount(4)
  await nav.getByRole('button', { name, exact: true }).click()
}

test('編輯中保護未套用文字，支援繼續、捨棄、核對並保存，輸出與預覽完全一致', async ({ page, isMobile }) => {
  await withWorkspace(async (url, store) => {
    const original = store.read().stamp
    await page.goto(url + '/#builder')
    const summary = 'Preparing community workshops for readers and volunteers.'
    const edit = button(page, '編輯方向與簡介')
    await edit.press('Enter')
    const draft = page.getByRole('textbox', { name: '英文簡介' })
    await draft.fill(summary)
    expect(await unloadProtected(page)).toBe(true)
    for (const selector of ['.print-btn', '.menu-wrap .btn', '.save-version', '.preview-bar button'])
      await expect(page.locator(selector)).toBeDisabled()
    await page.emulateMedia({ media: 'print' })
    await expect(page.locator('main .paper')).toBeHidden()
    await page.emulateMedia({ media: 'screen' })
    await page.keyboard.press('Control+k')
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await page.evaluate(() => {
      window.location.hash = 'timeline'
    })
    await expect(page).toHaveURL(/#builder$/)
    await expect(draft).toHaveValue(summary)
    await page.keyboard.press('Escape')
    await expect(button(page, '繼續編輯')).toBeVisible()
    await button(page, '繼續編輯').click()
    await expect(draft).toHaveValue(summary)
    await button(page, '取消').click()
    await button(page, '捨棄修改').click()
    await expect(edit).toBeFocused()
    expect(store.read().stamp).toBe(original)
    expect(store.versions()).toHaveLength(0)
    await edit.click()
    await draft.fill(summary)
    await button(page, '預覽修訂').click()
    await expect(page.getByRole('dialog')).toContainText(summary)
    await button(page, '返回編輯').click()
    await expect(draft).toHaveValue(summary)
    await saveEdit(page)
    if (isMobile) await button(page, '預覽').click()
    await expect(page.locator('main .paper')).toContainText(summary)
    const bullets = await page.locator('.paper-job li').allTextContents()
    await saveVersion(page, 'Community role')
    const version = store.version(store.versions()[0].id)
    expect(version.title).toBe('Community role')
    expect(version.packet.summary).toBe(summary)
    expect(
      version.packet.experience.flatMap((job) => job.projects.flatMap((project) => project.bullets)),
    ).toEqual(bullets)
    await button(page, '查看此版本').click()
    await expect(page.locator('dialog .paper')).toContainText(summary)
    await page.keyboard.press('Escape')
    await expect(button(page, '查看此版本')).toBeFocused()
    await button(page, '匯出').click()
    const pending = page.waitForEvent('download')
    await button(page, '排版資料 · JSON').click()
    const result = await pending
    expect(JSON.parse(await readFile(await result.path(), 'utf8'))).toEqual(version.packet)
    await result.delete()
    expect(store.versions()).toHaveLength(1)
    expect(await unloadProtected(page)).toBe(false)
  }, example())
})

test('任職和學歷可透過搜尋修訂，拒絕同名僱主和無效成績，保留選材與歷史版本', async ({ page }) => {
  await withWorkspace(async (url, store) => {
    await page.goto(url + '/#builder')
    await saveVersion(page, 'Before source correction')
    const id = store.versions()[0].id
    const search = async (term: string) => {
      await button(page, '搜尋全部紀錄').click()
      const box = page.getByRole('searchbox', { name: '全庫搜尋' })
      await box.fill(term)
      await box.press('Enter')
    }
    await search('Library Engineer')
    await button(page, '修改僱主名稱').click()
    const field = page.getByLabel('僱主名稱', { exact: true })
    await field.fill('Cedar Studio')
    await button(page, '預覽修訂').click()
    await expect(page.getByRole('alert')).toContainText('同名')
    await field.fill('North City Archive')
    await button(page, '預覽修訂').click()
    const preview = page.locator('.edit-record')
    await expect(preview).toContainText('2 段任職')
    await expect(preview).toContainText('Systems Developer')
    await expect(preview).toContainText('英文簡介將暫停')
    await page.getByLabel(/我已核對修訂/).check()
    await button(page, '儲存修訂').click()
    await expect(page.locator('main .paper')).toContainText('North City Archive')
    await expect(page.locator('main .paper')).not.toContainText('Professional Summary')
    await search('Bay School')
    await button(page, '編輯學歷').click()
    await page.getByLabel('院校名稱').fill('Bay Institute')
    await page.getByLabel('CGPA').fill('6 / 4')
    await button(page, '預覽修訂').click()
    await expect(page.getByRole('alert')).toBeVisible()
    await page.getByLabel('CGPA').fill('3.8 / 4')
    await saveEdit(page)
    await expect(page.locator('main .paper')).toContainText('Bay Institute')
    await expect(page.locator('main .paper')).toContainText('CGPA 3.8/4')
    await expect(page.locator('main .paper')).toContainText('Design Prize')
    expect(store.version(id).packet.education[0].school).toBe('Bay School')
    expect(store.version(id).packet.experience[0].employer).toBe('North Archive')
    await page.goto(url + '/#education')
    await page
      .locator('.education-list')
      .getByRole('button', { name: /Bay Institute/ })
      .click()
    await expect(button(page, '編輯學歷')).toBeVisible()
  })
})

test('保存兩份同名版本，明確重用當時選句和任職學歷選項，來源有變時先核對最新成稿', async ({
  page,
  isMobile,
}) => {
  await withWorkspace(async (url, store) => {
    await page.goto(url + '/#builder')
    await button(page, '任職與學歷').click()
    await page.getByLabel(/只列職銜及日期 Systems Developer/).check()
    await page.getByLabel(/列出學歷 Bay School/).uncheck()
    expect(await unloadProtected(page)).toBe(true)
    if (isMobile) await button(page, '預覽').click()
    const paper = page.locator('main .paper')
    await expect(paper.locator('.paper-job')).toHaveCount(2)
    await expect(paper.locator('.paper-job').last().locator('li')).toHaveCount(0)
    await expect(paper).not.toContainText('Education')
    await saveVersion(page, 'June application')
    expect(await unloadProtected(page)).toBe(false)
    await saveVersion(page, 'June application')
    await navigate(page, '版本紀錄', isMobile)
    await expect(page.locator('.version-number')).toHaveText(['#2', '#1'])
    const match = page.getByRole('searchbox')
    await match.fill('Another job')
    await expect(page.locator('.saved-version')).toHaveCount(0)
    await match.fill('#1')
    await expect(page.locator('.version-number')).toHaveText(['#1'])
    await match.fill('June')
    await expect(page.locator('.saved-version')).toHaveCount(2)
    await page.locator('.saved-version').last().click()
    await expect(page.locator('dialog .version-head')).toContainText('#1')
    await button(page, '以此建立新稿').click()
    await expect(page.locator('.version-scroll')).toContainText('重現原稿')
    await page.keyboard.press('Escape')
    await expect(button(page, '以此建立新稿')).toBeVisible()
    await page.keyboard.press('Escape')
    revise(store, (d) => {
      d.profile.name = 'A. Sample'
    })
    await page.reload()
    await page.locator('.saved-version').last().click()
    await expect(page.locator('dialog .paper')).toContainText('Morgan Lane')
    await button(page, '以此建立新稿').click()
    await expect(page.locator('.version-scroll')).toContainText('來源已有變更')
    await expect(page.locator('dialog .paper')).toContainText('A. Sample')
    await button(page, '套用至我的 CV').click()
    await expect(paper).toBeVisible()
    await expect(paper).toContainText('A. Sample')
    await expect(paper).toContainText('Systems Developer')
    await expect(paper).not.toContainText('Bay School')
    if (isMobile) await button(page, '選句').click()
    await button(page, '任職與學歷').click()
    await expect(page.getByLabel(/只列職銜及日期 Systems Developer/)).toBeChecked()
    await expect(page.getByLabel(/列出學歷 Bay School/)).not.toBeChecked()
    expect(store.versions()).toHaveLength(2)
    expect(store.version(store.versions()[0].id).packet.name).toBe('Morgan Lane')
  })
})

test('鍵盤排序、移除、關閉匯出選單都保留操作位置，跨任職沒有無效排序', async ({ page }) => {
  await page.goto('/#builder')
  const menu = button(page, '匯出')
  await menu.click()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await menu.click()
  await button(page, '全部原句').click()
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await button(page, '已選').click()
  await menu.press('Enter')
  await page.keyboard.press('Tab')
  await expect(button(page, '英文履歷 · Markdown')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await button(page, '降低優先次序 EV11').press('Enter')
  await expect(button(page, '提高優先次序 EV11')).toBeFocused()
  await expect(page.locator('.paper-job li').first()).toContainText('Wrote acceptance criteria')
  await button(page, '提高優先次序 項目 Title Search').press('Enter')
  await expect(button(page, '降低優先次序 項目 Title Search')).toBeFocused()
  await expect(page.locator('.paper-job li').first()).toContainText('Improved title search')
  await claim(page, '移除 LS6').press('Enter')
  await expect(claim(page, '移除 EV2')).toBeFocused()
  await claim(page, '移除 EV11').press('Enter')
  await expect(claim(page, '移除 EV2')).toBeFocused()
  await claim(page, '移除 EV2').press('Enter')
  await expect(button(page, '全部原句')).toBeFocused()
  await expect(menu).toBeDisabled()
  await page.getByLabel('求職方向', { exact: true }).selectOption('catalogue')
  await expect(page.locator('.pick-job')).toHaveCount(2)
  await expect(page.locator('.move')).toHaveCount(0)
})

test('首頁和資料檢查一致計算零筆、只有個人檔及多筆待本人覆核紀錄', async ({ page }) => {
  await withWorkspace(async (url, store) => {
    for (const count of [0, 1, 2]) {
      if (count)
        revise(store, (d) => {
          if (count === 1) d.profile.status = 'needs-confirmation'
          else d.employers[0].status = 'needs-confirmation'
        })
      await page.goto(url + '/#overview')
      if (count) await button(page, '重新讀取資料').click()
      const status = page.locator('.home-tasks .detail-link').first()
      await expect(status.locator('.badge')).toHaveText(String(count))
      await status.click()
      await expect(page.getByText(/上次讀取/)).toBeVisible()
      const list = page
        .locator('section.panel')
        .filter({ has: page.getByRole('heading', { name: /待覆核的紀錄/ }) })
      await expect(list.locator('.count')).toHaveText(String(count))
      await expect(list.locator('.detail-link')).toHaveCount(count)
      if (count === 1) {
        await list.getByRole('button', { name: /個人檔/ }).click()
        await expect(button(page, '編輯個人檔')).toBeEnabled()
      }
    }
  }, example())
})

test('從設定另開示範後表單仍在。技能清單預設可讀，矩陣同列不同格打開正確項目', async ({ page, isMobile }) => {
  await withWorkspace(async (url, store) => {
    const before = store.read().stamp
    await page.goto(url + '/#capture')
    await page.getByLabel('僱主名稱', { exact: true }).fill('Unsaved company')
    expect(await unloadProtected(page)).toBe(true)
    if (isMobile) await button(page, '開啟選單').click()
    await button(page, '工作區設定').click()
    const opening = page.context().waitForEvent('page')
    await page.getByRole('link', { name: '另開分頁試用示範' }).click()
    const demo = await opening
    await expect(demo.locator('.demo-bar')).toBeVisible()
    await demo.close()
    await page.goBack()
    await expect(page.getByLabel('僱主名稱', { exact: true })).toHaveValue('Unsaved company')
    await navigate(page, '工作經歷', isMobile)
    await button(page, '技能').click()
    await expect(page.locator('.skill-list')).toBeVisible()
    await expect(page.locator('.matrix')).toHaveCount(0)
    await button(page, '技能矩陣').click()
    for (const code of ['BK', 'LS']) {
      await button(page, 'Java · ' + code + ' · 實作').click()
      await expect(page.locator('dialog .file-ref').first()).toContainText('project-' + code.toLowerCase())
      await page.keyboard.press('Escape')
    }
    expect(store.read().stamp).toBe(before)
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0)
  })
})

test('小視窗中的長標題不遮住版本內容，所有操作可達', async ({ page }) => {
  await withWorkspace(async (url, store) => {
    const label = 'A'.repeat(100)
    saveEdition(
      store,
      store.read().stamp,
      'system-analyst',
      'cv',
      undefined,
      { includeJobs: [], omitSchools: [] },
      label,
    )
    await page.setViewportSize({ width: 320, height: 322 })
    await page.goto(url + '/#versions')
    await page.locator('.saved-version').click()
    const reader = page.getByRole('dialog')
    await expect(reader.getByText(label)).toBeVisible()
    expect(await reader.evaluate((el) => el.clientWidth >= el.scrollWidth)).toBe(true)
    const heading = reader.locator('.paper h1')
    await heading.scrollIntoViewIfNeeded()
    await expect(heading).toBeInViewport()
    await button(page, '以此建立新稿').click()
    await expect(reader.getByRole('heading', { name: '核對新稿' })).toBeInViewport()
    await button(page, '返回原稿').click()
    await expect(reader.getByText(label)).toBeInViewport()
  })
})

test('補充句和額外任職由本人決定，為選句另存方向後沿用這次學歷和任職選擇', async ({ page, isMobile }) => {
  await withWorkspace(async (url, store) => {
    await page.goto(url + '/#builder')
    await page.locator('.pick-list .omissions summary').click()
    const excluded = page.locator('.pick-list .omissions')
    await expect(excluded).toContainText('LS7')
    await expect(excluded).toContainText('Systems Developer')
    await expect(page.locator('.paper')).not.toContainText('Added author suggestions.')
    await button(page, '全部原句').click()
    await page.getByLabel('篩選任職').selectOption('role-north-senior')
    await claim(page, '加入 LS7').click()
    await button(page, '任職與學歷').click()
    await page.getByLabel(/只列職銜及日期 Systems Developer/).check()
    await page.getByLabel(/列出學歷 Bay School/).uncheck()
    await button(page, '另存為求職方向').click()
    await page.locator('#entry-title').fill('Programme Management')
    await button(page, '預覽變更').click()
    await page.locator('.change-review input').check()
    await button(page, '儲存紀錄').click()
    await button(page, '預覽履歷').click()
    const paper = page.locator('main .paper')
    await expect(paper).toBeVisible()
    await expect(paper).toContainText('Added author suggestions.')
    await expect(paper).toContainText('Systems Developer')
    await expect(paper).not.toContainText('Bay School')
    expect(store.versions()).toHaveLength(0)
    if (isMobile) await button(page, '選句').click()
    await expect(page.getByLabel('求職方向', { exact: true })).toHaveValue('programme-management')
    await saveVersion(page, 'Programme Management')
    const first = store.version(store.versions()[0].id)
    expect(first.packet.education).toHaveLength(0)
    expect(first.packet.experience).toHaveLength(2)
  })
})

test('另一分頁建立首個方向，原有選句及學歷取捨須保留到本人核對為止', async ({ page }) => {
  const input = sample()
  const named = input.positions
  input.profile.default_position = null
  input.positions = []
  await withWorkspace(async (url, store) => {
    await page.goto(url + '/#builder')
    await button(page, '任職與學歷').click()
    await page.getByLabel(/列出學歷 Bay School/).uncheck()
    await button(page, '已選').click()
    const lines = await page.locator('.pick-list .choice-toggle').allTextContents()
    expect(lines.length).toBe(1)
    revise(store, (d) => {
      d.positions = named
      d.profile.default_position = 'system-analyst'
    })
    await button(page, '重新讀取資料').click()
    await expect(button(page, '保留目前選句')).toBeVisible()
    await expect(button(page, '保存版本')).toBeDisabled()
    await button(page, '重新讀取資料').click()
    await button(page, '保留目前選句').click()
    await expect(page.locator('.pick-list .choice-toggle')).toHaveText(lines)
    await button(page, '任職與學歷').click()
    await expect(page.getByLabel(/列出學歷 Bay School/)).not.toBeChecked()
    await expect(button(page, '保存版本')).toBeEnabled()
    await saveVersion(page, 'First application')
    expect(store.version(store.versions()[0].id).packet.education).toEqual([])
  }, input)
})
test('新增原句後直接預覽，保留目前的選句及方向原來的預設', async ({ page, isMobile }) => {
  await withWorkspace(async (url, store) => {
    await page.goto(url + '/#builder')
    await claim(page, '移除 EV2').click()
    await button(page, '全部原句').click()
    await button(page, '新增原句').click()
    const bullet = 'Organised a reading group with local authors.'
    await page.locator('#entry-sentence').fill(bullet)
    await button(page, '預覽變更').click()
    await page.locator('.change-review input').check()
    await button(page, '儲存紀錄').click()
    await expect(page.locator('.saved-entry')).toContainText('system analyst')
    await button(page, '查看原句').click()
    await expect(page.locator('dialog blockquote')).toContainText(bullet)
    await page.keyboard.press('Escape')
    await button(page, '加入目前 CV 並預覽').click()
    const paper = page.locator('main .paper')
    await expect(paper).toBeVisible()
    await expect(paper).toContainText(bullet)
    await expect(paper).not.toContainText('Wrote acceptance criteria')
    if (isMobile) await expect(button(page, '預覽')).toHaveAttribute('aria-pressed', 'true')
    expect(store.read().library?.data.positions.find((p) => p.id === 'system-analyst')?.primary).toEqual([
      'EV11',
      'EV2',
      'LS6',
    ])
    expect(store.versions()).toHaveLength(0)
  })
})
