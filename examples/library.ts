import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { Library } from '../src/core/library.ts'
import { saveIndex } from '../src/core/writing.ts'

// A fictional library programme. No test needs to discover or copy a user's files.
function record(type: string, id: string, title: string, fields = '', body = '', status = 'user-confirmed') {
  return `---
id: ${id}
type: ${type}
title: ${JSON.stringify(title)}
status: ${status}
visibility: private
source: sample-source
gaps: []
${fields}
---

# ${title}

${body}
`
}
function bullets(prefix: string, rows: [number, string, string][]) {
  return [
    '## CV bullets',
    '',
    '| ID | 英文原句 | 對應技能 |',
    '| --- | --- | --- |',
    ...rows.map(([number, line, skills]) => `| **${prefix}${number}** | ${line} | ${skills} |`),
  ].join('\n')
}
function project(
  code: string,
  client: string,
  title: string,
  owner: string,
  skills: string,
  rows: [number, string, string][],
  extra = '',
) {
  const [company, role] = owner.split('/')
  return record(
    'project',
    'project-' + code.toLowerCase(),
    client + ' ' + title,
    `code: ${code}
employer_id: employer-${company}
role_id: role-${company}-${role}
project_role: Engineer
private_terms: [${client}]
cv_title: ${title}
start_date: null
end_date: null
delivery_status: ${code === 'EV' ? 'in-development' : 'fully-launched'}
launch_date: null
skill_ids: [${skills}]
${extra}`,
    '## Scope\n\nWorked with librarians on ' + title + '.\n\n' + bullets(code, rows),
  )
}

const website = record(
  'website-project',
  'web-replace',
  'Catalogue improvements',
  `source_project_id: project-xx
source_revision: null
bullet_ids: []
slug: replace
description: A catalogue for regional reading rooms.
featured: false
reviewed_revision: null
reviewed_on: null`,
  'Readers can now find books across branches.',
  'draft',
).replace('gaps: []', 'gaps: [L02]')

