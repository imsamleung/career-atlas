import { readFileSync } from 'node:fs'
import { dataset } from '../src/core/schema.ts'

// Only the bundled fictional example is read. Each caller gets its own records.
export function sample() {
  return dataset(JSON.parse(readFileSync(new URL('./demo.atlas.json', import.meta.url), 'utf8')))
}
