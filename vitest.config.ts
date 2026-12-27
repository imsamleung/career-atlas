import { defineConfig } from 'vitest/config'

export default defineConfig({
  envDir: false,
  publicDir: false,
  server: {
    host: '127.0.0.1',
    fs: {
      deny: [
        '**/*.md',
        '**/.git/**',
        '**/.local/**',
        '**/career-vault.yml',
        '**/.env*',
        '**/*.{crt,pem,key,p12,pfx}',
        '**/local-only/**',
        '**/vault/**',
        '**/*.sqlite*',
      ],
    },
  },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20000,
  },
})
