import { defineConfig } from '@playwright/test'

const port = process.env.ATLAS_TEST_PORT ?? '45397'
if (!/^[0-9]{4,5}$/.test(port) || Number(port) < 1024 || Number(port) > 65535)
  throw new Error('ATLAS_TEST_PORT 必須介乎 1024 和 65535')
const baseURL = 'http://127.0.0.1:' + port

export default defineConfig({
  testDir: 'test/e2e',
  testMatch: '**/*.spec.ts',
  outputDir: 'test-results',
  snapshotPathTemplate: '{testDir}/../visual/{arg}-{projectName}-{platform}{ext}',
  forbidOnly: true,
  workers: 1,
  reporter: 'list',
  timeout: 30000,
  expect: {
    timeout: 6000,
    toHaveScreenshot: { animations: 'disabled', maxDiffPixelRatio: 0.005, scale: 'css' },
  },
  use: {
    baseURL,
    locale: 'zh-HK',
    timezoneId: 'Asia/Hong_Kong',
    reducedMotion: 'reduce',
    actionTimeout: 6000,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: {
    command: 'node --import tsx test/serve.ts',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 3000 },
    env: { PORT: port },
    url: baseURL,
    reuseExistingServer: false,
    timeout: 20000,
  },
  projects: [
    { name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1440, height: 980 } } },
    {
      name: 'phone',
      testIgnore: '**/service.spec.ts',
      use: { browserName: 'webkit', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    },
  ],
})
