import type { RegistryRow } from './model'

// Fingerprints detect edits to the reviewed text. They are not used for authentication.
export function fingerprint(text: string): string {
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  return `${text.length}-${(hash >>> 0).toString(36)}`
}

export function fingerprintRow(row: RegistryRow): string {
  return fingerprint(JSON.stringify([
    row.sourceSha256, row.date, row.verdict, row.title, row.market, row.method ?? null, row.confirm ?? null, row.explore ?? null,
    row.structured ?? false, row.conclusion, row.links.map(link => [link.label, link.path]),
  ]))
}
