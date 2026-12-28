import { createHash } from 'node:crypto'
import { canonical } from '../shared/canonical.ts'

export { canonical }

export function fingerprint(value: unknown) {
  return createHash('sha256').update(canonical(value)).digest('hex')
}
