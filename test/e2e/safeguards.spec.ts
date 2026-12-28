import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { ready } from '../../src/storage/workspace.ts'
import { withWorkspace, revise } from '../support.ts'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const field = (page: Page, name: string) => page.locator('#entry-' + name)
const switchKind = (page: Page, name: string) => page.getByLabel('紀錄類型').selectOption(name)
const editClaim = (page: Page, id: string) =>
  page.getByRole('button', { name: new RegExp('^移除 ' + id + ' · ') })

async function observeOutput(page: Page) {
  await page.addInitScript(() => {
    const record = (value: string) => {
      document.documentElement.dataset.copied = value
    }
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value: string) => record(value),
        write: async ([item]: ClipboardItem[]) => record(await (await item.getType('text/plain')).text()),
      },
    })
    window.print = () => {
      document.documentElement.dataset.printed = document.querySelector('.paper')?.textContent ?? ''
      document.documentElement.dataset.printTitle = document.title
    }
  })
}

test('履歷列印只交付中性文件標題，取消或發生錯誤後還原分頁', async ({ page }) => {
  await observeOutput(page)
  await page.goto('/#builder')
  const print = button(page, '列印 / PDF')
  const title = '我的 CV · Career Atlas'
  await expect(page).toHaveTitle(title)
  await expect(page.getByRole('button', { name: /精簡|完整 CV/ })).toHaveCount(0)
  await print.click()
  await expect(page.locator('html')).toHaveAttribute('data-print-title', 'CV')
  await expect(page).toHaveTitle(title)
  await expect(print).toHaveAccessibleDescription(/頁首.*頁尾/)
  await page.evaluate(() => {
    window.print = () => {
      throw new Error('列印服務暫停')
    }
  })
  await print.click()
  await expect(page.getByRole('alert')).toContainText('列印服務暫停')
  await expect(page).toHaveTitle(title)
  await expect(print).toBeEnabled()
})

test('複製與列印均核對本機當前版本，爭議會阻止所有成稿輸出', async ({ page, isMobile }) => {
  await withWorkspace(async (url, store) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await observeOutput(page)
    function dispute(open: boolean) {
      revise(store, (d) => {
        const row = d.evidence.find((e) => e.id === 'result-search')!
        row.evidence_status = open ? 'disputed' : 'corroborated'
        row.gaps = open ? ['L02'] : []
      })
    }
    await page.goto(url + '/#builder')
    const copy = button(page, '複製 Markdown')
    const print = button(page, '列印 / PDF')
    const html = page.locator('html')
    if (isMobile) await button(page, '預覽').click()
    const response = page.waitForResponse('**/api/export')
    await copy.click()
    const file = await (await response).json()
    await expect(html).toHaveAttribute('data-copied', file.text)
    await print.click()
    await expect(html).toHaveAttribute('data-printed', /Improved title search/)
    for (const action of [copy, print]) {
      await html.evaluate((el) => {
        el.removeAttribute('data-copied')
        el.removeAttribute('data-printed')
      })
      dispute(true)
      await action.click()
      await expect(page.getByRole('alert')).toContainText('已暫停')
      for (const control of [copy, print, button(page, '匯出')]) await expect(control).toBeDisabled()
      await expect(html).not.toHaveAttribute('data-copied', /.*/)
      await expect(html).not.toHaveAttribute('data-printed', /.*/)
      await button(page, '重新載入並核對').click()
      await expect(page.getByRole('alert')).toContainText('證據有爭議')
      await expect(print).toBeDisabled()
      dispute(false)
      await button(page, '重新讀取資料').click()
      await expect(print).toBeEnabled()
      if (isMobile) await button(page, '預覽').click()
    }
    expect(errors).toEqual([])
  })
})

