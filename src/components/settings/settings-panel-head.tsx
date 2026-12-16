import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/**
 * Section header shown at the top of every settings panel — a title,
 * a one-line description, and an optional right-aligned action (e.g.
 * "New template", "Invite member"). Mirrors the mockup's `.panel-head`.
 */
export function SettingsPanelHead({
  title,
  description,
  action,
  className,
  level = 2,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  /** 3 renders a sub-section heading inside a SettingsStack. */
  level?: 2 | 3;
}) {
  return (
    <div
      className={cn(
        'mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between',
        className
      )}
    >
      <div className="min-w-0">
        {/* A sub-section heading has to sit between the page title above
            it and the group labels below. At `text-body-bold` it was the
            same size as a row label, so the three levels read as one
            undifferentiated stack of text. */}
        {level === 2 ? (
          <h2 className="text-title-3-semibold text-foreground">{title}</h2>
        ) : (
          <h3 className="text-headline-semibold text-foreground">{title}</h3>
        )}
        {description ? (
          <p className="text-muted-foreground mt-1 max-w-[62ch] text-sm">
            {description}
          </p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
