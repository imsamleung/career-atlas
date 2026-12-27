import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { describe, it, expect } from 'vitest'
import { appRoot, within } from '../src/paths.ts'
import { Library } from '../src/core/library.ts'
import { requireValid } from '../src/core/checks.ts'
import { resumeData } from '../src/core/selection.ts'
import { saveIndex } from '../src/core/writing.ts'
import { compose } from '../src/shared/compose.ts'
import { standard } from '../src/core/format.ts'
import { siteBundle } from '../src/core/disclosure.ts'
import { fixture } from './fixture.ts'

const guide = readFileSync(join(appRoot, 'docs/standard.md'), 'utf8')

describe('Career Vault v1 documentation', () => {
  it('builds both applications from the non-technical example, with no sample library or Git required', () => {
    const root = mkdtempSync(join(tmpdir(), 'atlas-spec-'))
    try {
      const blocks = [...guide.matchAll(/^### `([a-z0-9./-]+)`\n\n```(?:yaml|markdown)\n([\s\S]*?)^```$/gm)]
      expect(blocks.map((b) => b[1])).toEqual([
        'career-vault.yml',
        '01-profile/profile.md',
        '02-employment/harbour.md',
        '07-positioning/outreach.md',
      ])
      for (const [, file, text] of blocks) {
        const target = join(root, file)
        mkdirSync(dirname(target), { recursive: true })
        writeFileSync(target, text, { flag: 'wx' })
      }
      const db = new Library(root)
      expect(requireValid(db)).toContain('2 句素材')
      saveIndex(db)
      expect(requireValid(new Library(root))).toContain('1 個方向')
      const data = resumeData(db)
      expect(compose(data, 'resume', 'outreach').ids).toEqual(['HA1'])
      expect(compose(data, 'cv', 'outreach').ids).toEqual(['HA1', 'HA2'])
      expect(siteBundle(new Library(root, 'site'))).toEqual({ version: 1, projects: [] })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
  it('documents each supported record type and the public bundle contract', () => {
    const spec = standard()
    const kinds = Object.values(spec.folders).flat()
    expect(kinds.length).toBe(new Set(kinds).size)
    for (const kind of kinds) expect(guide).toContain('`' + kind + '`')
    const sample = JSON.parse(guide.split('```json\n')[1].split('\n```')[0])
    expect(sample.version).toBe(1)
    expect(Object.keys(sample.projects[0])).toEqual(['slug', 'title', 'description', 'featured', 'body'])
  })
  it('uses the documented measured result only with the exact reviewed wording', () => {
    const { dir, read, write, edit } = fixture()
    const evidence = guide.split('<a id="evidence"></a>')[1].split('```yaml\n')[1].split('\n```')[0]
    const source = '03-projects/north/ls-title-search.md'
    const path = '06-evidence/ls-search-performance.md'
    edit(
      '00-governance/decisions.md',
      '`sample-source` | Fictional source |',
      '`sample-source` | Fictional source |\n| `archive` | Workshop records |',
    )
    edit(
      source,
      'Improved title search by batching database reads.',
      'Raised participation by {{measurement}}.',
    )
    write(
      path,
      read(path).replace(
        /subject_id:[\s\S]*?\n---/,
        evidence.replaceAll('WA1', 'LS6').replace('project-wa', 'project-ls') + '\n---',
      ),
    )
    const result = compose(resumeData(new Library(dir, 'application')), 'resume', 'system-analyst')
    expect(result.packet.experience[0].projects.flatMap((p) => p.bullets)).toContain(
      'Raised participation by 18%.',
    )
    edit(source, 'Raised participation', 'Raised revenue')
    expect(() => requireValid(new Library(dir))).toThrow('verified_sentence')
  })
  it('keeps local guide links inside the standalone app', () => {
    for (const path of [
      'README.md',
      'docs/standard.md',
      'docs/development.md',
      'docs/maintenance.md',
      'docs/standalone.md',
    ]) {
      const guidePath = join(appRoot, path)
      const source = readFileSync(guidePath, 'utf8')
      for (const [, link] of source.matchAll(/\]\(([^)]+)\)/g)) {
        if (link.startsWith('http://127.0.0.1:')) continue
        const [name, anchor] = link.split('#')
        const target = name ? resolve(dirname(guidePath), name) : guidePath
        expect(within(appRoot, target) && existsSync(target), link).toBe(true)
        if (anchor) expect(readFileSync(target, 'utf8')).toContain('id="' + anchor + '"')
      }
    }
  })
})