test('列印回應較慢時切換方向，不會把另一份履歷交給列印程式', async ({ page }) => {
  await observeOutput(page)
  let release!: () => void
  const gate = new Promise<void>((ok) => {
    release = ok
  })
  let started!: () => void
  const hit = new Promise<void>((ok) => {
    started = ok
  })
  await page.route(
    '**/api/export',
    async (route) => {
      const response = await route.fetch()
      started()
      await gate
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  await page.goto('/#builder')
  await button(page, '列印 / PDF').click()
  await hit
  await page.getByLabel('求職方向', { exact: true }).selectOption('editor')
  release()
  await expect(button(page, '列印 / PDF')).toBeEnabled()
  await expect(page.locator('.paper')).not.toContainText('Improved title search')
  await expect(page.locator('html')).not.toHaveAttribute('data-printed', /.*/)
  await button(page, '列印 / PDF').click()
  await expect(page.locator('html')).toHaveAttribute('data-printed', /Wrote acceptance criteria/)
})

test('同名方向、首頁編輯入口及重新載入的預設和自訂選句', async ({ page, isMobile }) => {
  await withWorkspace(async (url, store) => {
    revise(store, (d) => {
      d.positions.find((p) => p.id === 'editor')!.title = 'system analyst'
    })
    function changeTarget(id: string) {
      revise(store, (d) => {
        d.positions.find((p) => p.id === 'system-analyst')!.primary = ['EV11', id, 'LS6']
      })
    }
    await page.goto(url)
    await expect(page.locator('.direction-grid')).toContainText('system analyst · editor')
    await expect(page.locator('.direction-grid')).toContainText('system analyst · system-analyst')
    if (isMobile) await expect(button(page, '預覽履歷')).toBeVisible()
    else await expect(button(page, '預覽履歷')).toBeHidden()
    await button(page, '編輯 CV').click()
    await button(page, '全部原句').click()
    await expect(page.locator('.choice-toggle')).toHaveCount(29)
    await expect(page.locator('option:checked').first()).toHaveText('system analyst · system-analyst')
    changeTarget('EV1')
    await button(page, '重新讀取資料').click()
    await expect(editClaim(page, 'EV1')).toBeVisible()
    await expect(editClaim(page, 'EV2')).toHaveCount(0)
    await expect(button(page, '匯出')).toBeEnabled()
    await editClaim(page, 'LS6').click()
    changeTarget('EV2')
    await button(page, '重新讀取資料').click()
    await expect(button(page, '保留目前選句')).toBeVisible()
    await expect(button(page, '匯出')).toBeDisabled()
    await button(page, '保留目前選句').click()
    await button(page, '已選').click()
    await expect(page.locator('.choice-id')).toHaveText(['EV11', 'EV1'])
    changeTarget('EV1')
    await button(page, '重新讀取資料').click()
    await button(page, '使用新預設').click()
    await expect(page.locator('.choice-id')).toHaveText(['EV11', 'EV1', 'LS6'])
  })
})

test('小螢幕在選句頁可讀到覆核及已省略簡介，警告不會阻止匯出', async ({ page }) => {
  await page.goto('/#builder')
  await page.getByLabel('求職方向', { exact: true }).selectOption('technical-lead')
  for (const width of [320, 390, 850]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(page.locator('.preview')).toBeHidden()
    await expect(page.locator('.review-note summary')).toBeVisible()
    await editClaim(page, 'LS4').click()
    await expect(page.locator('.review-note summary')).toContainText('已省略簡介')
    await expect(page.locator('.review-note')).toContainText('待本人覆核')
    await expect(button(page, '匯出')).toBeEnabled()
    await button(page, '預覽').click()
    await expect(page.locator('.review-note summary')).toBeVisible()
    await expect(page.locator('.paper')).not.toContainText(/已省略簡介|待本人覆核|Professional Summary/)
    await button(page, '選句').click()
    await button(page, '還原預設').click()
    await button(page, '確認還原').click()
  }
})

test('暫存欄位、技能和多行私人分工，返回時不沿用舊確認，也不跨庫保留', async ({ page, isMobile }) => {
  await page.goto('/#capture')
  await switchKind(page, 'project')
  await page.locator('.advanced-fields summary').click()
  await field(page, 'code').fill('qm')
  await field(page, 'title').fill('Internal reading groups')
  await field(page, 'anonymous').fill('Quarterly Meetings')
  const note = 'Hosted reading groups.\n\nChaired the Thursday sessions.'
  await field(page, 'contribution').fill(note)
  await field(page, 'sentence').fill('Hosted sessions.\nMet readers.')
  await expect(field(page, 'sentence')).toHaveAttribute('aria-invalid', 'true')
  await expect(field(page, 'sentence')).toHaveAccessibleDescription(/只限單行/)
  await button(page, '預覽變更').click()
  await expect(field(page, 'sentence')).toBeFocused()
  await field(page, 'sentence').fill('Hosted {{measurement}} sessions.')
  await expect(field(page, 'sentence')).toHaveAccessibleDescription(/量度值/)
  await field(page, 'sentence').fill('Hosted sessions for new readers.')
  await button(page, 'Writing').click()
  await switchKind(page, 'skill')
  await field(page, 'title').fill('Planning')
  await switchKind(page, 'project')
  await expect(field(page, 'contribution')).toHaveValue(note)
  await expect(button(page, 'Writing')).toHaveAttribute('aria-pressed', 'true')
  await button(page, '預覽變更').click()
  await expect(page.locator('.change-review')).toContainText('Chaired the Thursday sessions.')
  await page.locator('.change-review input').check()
  if (isMobile) await button(page, '開啟選單').click()
  await page.getByRole('navigation', { name: '主選單' }).getByRole('button', { name: '工作經歷' }).click()
  await page
    .getByRole('navigation', { name: '工作經歷' })
    .getByRole('button', { name: '技能', exact: true })
    .click()
  await button(page, '技能矩陣').click()
  await expect(page.locator('.matrix')).toBeVisible()
  await page.goBack()
  await expect(page.locator('main.timeline')).toBeVisible()
  await page.goBack()
  await expect(field(page, 'title')).toHaveValue('Internal reading groups')
  await expect(page.locator('.change-review')).toHaveCount(0)
  await button(page, '預覽變更').click()
  await expect(button(page, '儲存紀錄')).toBeDisabled()
  await button(page, '重新讀取資料').click()
  await expect(field(page, 'title')).toHaveValue('Internal reading groups')
  await button(page, '清除草稿').click()
  await button(page, '確認清除').click()
  await expect(field(page, 'title')).toHaveValue('')
  await switchKind(page, 'skill')
  await expect(field(page, 'title')).toHaveValue('Planning')
  await page.route('**/api/data', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ json: { ...(await response.json()), workspaceId: 'different-workspace' } })
  })
  const messages: string[] = []
  page.once('dialog', async (dialog) => {
    messages.push(dialog.message())
    await dialog.dismiss()
  })
  await button(page, '重新讀取資料').click()
  await expect(page.getByRole('alert')).toContainText('先回到原工作區')
  expect(messages[0]).toContain('捨棄草稿')
  await expect(field(page, 'title')).toHaveValue('Planning')
  page.once('dialog', async (dialog) => {
    messages.push(dialog.message())
    await dialog.accept()
  })
  await button(page, '重新讀取資料').click()
  await expect(field(page, 'employer')).toBeVisible()
  expect(messages).toHaveLength(2)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await switchKind(page, 'skill')
  await expect(field(page, 'title')).toHaveValue('')
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0)
})

