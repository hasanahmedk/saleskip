import { useContext, type ReactNode } from 'react';

import { cn } from '@/lib/utils';

import { SettingsPanelHead } from './settings-panel-head';

import { EmbeddedContext } from './embedded-context';

/**
 * Several panels under one section heading, each keeping its own title
 * as a sub-heading.
 *
 * `columns={2}` sets the panels side by side once the content column is
 * wide enough, which is what stops a page whose panels are each a single
 * narrow card from marooning them on the left half of a desktop screen.
 * The default stays a vertical stack separated by a rule.
 */
export function SettingsStack({
  title,
  description,
  columns = 1,
  className,
  children,
}: {
  title: string;
  description?: ReactNode;
  columns?: 1 | 2;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn('flex w-full flex-col gap-6', className)}>
      <SettingsPanelHead
        title={title}
        description={description}
        className="mb-0"
      />
      <EmbeddedContext.Provider
        value={{ embedded: true, paired: columns === 2 }}
      >
        <div
          className={cn(
            'w-full [column-gap:1.5rem] [&>*]:mb-6 [&>*]:break-inside-avoid',
            columns === 2 && '@3xl:columns-2'
          )}
        >
          {children}
        </div>
      </EmbeddedContext.Provider>
    </section>
  );
}

/**
 * The frame every settings section shares: title, one-line description,
 * an optional action, then the section's groups 24px apart.
 *
 * `layout` is the only thing that varies:
 *   grid  — groups pair up into two columns once the content column is
 *           wide enough (@3xl: 768px of content, not of window — the
 *           rail and the app sidebar already took their share). This is
 *           what stops a settings page from being a 672px column
 *           marooned on half of a desktop screen.
 *   stack — one full-width column, for sections that are mostly data
 *           (templates, members, the WhatsApp connection) and bring
 *           their own layout.
 */
export function SettingsPanel({
  title,
  description,
  action,
  layout,
  className,
  children,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  /** Defaults to `grid`, or `stack` inside a two-column stack. */
  layout?: 'grid' | 'stack';
  className?: string;
  children: ReactNode;
}) {
  const { embedded, paired } = useContext(EmbeddedContext);
  // A panel inside a two-column stack already has half the width; pairing
  // its own groups as well would leave each one too narrow to use.
  const resolved = embedded ? 'stack' : (layout ?? (paired ? 'stack' : 'grid'));
  return (
    <section
      className={cn(
        'flex w-full flex-col gap-6',
        embedded &&
          'border-border-button-default bg-background-secondary-default gap-4 rounded-2xl border p-5',
        className
      )}
    >
      <SettingsPanelHead
        title={title}
        description={description}
        action={action}
        className="mb-0"
        level={embedded ? 3 : 2}
      />
      {resolved === 'grid' ? (
        <div className="[column-gap:1.5rem] @3xl:columns-2 @[88rem]:columns-3 [&>*]:mb-6 [&>*]:break-inside-avoid">
          {children}
        </div>
      ) : (
        <div className="flex w-full flex-col gap-6">{children}</div>
      )}
    </section>
  );
}