function block(kind: string, content: string) {
  return '<a id="' + kind + '"></a>\n```markdown\n' + content.trim() + '\n```\n'
}
function populate(write: (path: string, text: string) => void) {
  write(
    'career-vault.yml',
    'version: 1\nid: 8539b28c-5db3-4e3a-a5ff-301422ba5e67\ntimezone: Asia/Hong_Kong\ndefault_position: system-analyst\n',
  )
  write('README.md', '# Sample archive\n')
  write('00-governance/README.md', '<a id="naming"></a>\n# Naming\n')
  write(
    '00-governance/decisions.md',
    `# Notes
| \`sample-source\` | Fictional source |
| <a id="l02"></a>L02 | Check permission |
## 已處理
| <a id="m06"></a>M06 | Review complete |`,
  )
  write(
    '01-profile/profile.md',
    record(
      'profile',
      'profile-example',
      'Morgan Lane',
      'full_name: Morgan Example Lane',
      '## Languages\n\n| Language | Proficiency |\n| --- | --- |\n| English | Fluent |',
    ),
  )
  write(
    '01-profile/contact.md',
    record(
      'contact',
      'contact-test',
      'Contact',
      'profile_id: profile-example\npreferred_fields: [email]\nemail: private@example.invalid',
      '',
      'draft',
    ),
  )
  write(
    '02-employment/north.md',
    record(
      'employer',
      'employer-north',
      'North Archive',
      `private_terms: []
roles:
  - id: role-north-senior
    title: Library Engineer
    start_date: "2025-01"
    end_date: null
    ongoing: true
    skill_ids: []
  - id: role-north-java
    title: Systems Developer
    start_date: "2023-08"
    end_date: "2024-12"
    ongoing: false
    skill_ids: []`,
    ),
  )
  write(
    '02-employment/cedar.md',
    record(
      'employer',
      'employer-cedar',
      'Cedar Studio',
      `private_terms: []
roles:
  - id: role-cedar-consultant
    title: Application Assistant
    start_date: "2021-03"
    end_date: "2023-06"
    ongoing: false
    skill_ids: [java]`,
      bullets('ST', [[1, 'Helped run the annual book fair.', '—']]),
    ),
  )
  write(
    '02-employment/haven.md',
    record(
      'employer',
      'employer-haven',
      'Haven Reading Room',
      `private_terms: []
roles:
  - id: role-haven-intern
    title: Assistant
    engagement: internship
    start_date: "2020-05"
    end_date: "2020-07"
    ongoing: false
    skill_ids: []`,
    ),
  )
  write(
    '03-projects/north/bk-catalogue.md',
    project(
      'BK',
      'Wren',
      'Catalogue Upgrade',
      'north/java',
      'java, crm, database',
      Array.from({ length: 11 }, (_, i) => [
        i + 1,
        `Checked catalogue collection ${i + 1} for indexing errors.`,
        i === 5 ? 'crm' : i === 9 ? 'database' : 'java',
      ]),
      `additional_role_ids: [role-north-senior]
bullet_role_ids:
  BK9: role-north-senior
  BK10: role-north-senior
  BK11: role-north-senior
cv_titles_by_role:
  role-north-senior: Catalogue Maintenance
exclusive_groups: [[BK2, BK6]]
git_review: review-books-20261222#books`,
    ),
  )
  write(
    '03-projects/north/ev-events.md',
    project(
      'EV',
      'Acorn',
      'Reading Events',
      'north/senior',
      'java, analysis, writing',
      [
        [1, 'Mapped the registration process.', 'analysis'],
        [2, 'Wrote acceptance criteria for librarians.', 'writing'],
        [4, 'Built a booking form for reading groups.', 'java'],
        [7, 'Implemented online registration for library events.', 'java'],
        [10, 'Reviewed generated descriptions before publication.', 'writing'],
        [11, 'Documented the booking rules with librarians.', 'analysis, writing'],
      ],
      'exclusive_groups: [[EV4, EV7]]\ngit_review: review-books-20261222#events',
    ),
  )
  write(
    '03-projects/north/ls-title-search.md',
    project(
      'LS',
      'Pebble',
      'Title Search',
      'north/senior',
      'java, sql',
      [
        [4, 'Designed the title index.', 'sql'],
        [5, 'Indexed branch locations.', 'sql'],
        [6, 'Improved title search by batching database reads.', 'java, sql'],
        [7, 'Added author suggestions.', 'java'],
        [8, 'Tested spelling variations.', 'java'],
      ],
      'git_review: review-books-20261222#search',
    ),
  )
  write(
    '03-projects/north/ex-exhibits.md',
    project('EX', 'Falcon', 'Exhibits', 'north/java', 'java', [
      [12, 'Maintained an exhibit catalogue.', 'java'],
      [13, 'Worked with a team to organise three exhibitions.', '—'],
    ]),
  )
  write(
    '03-projects/cedar/lo-library-loans.md',
    project(
      'LO',
      'Clover',
      'Loans',
      'cedar/consultant',
      'java, spring-boot, azure-ad, api',
      [
        [2, 'Built the loan API for branch staff.', 'java, spring-boot, azure-ad'],
        [3, 'Connected the portal to the loans API.', 'api'],
      ],
      'context_skill_ids: [angular]',
    ),
  )
  write(
    '03-projects/cedar/rs-returns.md',
    project(
      'RS',
      'Lantern',
      'Returns',
      'cedar/consultant',
      'sql',
      [
        [2, 'Checked return records against the catalogue.', 'sql'],
        [3, 'Added reports for expired loans.', 'sql'],
      ],
      'context_skill_ids: [spring-boot, spring-services]',
    ),
  )

  const skills: Record<string, string> = {
    java: 'Java',
    sql: 'SQL',
    analysis: 'Analysis',
    writing: 'Writing',
    api: 'API integration',
    crm: 'Salesforce',
    database: 'Oracle Database',
    'spring-boot': 'Spring Boot',
    'spring-services': 'Spring Boot microservices',
    'azure-ad': 'Azure AD',
    angular: 'Angular',
    python: 'Python',
    design: 'Studio Art',
  }
  const skillTable = Object.entries(skills)
    .map(([id, title]) => '| `' + id + '` | ' + title + ' | — |')
    .join('\n')
  write(
    '04-skills/catalog.md',
    record(
      'skill-catalog',
      'catalog',
      'Skill list',
      '',
      '## Tools\n\n| ID | 名稱 | 使用範圍或備註 |\n| --- | --- | --- |\n' + skillTable,
    ),
  )
  write(
    '04-skills/assistance.md',
    record(
      'practice',
      'practice-ai',
      'Assisted writing',
      'skill_ids: [writing]',
      '## Practice\n\n[EV10](../03-projects/north/ev-events.md#cv-bullets)\n\n## 私人估算\n\n70%',
    ),
  )
  write(
    '05-education/bay.md',
    record(
      'education',
      'education-bay',
      'Bay School',
      `qualification: Diploma in Computing
start_date: "2018-09"
end_date: "2020-06"
programme_code: SAMPLE123
classification: null
cgpa: 3.87 / 4.0
cv_award_ids: [award-team]`,
    ),
  )
  write(
    '05-education/bay-map.md',
    record(
      'academic-project',
      'student-map',
      'Community Map',
      `education_id: education-bay
start_date: null
end_date: null
skill_ids: [python]
context_skill_ids: [design]`,
    ),
  )
  write('06-evidence/README.md', '# Evidence\n')
  write(
    '06-evidence/bay-team-award.md',
    record(
      'achievement',
      'award-team',
      'Design Prize',
      `subject_id: student-map
event_name: Bay Fair
award_year: "2020"
recipient_type: team
bullet_ids: []
evidence_status: corroborated
evidence_ref: sample-source`,
    ),
  )
  write(
    '06-evidence/2026-12-22-books-git-review.md',
    record(
      'git-review',
      'review-books-20261222',
      'Technical review',
      'reviewed_on: "2026-12-22"',
      `<a id="books"></a>
[Catalogue](../03-projects/north/bk-catalogue.md)
<a id="events"></a>
[Events](../03-projects/north/ev-events.md)
<a id="search"></a>
[Search](../03-projects/north/ls-title-search.md)`,
    ),
  )
  write(
    '06-evidence/ls-search-performance.md',
    record(
      'achievement',
      'result-search',
      'Search evidence',
      `subject_id: project-ls
bullet_ids: [LS6]
evidence_status: corroborated
evidence_ref: review-books-20261222
git_review: review-books-20261222#search`,
      'The change is recorded. No time was measured.',
    ),
  )
  write(
    '06-evidence/ex-group-counts.md',
    record(
      'achievement',
      'result-exhibition',
      'Exhibition evidence',
      `subject_id: project-ex
bullet_ids: [EX13]
evidence_status: corroborated
evidence_ref: sample-source`,
      'Exhibitions delivered as a team.',
      'needs-confirmation',
    ),
  )
  const choices = [
    ['system-analyst', 'EV11, EV2, LS6', 'LS7', 'analysis, writing, java', 'EV11'],
    ['java-backend', 'LO2, LO3, LS6, BK6, BK10', 'EX12', 'api, crm, database, java', 'LO2'],
    ['technical-lead', 'LS4, EV7, EX13', 'LS8', 'java, sql', 'LS4'],
    ['editor', 'EV2, EV10', 'LS7', 'writing', 'EV2'],
    ['reporting', 'RS2, LO3', 'ST1', 'sql, api', 'RS2'],
    ['catalogue', 'BK10, BK2', 'LS7', 'database, java', 'BK10'],
  ]
  for (const [key, primary, extra, skills, support] of choices) {
    write(
      '07-positioning/' + key + '.md',
      record(
        'positioning',
        'position-' + key,
        key.replaceAll('-', ' '),
        `skill_ids: [${skills}]
bullet_ids: [${primary}]
cv_extra_ids: [${extra}]
alternative_bullet_ids: []
summary: Library specialist with experience in reader services.
summary_ids: [${support}]`,
        'Choose examples of reader services.',
        'draft',
      ),
    )
  }
  write('08-cv/README.md', '# Selecting examples\n')
  write('09-website/README.md', record('navigation', 'navigation', 'Site', 'routes: []'))
  write(
    '09-website/catalogue.md',
    website
      .replace('slug: replace', 'slug: catalogue')
      .replace('project-xx', 'project-ls')
      .replace('web-replace', 'web-catalogue')
      .replace('bullet_ids: []', 'bullet_ids: [LS6]'),
  )
  write(
    '10-templates/README.md',
    [
      block(
        'employer',
        record(
          'employer',
          'employer-replace',
          'Example Studio',
          `private_terms: []
roles: [{ id: role-replace, title: Editor, start_date: null, end_date: null, ongoing: null, skill_ids: [] }]`,
          '',
          'draft',
        ),
      ),
      block(
        'project',
        project('XX', 'Garden', 'New Project', 'replace/placeholder', '', [[1, 'Reviewed an example.', '—']])
          .replace('status: user-confirmed', 'status: draft')
          .replace('role-replace-placeholder', 'role-replace')
          .replace('private_terms: [Garden]', 'private_terms: []')
          .replace('fully-launched', 'null'),
      ),
      block(
        'achievement',
        record(
          'achievement',
          'achievement-replace',
          'Example evidence',
          'subject_id: project-xx\nbullet_ids: [XX1]\nevidence_status: needs-confirmation',
          '',
          'draft',
        ),
      ),
      block('skill', '| `replace-id` | Example tool | — |'),
    ].join('\n'),
  )
  write(
    '10-templates/outputs.md',
    [
      block('website-project', website),
      block(
        'positioning',
        record(
          'positioning',
          'position-replace',
          'Example role',
          'skill_ids: []\nbullet_ids: []',
          '',
          'draft',
        ),
      ),
      block(
        'cv-version',
        record(
          'cv-version',
          'version-replace-resume-YYYY-MM-DD-v01',
          'Example version',
          'format: resume\nposition_id: position-replace\nsource_revision: null\nselected_on: null\nbullet_ids: []',
          '',
          'draft',
        ),
      ),
    ].join('\n'),
  )
}

export function sample() {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-sample-'))
  const dispose = () => rmSync(dir, { force: true, recursive: true })
  try {
    populate((file, text) => {
      const path = join(dir, file)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, text, { flag: 'wx' })
    })
    saveIndex(new Library(dir))
    return { dir, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}
