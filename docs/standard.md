# Career Vault v1

One directory represents one person's private experience. A record stores a fact once. Positions reference sentences, evidence refers to the same IDs, and applications select material at read time. The format is independent of the application's installation path, Git remote, operating system account and industry.

[Start](../README.md) · [Working example](#example) · [Record types](#records) · [Evidence](#evidence) · [Outputs](#outputs) · [Compatibility](#compatibility) · [Maintenance](maintenance.md)

## Contract

- Use UTF-8 text with LF or CRLF. Write plain YAML in `career-vault.yml` and a single YAML front matter block between `---` lines in each record. Each Markdown body has exactly one `# ` heading identical to `title`. Duplicate YAML keys, aliases, unknown fields and symbolic links in input directories fail validation.
- The minimum vault has **two files**, `career-vault.yml` and `01-profile/profile.md`. A valid empty vault has no invented roles, skills, achievements or job targets. Other folders can be created as needed.
- `version` is the integer `1`. Assign a fresh UUID to `id` when creating a new vault. Keep it through moves and backups. `timezone` is a time zone accepted by Node's Intl implementation, such as `Europe/Paris`. `default_position` is optional and names a target's filename stem. It must exist if set.
- Run `npm run -s career -- schema` without any vault to obtain `name`, `version`, `folders` and two JSON Schema 2020-12 documents, `manifest` and `record`. Apply each schema to the **parsed YAML object**. The envelope itself is not a JSON Schema. Required fields and supported types come directly from [the manifest](../src/core/format.ts) and [record definitions](../src/core/schema.ts).
- Schema alone cannot validate file paths, semantic conditions, rendered Markdown, time zones, Git history or links between records. Run `npm run check` against the selected collection. Diagnostics identify the file or field where possible.
- Normal reads accept CRLF and LF. A Git pin compares the actual file with the committed content. Keep a consistent checkout format, preferably LF. New vaults set LF in `.gitattributes`. Review any line-ending change before approving or pinning.

<a id="example"></a>
## A small working collection

The following four files produce a résumé and a full CV. They are [tested together](../test/standard.test.ts). The name, employer, dates and IDs are fictional. Use `npm run init -- ../career-vault "Your Name" Europe/Paris` from the application to create your own first two files. Keep the generated UUID. The following example omits optional guides and index.

### `career-vault.yml`

```yaml
version: 1
id: 17831733-4650-40f2-89e8-f4b5fca48cff
timezone: Europe/Paris
default_position: outreach
```

### `01-profile/profile.md`

```markdown
---
id: profile-owner
type: profile
title: Alex Taylor
status: user-confirmed
visibility: private
source: owner
---

# Alex Taylor

## Languages

| Language | Proficiency |
| --- | --- |
| English | Fluent |
```

### `02-employment/harbour.md`

```markdown
---
id: employer-harbour
type: employer
title: Harbour Arts Society
status: user-confirmed
visibility: private
source: owner
roles:
  - id: role-harbour-01
    title: Community Coordinator
    start_date: "2023-06"
    end_date: "2025-11"
    ongoing: false
    skill_ids: []
---

# Harbour Arts Society

## CV bullets

| ID | Sentence | Skills |
| --- | --- | --- |
| **HA1** | Coordinated weekend workshops with local artists for first-time visitors. | — |
| **HA2** | Trained volunteer hosts to guide visitors through the exhibition. | — |
```

### `07-positioning/outreach.md`

```markdown
---
id: position-outreach
type: positioning
title: Community Outreach
status: draft
visibility: private
source: owner
skill_ids: []
bullet_ids: [HA1]
cv_extra_ids: [HA2]
---

# Community Outreach
```

Select the collection in Career Atlas. A new index is optional. Rebuild an existing one after editing a record.

```sh
npm run use -- ../career-vault
npm run index
npm run check
npm run -s career -- find HA1
npm run -s career -- resume outreach
npm run -s career -- cv outreach --json
```

Only HA1 is in the résumé. Both sentences are in the CV. No extra project, skills list, contact file, evidence table or Git repository is required for this example.

<a id="records"></a>
## Record types and identity

Keys follow `^[a-z0-9]+(?:-[a-z0-9]+)*$`. Choose short stable keys based on purpose. Human titles may contain Unicode and may repeat. Record and role IDs are unique across the vault. Use lowercase slugs as Markdown filenames. Project files have exactly one subdirectory. A job change never changes an existing sentence ID.

| Path inside the vault | Record type | Role and relationships |
| --- | --- | --- |
| `01-profile/profile.md` | `profile` | The display name is `title`. Optional `full_name` stays private. Use the optional language table above. |
| `01-profile/contact.md` | `contact` | Optional, linked by `profile_id`. Use `contact` or `contact-<key>` for its ID. Pick populated `preferred_fields` from `email`, `phone`, `linkedin` and `github`. Full checks read this file. Application and web exports omit it. |
| `02-employment/<company>.md` | `employer` | ID `employer-<company>`. Add roles for promotions or returns. A self-employed professional may use their practice as the employer. |
| `03-projects/<company>/<code>-<purpose>.md` | `project` | Lowercase code in path, uppercase `code` in YAML. Use a permanent ID such as `project-wa`. Link `employer_id` and `role_id`. |
| `04-skills/catalog.md` | `skill-catalog` | One optional catalogue of skill keys, display names and scope notes. |
| `04-skills/<key>.md` | `practice` or `capabilities` | Optional practice notes and interview examples. `practice` includes `skill_ids`. Link to sources. |
| `05-education/<key>.md` | `education` | ID `education-<key>`. Use `title` for school, `qualification` for degree. Optional classification, `cgpa` with denominator and `cv_award_ids`. |
| `05-education/<school-key>-<topic>.md` | `academic-project` | `education_id`, direct and contextual skills. Academic work remains separate from employment. |
| `05-education/<key>.md` | `credential-note` | Private reference for a credential or supporting document. |
| `06-evidence/<subject-key>-<topic>.md` | `achievement` | Link one subject and its sentences. For a project use its lowercase code, for an employer or school its filename stem, for academic work use the education key. |
| `06-evidence/YYYY-MM-DD-<topic>.md` | `git-review` | Optional review with matching `reviewed_on`. A `git_review` reference uses `record-id#anchor`. Include a local link to the reviewed subject under the explicit HTML anchor. |
| `07-positioning/<target>.md` | `positioning` | ID `position-<target>`. Select sentences and candidate skills. No fixed occupation list. |
| `08-cv/<target>-<format>-YYYY-MM-DD-v01.md` | `cv-version` | Immutable private selection tied to a source commit. Generated with `--manifest`. |
| `09-website/README.md` | `navigation` | Optional private site plan with distinct `routes` containing `path` and `label`. |
| `09-website/<slug>.md` | `website-project` | Separate anonymous copy, review history and permission. |

### Common fields

`type`, `id`, `title`, `status` and `visibility` are required. Status is `draft`, `needs-confirmation` or `user-confirmed`. Visibility is `private` except during the website review process. Owner confirmation records authorship, without implying external verification or publication rights.

Use `source: owner` for an account you can personally confirm. Non-drafts require a registered source except for editions and web cases. Other optional fields include `additional_sources`, `source_lines`, `confirmed_on`, `gaps` and `answer_ids`. Use `null` only on nullable fields, `[]` for an empty list. Unknown dates stay unknown. Use quoted ISO months or dates for participation and complete dates for reviews and verification.

### Roles, projects and names

A role has `id`, `title`, `start_date`, `end_date`, `ongoing` and `skill_ids`. Ordinary employment can omit `engagement`. Other choices are `part-time`, `contract`, `freelance`, `self-employed`, `internship` and `volunteer`. `ongoing: true` requires `end_date: null`. Use the actual title held during each period.

When a sole trader uses their own name as the employer, mark the relevant role `engagement: self-employed`. Only an exact match with the profile display name after Unicode, case and whitespace normalization is allowed. The exception does not cover client names, private aliases, other employers, sentences or website copy. The form rejects a repeated role with the same employer, normalized title, engagement, start and end months and current status. It shows overlapping roles in the preview. Only an explicit end month closes a previous current role.

A project additionally requires `start_date`, `end_date`, `skill_ids` and `cv_title`. Project dates describe the owner's involvement. Record delivery independently as `completed`, `in-progress`, `paused`, `cancelled`, `in-development`, `fully-launched` or `null`. Launch dates apply only to `fully-launched`. Use either `launch_date` or `approximate_launch_month`. Optional `project_role`, `core_phase` and private `attributes` describe domain details. Use slug keys and plain text or lists of text in `attributes`. Legacy `java_targets` and `java_version` remain accepted.

Participation must overlap every assigned role. Each known participation interval and core phase must fit within one continuous span of those roles. Adjacent and overlapping roles form a single span. A month can refer to any day in that month. Unknown endpoints remain open. A launch date may follow the owner's departure. For genuinely separate periods of work, record the periods and assignments separately without inventing continuous service.

For two projects called “Annual Exhibition”, use separate codes, such as `03-projects/harbour/wa-annual-exhibition.md` and `03-projects/centre/eb-annual-exhibition.md`. Link using the permanent IDs. Codes use two or more uppercase letters. A code or employer sentence prefix belongs to one record. Preserve it through renames. Reserve historical IDs even after retirement. A later phase of the same project generally belongs in that record.

Keep an internal name in `title`. Write an anonymous description in `cv_title` and list client names, aliases and internal identifiers in `private_terms` on the project or employer. A display alias alone cannot prevent disclosure elsewhere. Review all output text before sharing.

### Sentences, skills and attribution

- Add a `## CV bullets` table to an employer or project. The three column headings are `ID | Sentence | Skills` or `ID | 英文原句 | 對應技能`. Bold each ID, one per line, using uppercase letters followed by digits. Project prefixes match `code`. The last cell contains comma-separated skill keys or an em dash `—`.
- One employer role is implicit. More than one requires `bullet_role_ids` for the sentences used in a CV. Project sentences default to `role_id`. Add `additional_role_ids`, `bullet_role_ids` and optional `cv_titles_by_role` to allocate work across promotions. For alternate accounts of one result, set `exclusive_groups: [[WA1, WA2]]`.
- Define a skill once under a `## Group` heading in the catalogue. Use a three-column table and backticks around each ID. `skill_ids` indicates direct use. `context_skill_ids` on projects identifies background exposure. The two lists are disjoint. A sentence can reference direct project or role skills only.
- Project search, filters, the skills matrix, the index and SQLite count both declared direct project skills and skills explicitly tagged on that project's validated sentences. A role skill alone does not count for a project. The application still includes only target skills supported by the selected sentences.
- In the entry form, sentences and summaries use single lines. Contributions, evidence notes and anonymous bodies accept plain paragraphs up to 800 characters. Tables, headings, dividers, code fences and Markdown link destinations are rejected in those form fields. Existing Markdown files can use their documented sections.
- Headings such as `## Private`, `## Internal`, `## Confidential` and `## 私人` keep those notes out of the dashboard's note preview. Treat the entire vault as private, including notes and metadata. Never place secrets in titles or CV sentences.

```markdown
## Outreach

| ID | Name | Notes |
| --- | --- | --- |
| `facilitation` | Facilitation | Led participant workshops. |
```

<a id="evidence"></a>
## Sources and evidence

The optional `00-governance/decisions.md` file registers source keys and questions. Reserve `owner` for the person's own account. List each additional source in the Sources table with backticks around the key. Use one `## Resolved` or `## 已處理` heading. Questions above it are open. Move resolved entries below it without changing the anchor. Reference open IDs in `gaps` and answers in `answer_ids`.

```markdown
## Open

| ID | Question |
| --- | --- |
| <a id="h01"></a>H01 | Which period did the survey cover? |

## Resolved

| ID | Answer |
| --- | --- |

## Sources

| ID | Origin |
| --- | --- |
| `archive` | Archived attendance records |
```

An achievement references `subject_id` and `bullet_ids`, with `evidence_status` set to `needs-confirmation`, `pending-review`, `corroborated`, `verified` or `disputed`. A dispute requires an open gap and blocks those sentences. Partial corroboration and verification require `evidence_ref` pointing to a registered independent source or Git review. A verified result requires `verified_on`. Do not treat a team result as a personal outcome. Academic awards need explicit references, recipient type, event name, year and supporting evidence.

For Git-based corroboration or verification, set both `evidence_ref: review-events` and `git_review: review-events#attendance` on the achievement. Substitute the actual review ID and anchor. The review must be `user-confirmed` with no gaps. Its unique `<a id="attendance"></a>` section must contain a relative Markdown link to the exact subject before the next explicit anchor. A project can reference a later review separately. A registered independent source such as `archive` does not require a Git review. An open question belongs in `gaps` until its answer moves to the resolved section. Only then may the same ID appear in `answer_ids`.

Unqualified percentages are rejected in application text. An optional `measurement` is the single numeric value for one verified sentence. Keep the literal marker `{{measurement}}` once in that sentence, for example `Raised participation by {{measurement}}.` Store the following fields in its achievement record. The subject, employer and achievement must be owner-confirmed. The measurement needs a unique matching sentence, a documented basis, a registered source other than `owner` and a verification date. The tool checks these fields. The owner checks the evidence itself.

```yaml
subject_id: project-wa
bullet_ids: [WA1]
evidence_status: verified
evidence_ref: archive
verified_on: "2025-07-15"
measurement:
  bullet_id: WA1
  value: "18%"
  basis: Matched attendance counts for twelve workshops in each season.
  verified_sentence: "Raised participation by 18%."
```

Write the value as a quoted unsigned decimal with one to seven integer digits, up to four decimal places and an optional percent sign. State other units in the sentence. Edit the marker and evidence together in Markdown. The entry form accepts plain sentences without braces. The final sentence is checked again for private names and contact patterns after substitution. Keep unsupported estimates in private notes. A measurement never grants website approval.

`verified_sentence` is a private record of the full wording the owner checked. It must match the result of replacing the marker with `value` exactly, including punctuation. Older v1 records without this field still parse. A missing match, changed wording or a dispute withholds the substitution and blocks the affected selection. Other valid selections remain usable. The full check reports outstanding measurement issues even outside default selections. Never bulk-fill this field. Recheck the scope, source, calculation and attribution before updating it and `verified_on`. To withdraw verification, change the evidence status, clear `verified_on` and, for a dispute, link an open gap.

<a id="outputs"></a>
## Selection and disclosure

### Applications

Set `bullet_ids` to the primary selection, `cv_extra_ids` to additions and `alternative_bullet_ids` to replacements. The lists must be disjoint. `summary` requires `summary_ids` drawn from the primary list. If any supporting sentence is removed, the summary is dropped. Only preferred skills supported by the selected sentences appear.

`resume` includes roles with selected sentences. `cv` includes all roles and the extra selection by default. Explicit IDs replace the entire selection. The CLI and UI use [the same composition rules](../src/shared/compose.ts). Both produce private, English-oriented drafts. Draft sources, unresolved gaps, disputed claims, missing attribution and incompatible combinations can block output. Pending confirmation produces a warning. Read standard error when redirecting command output.

`--json` returns `name`, `summary`, `skills`, `experience`, `education` and `languages`. Real employer names are present. No contact file is included. Confirmed contact details can be added separately when finalizing an application.

Use the editor's print button to recheck the current sources before printing. The browser shortcut prints the open view without that check. The editor requests the document title `Resume` or `CV` and uses system fonts for print. Check the saved PDF for page breaks, browser headers and URLs before sending it. See the [print checklist](maintenance.md#print).

Education displays a range when both dates are known, `Jun 2025` for an end month alone and `Started Sep 2023` for a start month alone. With neither date, the period is omitted. The tool never infers present enrolment.

For reproducible selections, initialize Git in the **private vault** and commit its sources. `--manifest` requires clean `career-vault.yml` and source folders 00–07. It prints a private Markdown selection with the source Git revision, local selection date, format, target and ordered IDs. Save it under `08-cv/` using the suggested filename and commit it separately. It records the chosen source material. Preserve a separate copy of the final delivered file if you need exact typography or later edits.

The tool also compares the required application files against the Git tree, including the decisions register when present. A clean Git status alone can miss ignored evidence. The contact file is never read for composition or required in that tree comparison. If a required source is absent, inspect its privacy requirements and ignore rules. The tool never stages it. A new selection must compose successfully. After the first commit of a manifest, its ID, date, format, position, source revision and ordered sentence IDs are fixed. Generate a new edition for changes. Retired edition numbers are skipped in available history.

### Anonymous website output

1. Create `09-website/<slug>.md` as `private` with a plain text title, description and Markdown body beginning with the title as H1. Provide `source_project_id`, `bullet_ids` from that project, `slug` and `featured`. Start `source_revision`, `reviewed_revision` and `reviewed_on` at `null`.
2. Commit a confirmed source project. Pin its commit in `source_revision`, switch the case to `public-review`, check the full anonymous content, then commit that version separately.
3. Only after explicit permission, set `visibility: public`, `status: user-confirmed`, `gaps: []`, `reviewed_revision` to the actual review commit and `reviewed_on` to the approval date. Commit again. An uncommitted approval, a changed source, blocked sentences or changed display fields will prevent release. Revoke by returning to `private` and clearing both review fields.
4. Use `npm run -s career -- site <slug>` for one approved record or `npm run -s career -- site --bundle` for a website. The plain `site` command is a **private** review list. For each `public` record it reports whether release is currently allowed or suspended, with the reason. A consumer must check the bundle exit status, use plain text rendering and replace the full set on successful import, including an empty set after revocation. A local export cannot retract already published copies.

The checker examines the entire displayed body, including names split across soft line breaks. Human review is still necessary for indirect identifiers. `npm run check` also checks currently public pages against their committed approval. An unreadable case pauses the portfolio in the dashboard. It never produces a partial release. The separate résumé export does not depend on the website folder's Markdown.

```json
{
  "version": 1,
  "projects": [
    {
      "slug": "gallery-workshops",
      "title": "Gallery workshops",
      "description": "A programme for first-time visitors.",
      "featured": false,
      "body": "Coordinated artist-led weekend sessions."
    }
  ]
}
```

Each element has exactly those five fields. The envelope contains no profile, private file paths, Git IDs, evidence, contact details or internal keys. An empty approved set returns `{"version":1,"projects":[]}`. The independent site needs only this successful export. Never grant the site access to the vault or résumé JSON.

<a id="compatibility"></a>
## Compatibility and maintenance

The version identifies the data contract independently of the application version. Keep existing IDs on edits. Unsupported manifest versions are rejected before writes. For a migration, back up the directory and Git history, validate on a copy, compare IDs and outputs, then select the new location. Changing a version number alone does not migrate data.

`README.md`, `INDEX.md`, `00-governance/` and the optional seven-template pack under `10-templates/` are supporting material. The [reader](../src/core/layout.ts) recognizes guide files in `06-evidence/README.md` and `08-cv/README.md`. Place personal exports and generated reports in ignored `local-only/`. Keep essential evidence, original records and private Git history backed up independently. The application never needs to live inside the vault.
