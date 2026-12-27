import type { Kind, Scope } from './schema.ts'

// Keep storage policy independent of both parsers and application paths.
const experience: Record<string, Kind[]> = {
  '02-employment': ['employer'],
  '03-projects': ['project'],
  '04-skills': ['skill-catalog', 'practice', 'capabilities'],
  '05-education': ['education', 'academic-project', 'credential-note'],
  '06-evidence': ['achievement', 'git-review'],
  '07-positioning': ['positioning'],
}
export const folders: Record<string, Kind[]> = {
  '01-profile': ['profile', 'contact'],
  ...experience,
  '08-cv': ['cv-version'],
  '09-website': ['navigation', 'website-project'],
}
const reference = Object.keys(experience)
const application = ['01-profile', ...reference]
const browse = [...application, '09-website']

export const sourceFolders = ['00-governance', ...application]
export const vaultFolders = ['00-governance', ...Object.keys(folders), '10-templates']
export const contactPath = '01-profile/contact.md'
const guides = new Set(['06-evidence/README.md', '08-cv/README.md'])
export const ignored = new Set(['08-cv/exports', '09-website/build'])

// Only full validation can include contact details and historical editions.
export const inputFolders: Record<Scope, readonly string[]> = {
  all: Object.keys(folders),
  work: ['02-employment', '03-projects', '04-skills', '07-positioning'],
  application,
  browse,
  dashboard: browse,
  site: [...reference, '09-website'],
  report: reference,
}
export function includesRecord(scope: Scope, file: string) {
  if (guides.has(file)) return false
  if (scope !== 'all' && file.startsWith('01-profile/')) return file === '01-profile/profile.md'
  if (scope === 'work' && file.startsWith('04-skills/')) return file === '04-skills/catalog.md'
  return true
}
