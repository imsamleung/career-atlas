import { expect, test } from '@playwright/test'
import type { Snapshot } from '../../src/shared/model.ts'

// Always intercept data here. Baselines are committed and must contain only fictional material.
const sample: Snapshot = {
  location: 'local',
  workspaceId: 'example',
  timezone: 'Asia/Hong_Kong',
  revision: 1,
  profileLanguages: [],
  versions: [],
  defaultPosition: null,
  employers: [],
  profileStatus: 'user-confirmed',
  profileGaps: [],
  name: 'Morgan Lane',
  languages: ['English (fluent)', 'Spanish (conversational)'],
  skills: [
    { id: 'typescript', name: 'TypeScript', group: 'Languages' },
    { id: 'sql', name: 'SQL', group: 'Databases' },
  ],
  schools: [
    {
      id: 'ridge',
      title: 'Ridge Institute',
      start: '2015-01',
      end: '2019-01',
      classification: null,
      cgpa: null,
      status: 'user-confirmed',
      gaps: [],
      blockers: [],
      warnings: [],
      row: {
        school: 'Ridge Institute',
        qualification: 'BSc in Computing',
        period: '2015 – 2019',
        results: [],
        awards: [],
      },
    },
  ],
  jobs: [
    {
      id: 'role-sample',
      title: 'Software Engineer',
      company: 'Sample Studio',
      employerId: 'employer-sample',
      start: '2023-01',
      end: null,
      ongoing: true,
      skills: ['typescript', 'sql'],
      source: {
        id: 'employer-sample',
        title: 'Sample Studio',
        status: 'user-confirmed',
        gaps: [],
      },
    },
  ],
  positions: [
    {
      key: 'software-engineer',
      title: 'Software Engineer',
      primary: ['EX1'],
      extra: ['EX2'],
      alternatives: [],
      skills: ['typescript', 'sql'],
      summary: 'Software engineer building tools for community libraries.',
      supports: ['EX1'],
      gaps: [],
    },
  ],
  claims: [
    {
      id: 'EX1',
      skills: ['typescript'],
      text: 'Built a TypeScript catalogue that lets librarians search for titles across branches.',
    },
    { id: 'EX2', skills: ['sql'], text: 'Wrote SQL reports to show which collections were due for review.' },
  ].map((c) => ({
    ...c,
    roleId: 'role-sample',
    sourceId: 'project-example',
    title: 'Library Catalogue',
    status: 'user-confirmed',
    exclusive: [],
  })),
  projects: [],
  evidence: [],
  academics: [],
  sites: [],
  sources: [],
  reviews: [],
  decisions: [],
  pending: [],
  guides: [],
  notes: {},
  skillNotes: {},
  blockers: [],
  warnings: [],
  health: [],
  recordCount: 0,
  stamp: '0'.repeat(64),
}

test('以虛構履歷檢查英文排版及視覺差異', async ({ page, isMobile }) => {
  await page.route('**/api/data', (route) => route.fulfill({ json: sample }))
  await page.goto('/#builder')
  await page.getByRole('button', { name: '全部原句' }).click()
  await page.getByRole('button', { name: /^加入 EX2/ }).click()
  if (isMobile) await page.getByRole('button', { name: '預覽', exact: true }).click()
  const paper = page.getByRole('article', { name: '英文履歷預覽' })
  await expect(paper.getByRole('heading', { level: 1 })).toHaveText(sample.name)
  await expect(paper.locator('li')).toHaveCount(2)
  await expect(paper).toContainText('TypeScript · SQL')
  await page.evaluate(() => document.fonts.ready)
  expect(await paper.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  // Font rasterization and available browser builds differ by host OS.
  if (process.platform === 'darwin') await expect(paper).toHaveScreenshot('sample-cv.png')
})

test('各畫面及窄螢幕均可查閱，沒有跨站請求', async ({ page, baseURL, isMobile }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (req) => {
    if (!req.url().startsWith(baseURL + '/') && !req.url().startsWith('data:')) errors.push('外部請求')
  })
  for (const width of isMobile ? [390, 320] : [1440, 1024, 768]) {
    await page.setViewportSize({ width, height: isMobile ? 844 : 980 })
    for (const target of [
      'overview',
      'timeline',
      'projects',
      'claims',
      'education',
      'versions',
      'settings',
      'skills',
      'evidence',
      'builder',
      'portfolio',
      'quality',
      'capture',
    ]) {
      await page.goto('/#' + target)
      await expect(page.locator('main.' + target + ' .heading h1')).toBeVisible()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      expect(overflow, `${target} at ${width}px`).toBeLessThanOrEqual(1)
    }
  }
  expect(errors).toEqual([])
})

// Compare two prints in the same Chromium session. A URL in a PDF footer
// is compressed in the page stream, so a plain-text search misses it.
function withoutPrintTimes(raw: string) {
  return raw.replace(/\/(?:CreationDate|ModDate)\s*\(D:[^)]*\)/g, '')
}

test('各方向的預設選材列印只含成稿，檢查 A4 頁數及自動頁首頁尾', async ({ page, browserName }) => {
  await page.goto('/#builder')
  const select = page.getByLabel('求職方向', { exact: true })
  await expect(select).toBeVisible()
  const keys = await select.evaluate((el: HTMLSelectElement) => Array.from(el.options, (x) => x.value))
  expect(keys.length).toBeGreaterThan(0)
  for (const key of keys) {
    await select.selectOption(key)
    await page.emulateMedia({ media: 'print' })
    await expect(page.locator('.paper')).toBeVisible()
    await expect(page.locator('.paper')).toHaveCSS('font-variant-ligatures', 'none')
    await expect(page.locator('.chooser')).toBeHidden()
    await expect(page.locator('.topbar')).toBeHidden()
    await expect(page.locator('body')).not.toContainText(/私人工作區|選材原句|定稿前核對|編輯器|追溯原句/, {
      useInnerText: true,
    })
    await page.evaluate(() => document.fonts.ready)
    if (browserName === 'chromium') {
      const print = async (displayHeaderFooter: boolean) => {
        const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, displayHeaderFooter })
        await expect(page).toHaveTitle('我的 CV · Career Atlas')
        return withoutPrintTimes(pdf.toString('latin1'))
      }
      const raw = await print(true)
      const plain = await print(false)
      expect(raw === plain, key + ' 不應加入瀏覽器頁首頁尾').toBe(true)
      const title = 'CV'
      expect(raw.match(/\/Title\s*\(([^)]*)\)/)?.[1]).toBe(title)
      const count = raw.match(/\/Type\s*\/Page\b/g)?.length ?? 0
      expect(count).toBeGreaterThan(0)
      expect.soft(count, key).toBe(1)
    }
    await page.emulateMedia({ media: 'screen' })
  }
})
