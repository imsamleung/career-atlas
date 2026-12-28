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
