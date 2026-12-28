import { atlasHome } from './paths.ts'
import { report, ensure } from './core/schema.ts'
import { dashboardServer, demoStore } from './http.ts'
import { Workspace } from './storage/workspace.ts'

const demo = process.argv[2] === '--demo'
const desktop = process.argv[2] === '--desktop'
const port = desktop ? 0 : Number(process.env.PORT ?? (demo ? 4318 : 4317))
try {
  ensure(
    desktop || (Number.isInteger(port) && port >= 1024 && port <= 65535),
    '請選用 1024 至 65535 的連接埠。',
  )
  const store = demo ? demoStore() : new Workspace(atlasHome())
  if (desktop) store.read()
  const server = dashboardServer(store, demo)
  server.once('error', () => {
    console.error(desktop ? '無法開啟本機服務。' : `無法使用本機連接埠 ${port}，請以 PORT 指定其他連接埠。`)
    if (server.listening) server.close()
    else store.close()
    process.exitCode = 1
  })
  function stop() {
    if (desktop) process.stdin.destroy()
    if (server.listening) server.close()
  }
  server.once('close', () => store.close())
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, stop)
  server.listen(port, '127.0.0.1', () => {
    const address = server.address()
    if (!address || typeof address === 'string') return stop()
    const url = `http://127.0.0.1:${address.port}/`
    if (desktop) {
      // The parent app owns the write end. Lost parent means no orphaned server.
      process.stdin.once('end', stop)
      process.stdin.once('error', stop)
      process.stdin.resume()
      process.stdout.write(url + '\n')
    } else console.log(`Career Atlas · ${demo ? '示範 · 關閉後清除' : '本機私人工作區'}  ${url}`)
  })
} catch (error) {
  console.error(report(error))
  process.exitCode = 1
}