test('放大後反向回到矩陣欄名，固定工具列不會遮住焦點', async ({ page }) => {
  // Approximate the visible area of a 1280px Chrome window at 400% zoom.
  await page.setViewportSize({ width: 320, height: 322 })
  await page.goto('/#skills')
  await button(page, '技能矩陣').click()
  const project = page.locator('.matrix thead button').last()
  const first = page.locator('.matrix tbody button').first()
  const visible = () =>
    project.evaluate((button) => {
      const r = button.getBoundingClientRect()
      const top = document.querySelector('.topbar')!.getBoundingClientRect().bottom
      return (
        document.activeElement === button &&
        r.top >= top &&
        r.bottom <= innerHeight &&
        [r.left + 2, r.right - 2].every((x) =>
          [r.top + 2, r.bottom - 2].every((y) => button.contains(document.elementFromPoint(x, y))),
        )
      )
    })
  await first.focus()
  await expect(first).toBeFocused()
  // Scroll the page independently of the inner table, as in the Chrome reproduction.
  await page.locator('.matrix-wrap').evaluate((wrap) => {
    window.scrollBy(0, wrap.getBoundingClientRect().top - 22)
  })
  await page.keyboard.press('Shift+Tab')
  await expect(project).toBeFocused()
  await expect.poll(visible).toBe(true)
  await page.keyboard.press('Enter')
  await expect(page.locator('.inspector')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect.poll(visible).toBe(true)
  // Zooming again while a column is focused does not fire another focus event.
  await page.setViewportSize({ width: 1280, height: 980 })
  await expect.poll(visible).toBe(true)
  await page.setViewportSize({ width: 320, height: 322 })
  await expect.poll(visible).toBe(true)
  await page.keyboard.press('Tab')
  await expect(first).toBeFocused()
})

test('技能矩陣的鍵盤焦點不被固定欄蓋住，關閉詳情和搜尋後回到操作位置', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 730 })
  await page.goto('/#skills')
  await button(page, '技能矩陣').click()
  const open = button(page, '搜尋全部紀錄')
  await open.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('searchbox', { name: '全庫搜尋' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(open).toBeFocused()
  const cells = page.locator('.matrix button')
  await cells.first().focus()
  const count = await cells.count()
  expect(count).toBeGreaterThan(20)
  for (let i = 0; i < count; i++) {
    if (i) await page.keyboard.press('Tab')
    const visible = await cells.nth(i).evaluate(async (el) => {
      await new Promise<void>((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok())))
      const r = el.getBoundingClientRect()
      const points = [
        [r.left + 3, r.top + 3],
        [r.right - 3, r.bottom - 3],
        [r.left + r.width / 2, r.top + r.height / 2],
      ]
      return (
        document.activeElement === el &&
        points.every(([x, y]) => el.contains(document.elementFromPoint(x, y)))
      )
    })
    expect(visible, 'Matrix control ' + i).toBe(true)
  }
  await page.keyboard.press('Enter')
  await expect(page.locator('.inspector')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(cells.last()).toBeFocused()
})

