# Atlas JSON v1

**One external record interface for Career Atlas.** A producer converts its own data, keeps its ID mapping, and emits an Atlas document. The owner reviews a proposed merge in Atlas. Once accepted, the records belong to the selected Atlas workspace. There is no ongoing connection to the producer.

- [JSON Schema, Draft 2020-12](../schema/atlas-v1.schema.json) describes input fields, defaults, enums and basic constraints.
- [First batch](../examples/first.atlas.json) creates a fictional profile, employer, role, claim and target.
- [Second batch](../examples/extend.atlas.json) reuses the first batch's employer, role and claim.
- [Larger fictional example](../examples/demo.atlas.json) covers projects, evidence, education and multiple targets.
- The Atlas CLI is authoritative for cross-record references and semantic validity. Run `validate` before handing over a file. The schema and examples can be used without installing Atlas. The CLI is included in the macOS app and available from the full source distribution.

## Producer workflow

1. Select only the records the owner intends to transfer. Keep external credentials, attachments, source paths, native metadata and publishing permissions out of the document.
2. Allocate stable Atlas IDs once. Reuse the IDs for later batches, including references to records previously created by another producer. Keep the source-to-Atlas mapping in the producer.
3. Emit a single UTF-8 JSON object. A suggested filename is `name.atlas.json`. Use `application/json` for the media type.
4. Validate the structure against the schema, then validate the graph with Atlas. Use a trusted full export as the baseline when a batch references existing IDs. Alternatively, let the owner preview the batch against their workspace without giving the producer a full export.
5. Review additions, identical records, conflicts and warnings. Only a reviewed, conflict-free preview can be committed. Re-preview after any change. There is no force, replace, delete or sync flag.

### Minimal first document

```json
{
  "format": "career-atlas",
  "version": 1,
  "profile": { "name": "Alex Taylor", "timezone": "Asia/Hong_Kong" }
}
```

This makes an empty profile. Use the [first batch](../examples/first.atlas.json) to try the complete résumé workflow. On an initialized workspace usually omit `profile`. Supplying a second, different profile is a conflict. Every document needs either a profile or a non-empty collection.

### Example addition

The following batch assumes the [first batch](../examples/first.atlas.json) was already accepted.

```json
{
  "format": "career-atlas",
  "version": 1,
  "claims": [
    {
      "id": "OC2",
      "work_id": "pier",
      "role_id": "coordinator",
      "text": "Trained volunteers to welcome new readers."
    }
  ],
  "positions": [
    {
      "id": "volunteers",
      "title": "Volunteer Coordinator",
      "status": "user-confirmed",
      "primary": ["OC2"],
      "extra": ["OC1"]
    }
  ]
}
```

In the 2.1 web editor the new target preselects `OC2` and offers `OC1` as a suggestion. Existing CLI scripts keep their 2.0 defaults. `resume` selects `OC2` and its role. `cv` selects `OC2` followed by `OC1` and includes all roles. Neither the employer nor the first target needs to be sent again. Only declare `user-confirmed` if the owner has already checked the corresponding content. Omission defaults to `needs-confirmation`.

## CLI contract

Run from the source root with dependencies installed. `npm run -s career --` invokes `node src/cli.ts`. JSON goes to stdout. Keep diagnostics on stderr separate, including Node runtime warnings. Treat output as private. The desktop UI offers the same format, sample, preview and merge without a terminal.

```sh
npm run -s career -- schema
npm run -s career -- example
npm run -s career -- validate examples/first.atlas.json
npm run -s career -- validate examples/extend.atlas.json --against examples/first.atlas.json
cat examples/first.atlas.json | npm run -s career -- validate -
```

The standalone macOS build exposes the same command through the bundled executable. Substitute the actual app location. Its CLI follows the desktop selection unless `ATLAS_HOME` is set. The source CLI follows `ATLAS_HOME` or the OS default. Always check the destination with `where` first.

```sh
ATLAS="/Applications/Career Atlas.app/Contents/MacOS/CareerAtlas"
"$ATLAS" --cli where
"$ATLAS" --cli example | "$ATLAS" --cli validate -
```

