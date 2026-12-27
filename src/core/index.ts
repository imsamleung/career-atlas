import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { reviewLabels, deliveryLabel, period, engagementSuffix } from '../shared/model.ts'
import { byRecent, type Library } from './library.ts'
import { type Doc } from './schema.ts'

function ranges(ids: string[]) {
  const runs: string[][] = []
  for (const id of ids) {
    const last = runs.at(-1)?.at(-1)
    const prefix = id.match(/^[A-Z]+/)![0]
    if (
      last &&
      last.match(/^[A-Z]+/)?.[0] === prefix &&
      Number(last.slice(prefix.length)) + 1 === Number(id.slice(prefix.length))
    )
      runs.at(-1)!.push(id)
    else runs.push([id])
  }
  return runs.map((run) => (run.length === 1 ? run[0] : run[0] + '–' + run.at(-1))).join('、')
}
function link(doc: Doc, label = doc.title, anchor = '') {
  return `[${label}](${doc.path}${anchor})`
}

export function createIndex(db: Library) {
  const doc = (file: string, label: string, hash = '') =>
    existsSync(join(db.root, file)) ? `[${label}](${file}${hash})` : label
  const lines = [
    '# 經歷索引',
    '',
    doc('README.md', '首頁') +
      ' · [任職與項目](#jobs) · [學歷](#education) · [成果與證據](#evidence) · [求職方向](#positions) · [技能反查](#skills) · [待覆核](#review)',
    '',
    '> 私人索引。此頁由原始紀錄產生，請在來源檔修改事實。在 Career Atlas 執行 `npm run index` 重建。',
  ]
  function section(anchor: string, name: string, info: string) {
    lines.push('', `<a id="${anchor}"></a>`, '## ' + name, '', info, '')
  }
  function row(...values: (string | undefined)[]) {
    lines.push('| ' + values.map((t) => t || '—').join(' | ') + ' |')
  }
  function table(...cols: string[]) {
    row(...cols)
    row(...cols.map(() => '---'))
  }
  section('jobs', '任職與項目', '月份只指任期。新增項目時可複製職位 ID。點選原句代號查閱分工和原文。')
  const anchors = new Set<string>()
  for (const job of db.jobs) {
    const engagement = engagementSuffix(job.engagement)
    const time = period({ start: job.start_date, end: job.end_date, ongoing: !!job.ongoing })
    lines.push(
      '### ' + link(job.employer) + ' · ' + job.title + engagement,
      '',
      time + '　`' + job.id + '`',
      '',
    )
    const sources = db.forRole(job)
    if (!sources.length) continue
    table('代號', '工作', '交付', '原句')
    for (const work of sources) {
      const claims = db.forWork(work).filter((c) => c.role === job)
      const ids = ranges(claims.map((c) => c.id))
      const project = work.type === 'project' ? work : null
      let code = project?.code
      if (code && !anchors.has(code)) {
        anchors.add(code)
        code = `<a id="p-${code.toLowerCase()}"></a>${code}`
      }
      row(
        code,
        link(work, project?.title ?? '跨項目工作'),
        project ? deliveryLabel(project.delivery_status) : '',
        ids && link(work, ids, '#cv-bullets'),
      )
    }
    lines.push('')
  }
  const unassigned = [...db.claims.values()].filter((c) => !c.role)
  if (unassigned.length)
    lines.push('**待分配職位**　' + unassigned.map((c) => link(c.work, c.id, '#cv-bullets')).join('、'), '')
  lines.push('<a id="education"></a>', '## 學歷與學業項目', '')
  for (const school of db.of('education').sort(byRecent)) {
    const projects = db.of('academic-project').filter((p) => p.education_id === school.id)
    lines.push('- ' + [link(school), ...projects.map((p) => link(p))].join(' · '))
  }
  section(
    'evidence',
    '成果與證據',
    '點選成果查看歸屬和量度方法，點選原句返回履歷素材。' +
      (existsSync(join(db.root, '06-evidence/README.md'))
        ? doc('06-evidence/README.md', '證據狀態說明')
        : ''),
  )
  table('成果', '所屬紀錄', '原句', '證據狀態')
  for (const item of db.of('achievement')) {
    const work = db.records.get(item.subject_id)!
    const ids = ranges(item.bullet_ids)
    row(
      link(item),
      link(work, work.type === 'project' ? work.code : work.title),
      ids && link(work, ids, '#cv-bullets'),
      db.evidenceLevel(item),
    )
  }
  lines.push('')
  for (const item of db.of('git-review').sort((a, b) => b.reviewed_on.localeCompare(a.reviewed_on)))
    lines.push('- ' + item.reviewed_on + ' · ' + link(item))
  section(
    'positions',
    '求職方向',
    '精簡版用首選，完整 CV 再加入增補。' +
      (existsSync(join(db.root, '08-cv/README.md')) ? doc('08-cv/README.md', '選材指南') : ''),
  )
  table('方向', '指令參數', '首選', 'CV 增補')
  const used = new Set<string>()
  for (const [key, p] of db.positions) {
    row(link(p), '`' + key + '`', p.bullet_ids.join('、'), p.cv_extra_ids.join('、'))
    for (const id of [...p.bullet_ids, ...p.cv_extra_ids, ...p.alternative_bullet_ids]) used.add(id)
  }
  const spare = [...db.claims.values()].filter((c) => !used.has(c.id))
  if (spare.length)
    lines.push('', '**尚未選入任何方向**　' + spare.map((c) => link(c.work, c.id, '#cv-bullets')).join(' · '))
  section(
    'skills',
    '技能反查',
    '按名稱排列。背景經驗不可列作個人技能。' +
      (db.skills.size ? doc('04-skills/catalog.md', '按類別看技能定義') : ''),
  )
  table('技能', '直接經驗', '原句', '學業或背景')
  for (const { id, name } of [...db.skills.values()].sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    const direct = db.jobs.filter((j) => j.skill_ids.includes(id)).map((j) => link(j.employer, j.title))
    const other: string[] = []
    for (const p of db.projects.values()) {
      if (db.projectSkills(p).includes(id)) direct.push(link(p, p.code))
      if (p.context_skill_ids.includes(id)) other.push(link(p, '背景 · ' + p.code))
    }
    for (const p of db.of('academic-project')) {
      if (p.skill_ids.includes(id) || p.context_skill_ids.includes(id))
        other.push(link(p, (p.skill_ids.includes(id) ? '學業' : '背景') + ' · ' + p.title))
    }
    const ids = [...db.claims.values()].filter((c) => c.skills.includes(id)).map((c) => c.id)
    row(name + ' `' + id + '`', direct.join('、'), ids.join('、'), other.join('、'))
  }
  section(
    'review',
    '待覆核',
    '紀錄狀態、證據核實及展示授權分開處理。' +
      doc('01-profile/contact.md', '聯絡資料') +
      '及私人選材版本另行核對。',
  )
  const todo = db.register.open.map((id) => `[${id}](00-governance/decisions.md#${id.toLowerCase()})`)
  lines.push('- 未決事項　' + (todo.join('、') || '無'))
  const drafts = [...db.projects.values()].filter((p) => p.status === 'draft')
  if (drafts.length)
    lines.push('- 項目草稿　' + drafts.map((p) => link(p, p.code + ' · ' + p.title)).join('、'))
  const pending = [...db.records.values()].filter(
    (d) => !['contact', 'cv-version'].includes(d.type) && d.status === 'needs-confirmation',
  )
  lines.push(
    '- ' + reviewLabels['needs-confirmation'] + '　' + (pending.map((d) => link(d)).join('、') || '無'),
  )
  const sites = db.of('website-project')
  lines.push(
    `- ${doc('09-website/README.md', '網站審批')} ${sites.length} 份案例，${sites.filter((d) => d.visibility === 'public').length} 份標為公開`,
  )
  for (const p of sites) lines.push('  - ' + link(p) + ' · ' + p.visibility)
  return lines.join('\n').replace(/\n{3,}/g, '\n\n') + '\n'
}
