import type { InputHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'h-8 w-full rounded-md border border-slate-200 bg-workspace-card px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#e83d50] focus:outline-none',
        className
      )}
      {...props}
    />
  )
}
