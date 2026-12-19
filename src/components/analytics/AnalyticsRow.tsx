import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface SummaryMetricItem {
  label: string
  value: string | number
  icon: LucideIcon
  iconBgClass: string
}

export function SummaryCard({
  title = 'Summary',
  items
}: {
  title?: string
  items: [SummaryMetricItem, SummaryMetricItem, SummaryMetricItem]
}) {
  return (
    <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-workspace-card p-4 shadow-2xs">
      <div className="mb-3 text-sm font-semibold text-slate-800">{title}</div>
      <div className="space-y-3">
        {items.map((item) => {
          const Icon = item.icon
          return (
            <div key={item.label} className="flex items-center gap-3">
              <div
                className={cn(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white shadow-2xs',
                  item.iconBgClass
                )}
              >
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-[11px] font-medium text-slate-500">{item.label}</div>
                <div className="font-mono text-base font-bold leading-tight tabular-nums text-slate-900">
                  {item.value}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export interface DonutSegment {
  label: string
  value: number
  color: string
  displayValue?: string
}

export function DonutCard({
  title,
  total,
  totalLabel = 'Total',
  segments
}: {
  title: string
  total: number | string
  totalLabel?: string
  segments: DonutSegment[]
}) {
  const radius = 38
  const circumference = 2 * Math.PI * radius
  const sum = segments.reduce((acc, s) => acc + Math.max(0, s.value), 0)
  const nonZeroCount = segments.filter((s) => s.value > 0).length

  let cumulativeOffset = 0

  return (
    <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-workspace-card p-4 shadow-2xs">
      <div className="mb-2 text-sm font-semibold text-slate-800">{title}</div>
      <div className="flex items-center gap-4">
        <div className="relative h-28 w-28 shrink-0">
          <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
            <circle
              cx="50"
              cy="50"
              r={radius}
              fill="transparent"
              stroke="#f1f5f9"
              strokeWidth="14"
            />
            {sum > 0 &&
              segments.map((seg) => {
                if (seg.value <= 0) return null
                const fraction = seg.value / sum
                const rawLen = fraction * circumference
                const gap = nonZeroCount > 1 ? Math.min(2.5, rawLen * 0.15) : 0
                const dashLen = Math.max(0.5, rawLen - gap)
                const offset = -cumulativeOffset
                cumulativeOffset += rawLen
                return (
                  <circle
                    key={seg.label}
                    cx="50"
                    cy="50"
                    r={radius}
                    fill="transparent"
                    stroke={seg.color}
                    strokeWidth="14"
                    strokeDasharray={`${dashLen} ${circumference - dashLen}`}
                    strokeDashoffset={offset}
                  />
                )
              })}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-[10px] font-medium text-slate-400">{totalLabel}</span>
            <span className="font-mono text-lg font-bold leading-tight tabular-nums text-slate-900">
              {total}
            </span>
          </div>
        </div>

        <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-3 gap-y-2.5">
          {segments.map((seg) => (
            <div key={seg.label} className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: seg.color }}
                />
                <span className="truncate text-[11px] text-slate-500">{seg.label}</span>
              </div>
              <div className="pl-3.5 font-mono text-sm font-bold tabular-nums text-slate-900">
                {seg.displayValue ?? seg.value}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
