import type { Snapshot, Edition } from '../shared/model.ts'
import type { State } from '../storage/workspace.ts'
import { checks } from './checks.ts'
import { caseProof, hasContact } from './disclosure.ts'
import { reference, resumeData } from './selection.ts'
import { ensure } from './schema.ts'

// Private notes are never part of a résumé or public case. Project only
// plain, non-contact lines into the browsing and search views.
function notes(text: string) {
  return text
    .split(/\r?\n/)
    .filter((row) => !hasContact(row) && !/\d+\s*[%％]/.test(row))
    .join('\n')
    .trim()
}
export function snapshot(
  state: State,
  versions: Edition[],
  location: Snapshot['location'] = 'local',
): Snapshot {
  const db = state.library
  ensure(db, '請先建立工作區。')
  const d = db.data
  const material = [
    ...d.projects,
    ...d.employers,
    ...d.education,
    ...d.academics,
    ...d.guides,
    ...d.reviews,
    ...d.positions,
    ...d.evidence,
  ]
  const selection = resumeData(db)
  const data: Snapshot = {
    location,
    workspaceId: state.id,
    timezone: d.profile.timezone,
    profileLanguages: d.profile.languages,
    revision: state.revision,
    versions,
    defaultPosition: d.profile.default_position ?? null,
    stamp: state.stamp,
    ...selection,
    ...checks(db, selection),
    employers: d.employers.map(reference),
    profileStatus: d.profile.status,
    profileGaps: d.profile.gaps,
    guides: d.guides.map((g) => ({ ...reference(g), claims: g.claim_ids })),
    academics: d.academics.map((a) => ({
      ...reference(a),
      skills: a.skill_ids,
      background: a.context_skill_ids,
    })),
    notes: Object.fromEntries(material.map((p) => [p.id, notes(p.notes)])),
    skillNotes: Object.fromEntries(d.skills.map((s) => [s.id, notes(s.note)])),
    sources: d.sources.map(({ id, title }) => ({ id, title: notes(title) || id })),
    reviews: d.reviews.map((item) => ({ ...reference(item), subjects: item.subject_ids })),
    pending: material.filter((r) => r.status !== 'user-confirmed' || r.gaps.length).map(reference),
    decisions: d.decisions
      .filter((r) => r.state === 'open')
      .map((r) => ({ code: r.id, description: notes(r.description) })),
    sites: d.cases.map((c) => {
      const approval = state.approvals.find((v) => v.id === c.id)
      const proof = caseProof(db, c.id)
      const ready = proof.eligible && approval?.digest === proof.digest
      return {
        slug: c.id,
        title: c.title,
        visibility: approval ? 'public' : 'private',
        project: c.project_id,
        claims: c.claim_ids,
        gaps: db.projectsById.get(c.project_id)!.gaps,
        reviewed: approval?.approved ?? null,
        ready,
        eligible: proof.eligible,
        issue: !proof.eligible
          ? '請先核對項目、僱主及原句。'
          : approval && !ready
            ? '來源有變，請重新審批。'
            : undefined,
      }
    }),
    evidence: d.evidence.map((e) => ({
      ...reference(e),
      subject: e.subject_id,
      claims: e.claim_ids,
      level: db.evidenceLevel(e),
      reviewed: e.reviewed_on,
      verified: db.evidenceLevel(e) === 'verified' ? e.verified_on : null,
      measured: !!e.measurement,
      evidenceRef: e.evidence_ref,
      review: d.reviews.find((r) => r.id === e.evidence_ref)?.id,
      details: notes(e.notes),
    })),
  }
  if (data.sites.some((c) => c.visibility === 'public' && !c.ready))
    data.health.push({ name: '網站授權', ok: false, info: '來源已變更，暫停公開輸出。' })
  return data
}
