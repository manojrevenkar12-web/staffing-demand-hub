import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../config';

export type RoleDictionary = Record<string, string[]>;

export function loadRoles(): RoleDictionary {
  const raw = JSON.parse(readFileSync(join(repoRoot(), 'config', 'roles.json'), 'utf8')) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(raw).filter(([k]) => !k.startsWith('_'))) as RoleDictionary;
}

/** Exact match of a job title (case-insensitive, gender suffix like "(m/w/d)" ignored); null when nothing matches. */
export function roleForTitle(title: string, dict: RoleDictionary): string | null {
  const t = title
    .trim()
    .toLowerCase()
    .replace(/\s*\([mwfd](\/[mwfd]){1,2}\)$/, '');
  for (const [role, names] of Object.entries(dict)) if (names.includes(t)) return role;
  return null;
}
