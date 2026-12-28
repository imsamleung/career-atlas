import { createHash } from 'node:crypto'

// Object key order is irrelevant. Array order (particularly the order of
// selected sentences) belongs to the record and must be preserved.
export function canonical(value: unknown) {
  return JSON.stringify(value, (_, obj) =>
    obj && typeof obj === 'object' && !Array.isArray(obj)
      ? Object.fromEntries(
          Object.keys(obj)
            .sort()
            .map((key) => [key, obj[key]]),
        )
      : obj,
  )
}
export function fingerprint(value: unknown) {
  return createHash('sha256').update(canonical(value)).digest('hex')
}
