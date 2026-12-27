import { selectVault, locationLabel } from './paths.ts'
import { report } from './core/schema.ts'
import { dashboardServer } from './http.ts'

const demo = process.argv[2] === '--demo'
const port = Number(process.env.PORT ?? (demo ? 4318 : 4317))
let root: string
try {
  if (demo) {
    const sample = (await import('../examples/library.ts')).sample()
    process.once('exit', sample.dispose)
    process.once('SIGINT', () => process.exit(0))
    process.once('SIGTERM', () => process.exit(0))
    root = sample.dir
  } else root = selectVault()
} catch (error) {
  console.error(report(error))
  process.exit(1)
}
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('請選用 1024 至 65535 的連接埠')
const server = dashboardServer(
  root,
  demo ? 'demo' : process.env.CAREER_VAULT !== undefined ? 'external' : 'selected',
)
server.on('error', () => {
  console.error(`無法使用本機連接埠 ${port}，請以 PORT 指定其他連接埠。`)
  process.exitCode = 1
})
server.listen(port, '127.0.0.1', () =>
  console.log(
    `Career Atlas · ${demo ? '示範庫 · 關閉後清除' : locationLabel(root)} · 私人查閱  http://127.0.0.1:${port}/`,
  ),
)
