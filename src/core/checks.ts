import { compose, SelectionError } from '../shared/compose.ts'
import { cvPositions, type Check } from '../shared/model.ts'
import { resumeData } from './selection.ts'
import { DataError, collectionNames } from './schema.ts'
import type { Library } from './library.ts'

export function checks(db: Library, data = resumeData(db)) {
  const problems: string[] = []
  const positions = cvPositions(data)
  for (const p of positions) {
    try {
      compose(data, 'cv', p.key, p.primary, { includeJobs: [], omitSchools: [] })
    } catch (error) {
      if (!(error instanceof SelectionError)) throw error
      problems.push(p.title)
    }
  }
  const recordCount = 1 + collectionNames.reduce((n, k) => n + db.data[k].length, 0)
  const disputed = db.data.evidence.filter((v) => v.evidence_status === 'disputed')
  const health: Check[] = [
    { name: '格式與交叉引用', ok: true, info: recordCount + ' 項資料的代號與歸屬已核對' },
    {
      name: '履歷選材',
      ok: positions.length ? !problems.length : null,
      info: problems.length
        ? problems.join('、') + ' 有待辦或來源未就緒'
        : data.positions.length
          ? data.positions.length + ' 個方向的預設選句可生成 CV'
          : positions.length
            ? '第一份 CV 可預覽'
            : '尚未有可用原句，未進行履歷生成檢查',
    },
    {
      name: '工作與技能',
      ok: true,
      info: db.jobs.length + ' 段任職、' + db.projects.size + ' 個項目及 ' + db.skills.size + ' 項技能',
    },
    {
      name: '證據爭議',
      ok: !disputed.length,
      info: disputed.length ? disputed.map((e) => e.id).join('、') + ' 暫停使用' : '未有標為爭議的佐證',
    },
  ]
  for (const [id, info] of db.measurementIssues) health.push({ name: '量度值 · ' + id, ok: false, info })
  return { health, recordCount }
}
export function requireValid(db: Library) {
  const { health, recordCount } = checks(db)
  const failed = health.filter((c) => c.ok === false)
  if (failed.length) throw new DataError(failed.map((c) => c.name + ' · ' + c.info).join('\n'))
  return (
    (health.find((c) => c.name === '履歷選材')?.ok ? '通過 · ' : '資料檢查通過，尚未測試履歷生成 · ') +
    recordCount +
    ' 項資料 · ' +
    db.jobs.length +
    ' 段任職 · ' +
    db.projects.size +
    ' 個項目 · ' +
    db.claims.size +
    ' 句素材 · ' +
    db.skills.size +
    ' 項技能 · ' +
    db.positions.size +
    ' 個方向'
  )
}
