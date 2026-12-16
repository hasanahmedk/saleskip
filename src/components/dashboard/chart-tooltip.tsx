type TooltipEntry = { name?: string | number; value?: number | string | null; color?: string }

/** BoardUI-styled recharts tooltip shared by the analytics cards. */
export function ChartTooltip({
  active,
  payload,
  label,
  format,
}: {
  active?: boolean
  payload?: readonly TooltipEntry[]
  label?: string | number
  format: (v: number) => string
}) {
  if (!active || !payload?.length) return null
  const rows = payload.filter((p) => p.value != null)
  if (!rows.length) return null
  return (
    <div className="rounded-lg border border-border-button-default bg-background-primary-default px-3 py-2 text-text-primary shadow-dropdown">
      <p className="text-caption-1-medium text-text-secondary">{label}</p>
      {rows.map((p) => (
        <p key={String(p.name)} className="flex items-center gap-2 text-body-2-medium tabular-nums">
          <span className="size-2 rounded-full" style={{ background: p.color }} aria-hidden />
          {p.name}
          <span className="ms-auto ps-3">{format(Number(p.value))}</span>
        </p>
      ))}
    </div>
  )
}

export const AXIS_TICK = { fontSize: 12, fill: 'var(--color-text-tertiary)' }

export function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-body-2-regular text-text-secondary">
      <span className="size-2 rounded-full" style={{ background: color }} aria-hidden />
      {label}
    </span>
  )
}
