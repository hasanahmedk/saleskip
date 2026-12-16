import {
  Database,
  Inbox,
  LayoutGrid,
  Plug,
  PlugZap,
  Shield,
  User,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';

/**
 * Settings information architecture for the redesigned page.
 *
 * The flat tab strip became a grouped left rail with a new Overview
 * landing. The URL query param stays `?tab=` (deep-linkable, and it
 * keeps the existing links in sidebar.tsx / header.tsx working) — we
 * just map the old values onto the new sections.
 */
export const SETTINGS_SECTIONS = [
  'overview',
  'profile',
  'security',
  'whatsapp',
  'messaging',
  'data',
  'mcp',
  'members',
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export const DEFAULT_SECTION: SettingsSection = 'overview';

/** Rail grouping. `adminOnly` items are hidden for non-admins. */
export interface SectionMeta {
  id: SettingsSection;
  label: string;
  icon: LucideIcon;
  group: 'top' | 'account' | 'workspace';
}

export const SECTION_META: Record<SettingsSection, SectionMeta> = {
  overview: {
    id: 'overview',
    label: 'Overview',
    icon: LayoutGrid,
    group: 'top',
  },
  profile: {
    id: 'profile',
    label: 'Your profile',
    icon: User,
    group: 'account',
  },
  security: {
    id: 'security',
    label: 'Login & security',
    icon: Shield,
    group: 'account',
  },
  whatsapp: {
    id: 'whatsapp',
    label: 'WhatsApp',
    icon: PlugZap,
    group: 'workspace',
  },
  messaging: {
    id: 'messaging',
    label: 'Inbox & templates',
    icon: Inbox,
    group: 'workspace',
  },
  data: {
    id: 'data',
    label: 'Data & developer',
    icon: Database,
    group: 'workspace',
  },
  mcp: {
    id: 'mcp',
    label: 'MCP servers',
    icon: Plug,
    group: 'workspace',
  },
  members: {
    id: 'members',
    label: 'Team members',
    icon: UsersRound,
    group: 'workspace',
  },
};

export const RAIL_GROUPS: {
  label: string | null;
  group: SectionMeta['group'];
}[] = [
  { label: null, group: 'top' },
  { label: 'Account', group: 'account' },
  { label: 'Workspace', group: 'workspace' },
];

function isSection(value: string | null): value is SettingsSection {
  return !!value && (SETTINGS_SECTIONS as readonly string[]).includes(value);
}

/**
 * Resolve a raw `?tab=` value to a section. Legacy tabs collapse onto their
 * new home (Templates/Inbox/Quick replies → "Inbox & templates"; Tags,
 * Custom fields, Deals and API keys → "Data & developer"). Anything unknown
 * falls back to the Overview landing.
 */
export function resolveSection(raw: string | null): SettingsSection {
  // Older links keep working: the merged sections absorb their parts.
  if (raw === 'templates' || raw === 'inbox') return 'messaging';
  // Quick replies is no longer a section of its own — it lives inside
  // "Inbox & templates" now, so an old link lands there.
  if (raw === 'quick-replies') return 'messaging';
  // Appearance is no longer a section of its own — its one control moved
  // into Your profile, so an old `?tab=appearance` link lands there.
  if (raw === 'appearance') return 'profile';
  if (
    raw === 'tags' ||
    raw === 'custom-fields' ||
    raw === 'fields' ||
    raw === 'deals' ||
    raw === 'api'
  )
    return 'data';
  if (isSection(raw)) return raw;
  return DEFAULT_SECTION;
}

/** Lower-case and strip diacritics so "configuración" matches "configuracion". */
function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/**
 * Does a section answer to this query? Every whitespace-separated term
 * has to appear in the section's label or its keywords, so "dark mode"
 * finds Appearance and "api token" finds API keys. An empty query
 * matches everything.
 */
export function matchesSection(
  query: string,
  label: string,
  keywords: string
): boolean {
  const q = normalize(query);
  if (!q) return true;
  const haystack = normalize(`${label} ${keywords}`);
  return q.split(/\s+/).every((term) => haystack.includes(term));
}
