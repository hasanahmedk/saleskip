'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';

import { cn } from '@/lib/utils';

import {
  matchesSection,
  RAIL_GROUPS,
  SECTION_META,
  SETTINGS_SECTIONS,
  type SettingsSection,
} from './settings-sections';

// Width at/above which the rail is a vertical column (already in view, so
// no auto-scroll needed). Mirrors the Tailwind `lg:` breakpoint that
// drives the row→column switch in the markup below — keep the two in sync.
const RAIL_DESKTOP_MIN_PX = 1024;

/**
 * The settings navigation: a grouped list on desktop, a horizontal
 * scroller of the same items on narrow screens. The active item
 * auto-scrolls into view when the rail is horizontal so a deep-linked
 * section is never off-screen.
 *
 * Selection is a soft surface plus the accent on the icon — calmer than
 * the app sidebar's gradient pill on purpose: this is second-level
 * navigation, and the section content is what should hold the eye.
 *
 * `query` filters the list by label and keywords; a section that doesn't
 * answer to it isn't rendered.
 */
export function SettingsRail({
  active,
  onSelect,
  hints,
  query = '',
}: {
  active: SettingsSection;
  onSelect: (section: SettingsSection) => void;
  hints?: Partial<Record<SettingsSection, ReactNode>>;
  query?: string;
}) {
  const t = useTranslations('Settings');
  const activeRef = useRef<HTMLButtonElement>(null);

  // When horizontal (mobile), keep the active item in view. On desktop
  // the rail is a static column, so skip.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.matchMedia(`(min-width: ${RAIL_DESKTOP_MIN_PX}px)`).matches)
      return;
    activeRef.current?.scrollIntoView({
      inline: 'center',
      block: 'nearest',
      behavior: 'smooth',
    });
  }, [active]);

  const groups = RAIL_GROUPS.map(({ label, group }) => ({
    group,
    label,
    items: SETTINGS_SECTIONS.filter(
      (section) =>
        SECTION_META[section].group === group &&
        matchesSection(
          query,
          t(`sections.${section}`),
          t(`search.keywords.${section}`)
        )
    ),
  })).filter(({ items }) => items.length > 0);

  if (groups.length === 0) {
    return (
      <p className="text-body-2-regular text-text-secondary px-3 py-2">
        {t('search.noResults', { query })}
      </p>
    );
  }

  return (
    <nav
      aria-label={t('sectionsNav')}
      className={cn(
        'border-separator-border flex gap-1 overflow-x-auto border-b pb-2',
        '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        'lg:flex-col lg:gap-4 lg:overflow-visible lg:border-b-0 lg:pb-0'
      )}
    >
      {groups.map(({ group, label, items }) => (
        <div key={group} className="flex shrink-0 gap-1 lg:flex-col lg:gap-0.5">
          {label ? (
            <div className="text-body-2-medium text-text-secondary hidden px-3 pb-1 lg:block">
              {t(`groups.${group}`)}
            </div>
          ) : null}
          {items.map((section) => {
            const meta = SECTION_META[section];
            const Icon = meta.icon;
            const isActive = section === active;
            return (
              <button
                key={section}
                ref={isActive ? activeRef : undefined}
                type="button"
                onClick={() => onSelect(section)}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'rounded-2lg text-body-medium flex min-h-10 shrink-0 items-center gap-2 px-2.5 py-2 text-left whitespace-nowrap transition-colors duration-150',
                  'focus-visible:ring-border-focus-ring focus-visible:ring-2 focus-visible:outline-none',
                  'lg:w-full',
                  isActive
                    ? 'bg-background-secondary-default text-text-primary'
                    : 'text-text-secondary hover:bg-background-secondary-hover hover:text-text-primary'
                )}
              >
                <Icon
                  className={cn(
                    'size-5 shrink-0',
                    isActive
                      ? 'text-accent-600'
                      : 'text-foreground-icon-secondary'
                  )}
                />
                <span className="flex-1">{t(`sections.${section}`)}</span>
                {hints?.[section] != null ? (
                  <span className="text-caption-1-regular text-text-tertiary hidden items-center gap-1.5 lg:inline-flex">
                    {hints[section]}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