test('無效的網站草稿無法寫入，原有清單和履歷仍可使用', async ({ page }) => {
  await withWorkspace(async (url, store) => {
    await page.goto(url + '/#builder')
    await expect(button(page, '匯出')).toBeEnabled()
    const stamp = store.read().stamp
    expect(() =>
      revise(store, (d) => {
        d.cases[0].body = 'Bad contact@example.invalid'
      }),
    ).toThrow()
    expect(store.read().stamp).toBe(stamp)
    await button(page, '匯出').click()
    const downloaded = page.waitForEvent('download')
    await button(page, '英文履歷 · Markdown').click()
    const file = await downloaded
    expect(readFileSync(await file.path(), 'utf8')).toContain('Improved title search')
    await file.delete()
    await page.goto(url + '/#portfolio')
    await button(page, '重新讀取資料').click()
    await expect(page.locator('.sites')).toContainText('Catalogue improvements')
  })
})

test('剪貼簿權限被拒仍可下載，若來源也過期則優先停用所有交付', async ({ page, isMobile }) => {
  await page.addInitScript(() => {
    const denied = async () => {
      throw new DOMException('Permission denied', 'NotAllowedError')
    }
    Object.defineProperty(navigator, 'clipboard', { value: { write: denied, writeText: denied } })
  })
  await page.goto('/#builder')
  if (isMobile) await button(page, '預覽').click()
  await button(page, '複製 Markdown').click()
  await expect(page.getByRole('alert')).toContainText('剪貼簿權限')
  await expect(button(page, '匯出')).toBeEnabled()
  await page.route('**/api/export', async (route) => {
    await route.fulfill({ status: 422, json: { error: '資料已更新，請重新載入後核對選句。' } })
  })
  await button(page, '複製 Markdown').click()
  await expect(page.getByRole('alert')).toContainText('已暫停')
  await expect(button(page, '匯出')).toBeDisabled()
})

test('晉升必須明確指定原職結束月份並在預覽確認後才寫入', async ({ page }) => {
  await withWorkspace(async (url, store) => {
    const before = store.read().stamp
    await page.goto(url + '/#capture')
    await field(page, 'existing').selectOption('employer-north')
    await field(page, 'title').fill('Principal Engineer')
    await field(page, 'start').fill('2026-04')
    await page.getByText('仍在職', { exact: true }).click()
    await expect(field(page, 'previousRole')).toHaveValue('')
    await button(page, '預覽變更').click()
    await expect(page.locator('.change-review')).toContainText('任期重疊')
    await button(page, '返回編輯').click()
    await field(page, 'previousRole').selectOption('role-north-senior')
    await field(page, 'previousEnd').fill('2026-03')
    await button(page, '預覽變更').click()
    await expect(page.locator('.change-review')).toContainText('結束原職位 · Library Engineer · 2026-03')
    expect(store.read().stamp).toBe(before)
    await page.locator('.change-review input').check()
    await button(page, '儲存紀錄').click()
    await expect(page.locator('.saved-entry')).toContainText('已儲存任職')
    const data = ready(store.read())
    expect(data.jobs.some((r) => r.title === 'Principal Engineer')).toBe(true)
    expect(data.roles.get('role-north-senior')).toMatchObject({
      title: 'Library Engineer',
      end_date: '2026-03',
      ongoing: false,
    })
    await button(page, '繼續新增').click()
    await expect(field(page, 'title')).toHaveValue('')
    await expect(page.locator('.entry-kinds option').filter({ hasText: ' · 草稿' })).toHaveCount(0)
  })
})
