import { useContext, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

import { EmbeddedContext } from './embedded-context';

/**
 * The shared settings grammar, ported from BoardUI's own settings
 * recipe (boardui/components/application/settings/settings-rows.tsx): a
 * secondary-surface card whose rows divide themselves with hairlines,
 * label on the left and control on the right. The card carries the left
 * padding so every row's bottom border stops short of the left edge.
 *
 * There is exactly one row shape on this page. A text input is a row
 * like any other — it just gets a fixed-width control on the right
 * instead of stretching under its label — so a section never mixes
 * "stacked form" and "list" patterns.
 */

/**
 * Width for a text control inside a row: the full width while the row
 * is stacked on a phone, a fixed column once it sits beside its label.
 */
export const SETTINGS_CONTROL = 'w-full sm:w-64';

/** A labelled card of rows. The label sits outside the card, aligned with the row text. */
export function SettingsGroup({
  label,
  description,
  action,
  className,
  children,
}: {
  label?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const { embedded } = useContext(EmbeddedContext);
  return (
    <section
      className={cn(
        'flex min-w-0 flex-col',
        embedded
          ? 'gap-2'
          : 'border-border-button-default bg-background-secondary-default overflow-hidden rounded-2xl border',
        className
      )}
    >
      {label || description || action ? (
        <div
          className={cn(
            'flex items-start justify-between gap-3',
            !embedded && 'px-5 pt-5 pb-2'
          )}
        >
          <div className="flex min-w-0 flex-col gap-0.5">
            {label ? (
              <h3 className="text-headline-semibold text-text-primary">
                {label}
              </h3>
            ) : null}
            {description ? (
              <p className="text-body-2-regular text-text-secondary">
                {description}
              </p>
            ) : null}
          </div>
          {action ? <div className="shrink-0">{action}</div> : null}
        </div>
      ) : null}
      <div
        className={cn(
          'flex w-full flex-col',
          embedded ? '-me-2.5' : 'ps-5 pe-2 pb-1'
        )}
      >
        {children}
      </div>
    </section>
  );
}

/**
 * One label + control row. Rows separate themselves; the last has no
 * border. On a phone the row stacks: label above, control below at full
 * width. From sm up the control sits on the right.
 */
export function SettingsRow({
  label,
  description,
  htmlFor,
  className,
  children,
}: {
  label?: ReactNode;
  description?: ReactNode;
  htmlFor?: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex min-h-[52px] w-full flex-col justify-center gap-2 py-3 pe-3',
        'sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:py-2.5',
        'border-separator-border border-b last:border-b-0',
        className
      )}
    >
      {label || description ? (
        <div className="flex min-w-0 flex-col">
          {label ? (
            htmlFor ? (
              <Label
                htmlFor={htmlFor}
                className="text-body-regular text-text-primary"
              >
                {label}
              </Label>
            ) : (
              <p className="text-body-regular text-text-primary">{label}</p>
            )
          ) : null}
          {description ? (
            <p className="text-body-2-regular text-text-secondary">
              {description}
            </p>
          ) : null}
        </div>
      ) : null}
      {children ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
          {children}
        </div>
      ) : null}
    </div>
  );
}

/**
 * A row that navigates: icon, label and description on the left, the
 * current value and a chevron on the right. The whole row is the target.
 */
export function SettingsLinkRow({
  icon,
  iconClassName,
  label,
  description,
  value,
  onClick,
  className,
}: {
  icon?: ReactNode;
  iconClassName?: string;
  label: ReactNode;
  description?: ReactNode;
  value?: ReactNode;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex min-h-[56px] w-full items-center gap-3 py-2.5 pe-2.5 text-left',
        'border-separator-border border-b last:border-b-0',
        'hover:bg-background-secondary-hover transition-colors duration-150',
        'focus-visible:ring-border-focus-ring focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset',
        className
      )}
    >
      {icon ? (
        <span
          className={cn(
            'bg-background-primary-default text-foreground-icon-secondary flex size-8 shrink-0 items-center justify-center rounded-lg shadow-xs [&_svg]:size-4',
            iconClassName
          )}
        >
          {icon}
        </span>
      ) : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-body-regular text-text-primary">{label}</span>
        {description ? (
          <span className="text-body-2-regular text-text-secondary hidden sm:block">
            {description}
          </span>
        ) : null}
        {/* Narrow screens: the value takes the description's line, so a
            long count never squeezes the label. */}
        {value != null ? (
          <span className="text-body-2-regular text-text-secondary flex items-center gap-1.5 sm:hidden">
            {value}
          </span>
        ) : null}
      </span>
      {value != null ? (
        <span className="text-body-2-regular text-text-secondary hidden shrink-0 items-center gap-1.5 sm:flex">
          {value}
        </span>
      ) : null}
      <ChevronRight
        className="text-foreground-icon-tertiary size-4 shrink-0"
        aria-hidden
      />
    </button>
  );
}

/**
 * The last row of a card: the action that saves what the rows above it
 * hold. It lives inside the card on purpose — a Save button floating
 * under a neighbouring read-only card reads as if it saves that one.
 */
export function SettingsFooter({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-end gap-2 py-2.5 pe-2.5',
        className
      )}
    >
      {children}
    </div>
  );
}
