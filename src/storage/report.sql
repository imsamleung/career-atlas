-- A disposable, private reporting database. Private IDs that contain names stay out.
PRAGMA application_id = 1128354892;
PRAGMA user_version = 1;
PRAGMA foreign_keys = ON;

CREATE TABLE reports (
  generated_utc TEXT NOT NULL,
  description TEXT NOT NULL
) STRICT;

CREATE TABLE roles (
  role_no INTEGER PRIMARY KEY,
  employer_no INTEGER NOT NULL,
  title TEXT NOT NULL,
  start_date TEXT,
  end_date TEXT,
  ongoing INTEGER,
  engagement TEXT,
  review_status TEXT NOT NULL
) STRICT;

CREATE TABLE projects (
  code TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  delivery_status TEXT,
  start_date TEXT,
  end_date TEXT,
  review_status TEXT NOT NULL
) STRICT;

CREATE TABLE project_roles (
  project_code TEXT NOT NULL REFERENCES projects(code),
  role_no INTEGER NOT NULL REFERENCES roles(role_no),
  title TEXT NOT NULL,
  PRIMARY KEY (project_code, role_no)
) STRICT;

CREATE TABLE skills (
  skill_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL
) STRICT;

CREATE TABLE project_skills (
  project_code TEXT NOT NULL REFERENCES projects(code),
  skill_id TEXT NOT NULL REFERENCES skills(skill_id),
  usage TEXT NOT NULL CHECK(usage IN ('direct','context')),
  PRIMARY KEY (project_code, skill_id)
) STRICT;

CREATE TABLE role_skills (
  role_no INTEGER NOT NULL REFERENCES roles(role_no),
  skill_id TEXT NOT NULL REFERENCES skills(skill_id),
  PRIMARY KEY (role_no, skill_id)
) STRICT;

CREATE TABLE academic_skills (
  project_no INTEGER NOT NULL,
  skill_id TEXT NOT NULL REFERENCES skills(skill_id),
  usage TEXT NOT NULL CHECK(usage IN ('direct','context')),
  PRIMARY KEY (project_no, skill_id)
) STRICT;

CREATE TABLE claims (
  claim_id TEXT PRIMARY KEY,
  project_code TEXT REFERENCES projects(code),
  role_no INTEGER REFERENCES roles(role_no),
  sentence TEXT NOT NULL,
  review_status TEXT NOT NULL,
  blocked_reason TEXT,
  FOREIGN KEY(project_code, role_no) REFERENCES project_roles(project_code, role_no)
) STRICT;

CREATE TABLE claim_skills (
  claim_id TEXT NOT NULL REFERENCES claims(claim_id),
  skill_id TEXT NOT NULL REFERENCES skills(skill_id),
  PRIMARY KEY (claim_id, skill_id)
) STRICT;

CREATE TABLE evidence (
  evidence_no INTEGER PRIMARY KEY,
  scope TEXT NOT NULL,
  evidence_status TEXT NOT NULL,
  review_status TEXT NOT NULL,
  reviewed_on TEXT,
  verified_on TEXT
) STRICT;

CREATE TABLE claim_evidence (
  claim_id TEXT NOT NULL REFERENCES claims(claim_id),
  evidence_no INTEGER NOT NULL REFERENCES evidence(evidence_no),
  PRIMARY KEY (claim_id, evidence_no)
) STRICT;

CREATE TABLE positions (
  direction TEXT PRIMARY KEY,
  title TEXT NOT NULL
) STRICT;

CREATE TABLE selections (
  direction TEXT NOT NULL REFERENCES positions(direction),
  tier TEXT NOT NULL CHECK(tier IN ('primary','extra','alternative')),
  priority INTEGER NOT NULL,
  claim_id TEXT NOT NULL REFERENCES claims(claim_id),
  PRIMARY KEY (direction, claim_id),
  UNIQUE (direction, tier, priority)
) STRICT;

-- Project background is not counted as a directly used skill.
CREATE VIEW skill_matrix AS
SELECT s.skill_id, s.name, s.category,
       (SELECT count(*) FROM project_skills p WHERE p.skill_id=s.skill_id AND usage='direct') AS direct_projects,
       (SELECT count(*) FROM project_skills p WHERE p.skill_id=s.skill_id AND usage='context') AS context_projects,
       (SELECT count(*) FROM role_skills r WHERE r.skill_id=s.skill_id) AS direct_roles,
       (SELECT count(*) FROM academic_skills a WHERE a.skill_id=s.skill_id AND usage='direct') AS academic_projects,
       (SELECT count(*) FROM academic_skills a WHERE a.skill_id=s.skill_id AND usage='context') AS academic_context,
       (SELECT count(*) FROM claim_skills c WHERE c.skill_id=s.skill_id) AS supporting_claims
FROM skills s;

-- One row per claim, including claims outside the current presets.
CREATE VIEW claim_catalogue AS
SELECT c.claim_id, c.project_code, p.title AS project, r.title AS role, c.sentence,
       c.review_status, c.blocked_reason,
       (SELECT group_concat(s.name, ', ') FROM claim_skills k JOIN skills s USING(skill_id)
          WHERE k.claim_id=c.claim_id) AS skills,
       (SELECT group_concat(e.evidence_status, ', ') FROM claim_evidence l JOIN evidence e USING(evidence_no)
          WHERE l.claim_id=c.claim_id) AS evidence_status,
       (SELECT group_concat(e.review_status, ', ') FROM claim_evidence l JOIN evidence e USING(evidence_no)
          WHERE l.claim_id=c.claim_id) AS evidence_review_status,
       (SELECT count(*) FROM selections a WHERE a.claim_id=c.claim_id) AS directions
FROM claims c
LEFT JOIN project_roles p ON p.project_code=c.project_code AND p.role_no=c.role_no
LEFT JOIN roles r ON r.role_no=c.role_no;

CREATE VIEW position_material AS
SELECT s.direction, s.tier, s.priority, c.*
FROM selections s JOIN claim_catalogue c USING(claim_id);