These commands work without opening a workspace. `--against` accepts a full Atlas document with a profile. The input to `validate` or `import` can be `-` to read a single document from stdin until EOF. This lets a producer stream data directly. Use stdin for only one document per invocation.

For an isolated manual test, keep the following commands in the same shell. The initial preview creates the empty workspace files so that the digest can identify this destination. It does not create any personal records.

```sh
export ATLAS_HOME="$(mktemp -d)/Atlas"
npm run -s career -- import examples/first.atlas.json
```

Inspect the printed preview. Enter the returned digest as the last argument after reviewing it. Repeat with the new digest for the second batch.

```sh
npm run -s career -- import examples/first.atlas.json --confirm '<first-preview-digest>'
npm run -s career -- import examples/extend.atlas.json
npm run -s career -- import examples/extend.atlas.json --confirm '<second-preview-digest>'
npm run -s career -- import examples/extend.atlas.json
npm run -s career -- check
npm run -s career -- cv volunteers
unset ATLAS_HOME
```

| Operation | Success result on stdout | Failure behavior |
| --- | --- | --- |
| `schema`, `example` | Schema or fictional first document | Non-zero exit if unavailable |
| `validate FILE [--against BASE]` | `valid`, `groups`, `warnings` and `checks` | A conflict returns `valid: false` with the affected groups and exit 1. Invalid input or broken references produce a diagnostic and exit 1 |
| `import FILE` | `added`, `identical`, `conflicts`, `groups`, `warnings`, `digest` | A conflict returns its preview with a null digest and exit 1. Other invalid input produces a diagnostic and exit 1 |
| `import FILE --confirm DIGEST` | Committed `added` and `identical` counts | A changed destination, changed content, invalid digest or conflict prevents the whole write |
| `export` | Full normalized Atlas JSON, including private text and sources | An uninitialized or invalid workspace cannot be exported |

Check exit status **and** the result. Never feed an error stream into a JSON consumer. A well-formed private dataset can still have pending work, disputed claims or blocked output. Inspect `checks` and `warnings`. Each check has `ok: true` for a pass, `false` for a problem, or `null` when it could not run (for example, no target and no usable claim yet). A successful validation makes no claim about the truth of a source, the owner's consent, or the readiness of a job application.

Each group has `group`, `added`, `identical`, `conflicts` and `differences`. The first three lists of entries use record IDs, with the display name for a new or identical profile. Each difference exposes an `id` and the names of differing top-level fields. It omits the old and new values. A changed `OC1.text` therefore yields a difference of `{"id":"OC1","fields":["text"]}`. The additions listed alongside a conflict are tentative. **Zero records are written if any conflict exists.**

A digest binds the normalized incoming document and the reviewed workspace state. Treat it as opaque. It is neither an authentication secret nor permission to apply another batch. If confirmation times out, inspect a fresh preview. Already applied records should now be identical. A stale confirmation cannot be replayed after a successful change. An identical-only preview requires no further action.

## Data rules

