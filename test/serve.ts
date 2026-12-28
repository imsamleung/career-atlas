import { dashboardServer, demoStore } from '../src/http.ts'

// Each run starts in memory with fictional records, regardless of the user's environment.
const data = demoStore()
const server = dashboardServer(data)
server.once('close', () => data.close())
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => server.close())
server.listen(Number(process.env.PORT), '127.0.0.1')
