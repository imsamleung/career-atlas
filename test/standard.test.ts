import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Ajv2020 } from 'ajv/dist/2020.js'
import formats from 'ajv-formats'
import { appRoot } from '../src/paths.ts'
import { exchangeSpec, envelope, parseExchange } from '../src/core/schema.ts'
import { decode, planMerge } from '../src/core/exchange.ts'
import { Library } from '../src/core/library.ts'
import { atlasVersion } from '../src/version.ts'
import { maxExchangeBytes } from '../src/shared/transfer.ts'
import { example, sample } from './fixture.ts'

const schema = JSON.parse(readFileSync(join(appRoot, 'schema', 'atlas-v1.schema.json'), 'utf8'))
const validate = formats(new Ajv2020({ strict: true })).compile(schema)

describe('Single external exchange contract', () => {
  it('matches the published schema and build version exactly', () => {
    expect(schema).toEqual(exchangeSpec())
    expect(JSON.parse(readFileSync(join(appRoot, 'package.json'), 'utf8')).version).toBe(atlasVersion)
  })
  it.each(['first', 'demo', 'extend'])(
    'checks the real %s document with a separate strict 2020-12 validator',
    (name) => {
      const value = decode(readFileSync(join(appRoot, 'examples', name + '.atlas.json'), 'utf8'))
      expect(validate(value)).toBe(true)
      const { candidate } = planMerge(name === 'extend' ? new Library(example()) : null, 'offline', value)
      expect(validate(candidate!.data)).toBe(true)
      expect(new Library(JSON.parse(JSON.stringify(candidate!.data))).data).toEqual(candidate!.data)
    },
  )
  it.each([
    null,
    [],
    {},
    envelope,
    { ...envelope, claims: [] },
    { ...envelope, profile: { name: 'A', timezone: 'UTC' }, version: 2 },
    { ...envelope, profile: { name: 'A', timezone: 'UTC' }, format: 'other' },
    { ...envelope, profile: { name: 'A', timezone: 'UTC', secret: 'x' } },
    { ...envelope, skills: [{ id: 'example', name: 'x', group: 'y', source_path: '/tmp/x' }] },
    {
      ...envelope,
      roles: [
        { id: 'staff', title: 'Volunteer', employer_id: 'town', ongoing: true, start_date: '2021-02-29' },
      ],
    },
    { ...envelope, positions: [{ id: 'test', title: 'Test', primary: ['OC1', 'OC1'] }] },
    { ...envelope, positions: [{ id: 'test', title: 'Test', primary: ['oc1'] }] },
    { ...envelope, profile: { name: 'A\nB', timezone: 'UTC' } },
    { ...envelope, profile: { name: 'x'.repeat(141), timezone: 'UTC' } },
  ])('rejects bad shapes in both consumers, case %#', (value) => {
    expect(validate(value)).toBe(false)
    expect(() => parseExchange(value)).toThrow()
  })
  it.each(['path', 'workspace', 'workspaceId', 'approvals', 'editions', 'source_revision', 'directory'])(
    'refuses operational field %s',
    (key) => {
      const d = { ...sample(), [key]: [] }
      expect(validate(d)).toBe(false)
      expect(() => new Library(d)).toThrow('Career Atlas JSON v1')
    },
  )
  it('explicitly separates semantic validation from JSON Schema', () => {
    const value = {
      ...envelope,
      roles: [{ id: 'clerk', title: 'Clerk', employer_id: 'missing', ongoing: true }],
    }
    expect(validate(value)).toBe(true)
    expect(() => planMerge(new Library(example()), 'test', value)).toThrow('僱主不存在')
  })
  it('detects repeated names even with different escape encodings and nested arrays', () => {
    expect(() => decode('{"format":"a","for\\u006dat":"b"}')).toThrow('重複欄位')
    expect(() => decode('{"list":[{"id":1, "id":2}]}')).toThrow('重複欄位')
    expect(() => decode('{"__proto__":{}}')).toThrow('不支援')
    expect(decode(JSON.stringify({ quote: '"}: {', array: [{ id: '1' }, { id: '2' }] }))).toEqual({
      quote: '"}: {',
      array: [{ id: '1' }, { id: '2' }],
    })
    expect(() => decode('---\nname: Test\n---')).toThrow('JSON')
    expect(() => decode('界'.repeat(Math.ceil(maxExchangeBytes / 3)))).toThrow('8 MiB')
  })
  it('a minimal profile supports empty, private, non-technical workspaces', () => {
    const d = new Library({ ...envelope, profile: { name: '阿晴', timezone: 'Asia/Hong_Kong' } })
    expect(d.data.profile.languages).toEqual([])
    expect(d.jobs).toEqual([])
    expect(d.data.profile.status).toBe('needs-confirmation')
    expect(() => new Library({ ...envelope, profile: { name: 'A', timezone: 'Invalid/Zone' } })).toThrow(
      'profile.timezone',
    )
  })
})