- `format` is exactly `"career-atlas"`. `version` is the number `1`. Unknown properties, duplicate JSON keys (including escaped equivalents), unsupported versions and duplicate IDs in a batch are rejected.
- Both the uploaded file and the final compact normalized dataset including its final newline must fit within 8 MiB. A collection has at most 20,000 records. Splitting a file can reduce upload size but cannot increase the total workspace limit. Saved editions are stored separately.
- Use lowercase ASCII letters and digits in ordinary IDs, separated by single hyphens, up to 120 characters. No directory or file naming convention is involved. IDs for employers, roles, projects, education, academics, reviews, evidence, positions and guides share a reference namespace. Keep source IDs separate from review IDs. The implicit source `owner` is reserved.
- A decision ID is `H`, `M` or `L` followed by 1–9 digits. A project code is 2–12 uppercase ASCII letters. A claim ID uses 2–12 uppercase letters followed by 1–9 digits starting with a non-zero digit. Each prefix belongs to one work record. Project claims must use its code. Employer claims must avoid project codes.
- Dates use `YYYY-MM` or `YYYY-MM-DD` as specified in the schema. Confirmation, review and verification dates are full dates. Use a time zone recognized by the Atlas runtime, preferably an IANA zone. A current job has `ongoing: true` and no end date. An incomplete role can block a CV that includes it. Leave unknown study dates unset. A start date alone does not imply current study or graduation.
- Display text is trimmed and single-line. Most titles are limited to 140 characters, ordinary lines to 800, notes to 32,000 and a case body to 12,000. Use plain text. Keep contact details, client names, restricted terms, links and raw percentages out of display copy. The checks are conservative and cannot guarantee anonymity.
- A collection omitted from a batch contributes no rows. Object key order is immaterial. Array order within a record is significant. Atlas applies schema defaults before comparing records. An explicit `null` and an omitted optional field can differ when there is no default. Do not regenerate values, IDs or confirmation dates on every export.
- Atlas compares by collection and stable ID. A new ID appends a record. An identical normalized record is skipped without advancing the revision. A different record with the same ID blocks the batch. New IDs cannot be used to bypass checks for duplicate skills, roles, sentences or invalid relationships. When a source changed an existing record, let the owner review the correction inside Atlas and reconcile the external mapping.

## Relationships and disclosure

| Field | Meaning and dependencies |
| --- | --- |
| `profile` | Singleton with `name` and `timezone`. Optional language levels and a default target ID |
| `sources`, `decisions` | Source labels and owner questions. `gaps` points to open decisions, `answer_ids` to resolved decisions |
| `skills` | Unique normalized skill names and their groups |
| `employers`, `roles` | Employer records own actual job titles, dates and engagement types through `employer_id`. A change of title can be a separate role |
| `projects` | A code, employer, participating roles, anonymous `cv_title` and optional title overrides by role. Participation must fit the linked job periods. Context skills alone cannot support a claim |
| `claims` | Each sentence has a work ID (employer or project), actual role and optional directly supported skill IDs. A role must belong to that work |
| `education`, `academics` | Qualifications and academic work linked to them. Listed awards require matching project, event, year and recipient type |
| `reviews` | Dated review records with explicit subject IDs |
| `evidence` | A subject and any supported claims. Corroborated and verified records require a separate source or a confirmed review covering that subject. Verification also requires `verified_on`. Disputes require open questions |
| `positions` | Optional targets with ordered `primary`, `extra` and `alternatives`. The web editor preselects `primary` only. Both other lists remain selectable suggestions. Each ID can occur once per target. A summary needs supporting `summary_ids` from `primary`. A default selection cannot combine mutually exclusive claims |
| `guides` | Private preparation notes with claim and skill references |
| `cases` | Anonymous draft copy tied to one project and its claims. Each new case requires explicit approval in the destination |

For a measured claim, put one literal `{{measurement}}` in the sentence, supply exactly one matching `evidence.measurement` with `claim_id`, decimal string `value` and `basis`. Use `verified_sentence` only after checking the entire substituted sentence. Unresolved measurements remain blocked. An evidence reference is a declaration by the source. Atlas does not independently verify the underlying document. Inspect any imported positive verification labels.

The web editor can preview a first CV before a target exists. This temporary selection, per-tab role and education choices, and private edition labels are outside Atlas JSON v1. Do not create a placeholder target or add editor fields to an exchange document.

`export` contains current private records, including sensitive notes. It excludes workspace identity, saved editions, revision stamps and publication approvals. A formatted résumé, a `career-atlas-edition` file, a site bundle, a report and a SQLite backup each have a different purpose. None can be submitted as an Atlas JSON document. Restore trusted native backups using the desktop recovery menu or the separate `restore` command.

## Compatibility policy

The interchange version, product release and SQLite schema version are independent. A breaking change to accepted document semantics requires a new interchange version and an explicit producer decision. External tools should use the documented document and CLI. Dashboard HTTP routes and SQLite tables are private implementation details. The full source distribution documents internal request checks and schema regeneration in `docs/development.md`.
