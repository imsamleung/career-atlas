import { sample } from '../examples/library.ts'

// The E2E service never inherits a path to a personal library, even in watch mode.
const data = sample()
process.once('exit', data.dispose)
process.once('SIGTERM', () => process.exit(0))
process.once('SIGINT', () => process.exit(0))
process.env.CAREER_VAULT = data.dir
await import('../src/server.ts')
