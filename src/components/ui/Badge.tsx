import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: 'neutral' | 'emerald' | 'cyan' | 'amber' | 'orange' | 'rose'
}

export function Badge({ className, tone = 'neutral', ...props }: BadgeProps) {
  const tones: Record<NonNullable<BadgeProps['tone']>, string> = {
    neutral: 'bg-slate-100 text-slate-700 border-slate-200',
    emerald: 'bg-emerald-50 text-emerald-400 border-emerald-500/30',
    cyan: 'bg-sky-50 text-sky-400 border-sky-500/30',
    amber: 'bg-amber-50 text-amber-300 border-amber-500/30',
    orange: 'bg-orange-50 text-orange-300 border-orange-500/30',
    rose: 'bg-rose-50 text-rose-400 border-rose-500/30'
  }

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-tight tracking-tight',
        tones[tone],
        className
      )}
      {...props}
    />
  )
}
