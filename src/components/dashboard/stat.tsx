export function Stat({ label, value, swatch }: { label: string; value: string; swatch?: string }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1.5 text-body-2-regular text-text-secondary">
        {swatch ? <span className="size-2 shrink-0 rounded-full" style={{ background: swatch }} aria-hidden /> : null}
        <span className="truncate">{label}</span>
      </dt>
      <dd className="truncate text-body-medium text-text-primary tabular-nums">{value}</dd>
    </div>
  )
}
