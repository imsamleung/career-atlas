import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { stringify } from 'yaml'
import { newVaultPath } from '../paths.ts'
import { guardText } from './disclosure.ts'
import { manifestName, formatVersion, vaultSchema } from './format.ts'
import { Library } from './library.ts'
import { requireValid } from './checks.ts'
import { DataError, ensure, line } from './schema.ts'
import { markdown, saveIndex } from './writing.ts'

const introduction = `# Career Vault

[經歷索引 · Index](INDEX.md) · [個人資料 · Profile](01-profile/profile.md) · [資料來源 · Sources](00-governance/decisions.md)

這是你的私人工作經歷庫。從 Career Atlas 的「新增紀錄」開始，先記錄一段任職和一句可核實的工作成果，再建立求職方向。所有資料均可在本目錄直接編輯。

表單及選句只在目前分頁暫存。關閉前請儲存需要的紀錄。外部編輯後，按「重新讀取資料」核對選句。升職時自行指定前職結束月份，兼任可以保留。網站另需匿名、送審、批准及提交。

This is a private collection. Add a role and a supported sentence, then select material for a job target. Use the Career Atlas application directory to run the following commands.

- \`npm start\` opens the local workspace.
- \`npm run index\` rebuilds the optional Markdown index.
- \`npm run check\` checks the selected collection.
- \`npm run -s career -- help\` lists the available commands.

For measured results, keep one \`{{measurement}}\` marker in the sentence. Verify the value, basis and full rendered sentence before setting \`measurement.verified_sentence\` in the achievement. Recheck any change in wording. See \`docs/standard.md\` and \`docs/maintenance.md\` in the Career Atlas installation for evidence, backups, Git history and recovery.

## Records

| Directory | Keep here |
| --- | --- |
| 01-profile | Display name, optional language levels and a separate private contact file |
| 02-employment | Employers, roles, dates and cross-project contributions |
| 03-projects | Project scopes, responsibilities and sentences grouped by employer |
| 04-skills | Canonical skill names and their usage boundaries |
| 05-education | Education, awards and academic projects |
| 06-evidence | Sources, attribution, review status and measurement limits |
| 07-positioning | Job targets that reference stable sentence IDs |
| 08-cv | Private selections pinned to Git commits |
| 09-website | Independent, anonymous case drafts and approval metadata |

Keep the original version history if you use Git. Each vault has its own ID. Only the generated index and temporary reports are replaceable. Back up original files and any important private exports separately. Do not publish this repository.
`

const decisions = `# Sources and decisions

Use stable IDs for gaps and their resolutions. Keep the same anchor when an item moves to Resolved. Only open IDs belong in \`gaps\`. Only resolved IDs belong in \`answer_ids\`.

## Open

| ID | Question |
| --- | --- |

## Resolved

| ID | Answer |
| --- | --- |

## Sources

| ID | Origin |
| --- | --- |
| \`owner\` | First-person account confirmed by the owner. This alone does not independently verify a result. |
`

export function createVault(
  input: string,
  displayName: string,
  zone = Intl.DateTimeFormat().resolvedOptions().timeZone,
) {
  const root = newVaultPath(input)
  const name = displayName.trim()
  ensure(
    name.length <= 100 && line.safeParse(name).success && !/[[\]#\x60*]/.test(name),
    '請提供用於履歷的顯示名稱。',
  )
  guardText([], [])(name, '顯示名稱')
  const manifest = vaultSchema.safeParse({ version: formatVersion, id: randomUUID(), timezone: zone })
  ensure(manifest.success, '請提供有效時區，例如 Europe/Paris。')
  try {
    mkdirSync(root, { mode: 0o700 })
  } catch {
    throw new DataError('無法建立新目錄，請核對權限及檔名。')
  }
  try {
    function write(file: string, text: string) {
      const path = join(root, file)
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
      writeFileSync(path, text, { flag: 'wx', mode: 0o600 })
    }
    write(manifestName, stringify(manifest.data))
    write(
      '.gitignore',
      '/local-only/\n/08-cv/exports/\n/09-website/build/\n*.sqlite*\n*.db*\n*.docx\n*.pdf\n*.zip\n.env*\n.DS_Store\n',
    )
    write('.gitattributes', '*.md text eol=lf\n*.yml text eol=lf\n')
    write('README.md', introduction)
    write('00-governance/decisions.md', decisions)
    write(
      '01-profile/profile.md',
      markdown(
        {
          type: 'profile',
          id: 'profile-owner',
          title: name,
          visibility: 'private',
          status: 'user-confirmed',
          source: 'owner',
        },
        '# ' + name,
      ),
    )
    const db = new Library(root)
    saveIndex(db)
    requireValid(db)
    return root
  } catch (error) {
    rmSync(root, { recursive: true, force: true })
    throw error
  }
}
