import type { ButtonHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'primary' | 'cyan' | 'danger' | 'ghost' | 'outline'
  size?: 'xs' | 'sm' | 'md'
}

export function Button({
  className,
  variant = 'default',
  size = 'sm',
  type = 'button',
  ...props
}: ButtonProps) {
  const variants: Record<NonNullable<ButtonProps['variant']>, string> = {
    default: 'bg-workspace-card text-slate-700 border border-slate-200 hover:bg-slate-50 hover:border-slate-300 shadow-2xs',
    primary: 'bg-[#392126] text-[#ffb4bd] border border-[#a83b49] hover:bg-[#542730] shadow-2xs',
    cyan: 'bg-sky-600 text-white border border-sky-600 hover:bg-sky-700 shadow-2xs',
    danger: 'bg-rose-600 text-white border border-rose-600 hover:bg-rose-700 shadow-2xs',
    ghost: 'bg-transparent text-slate-600 border border-transparent hover:bg-slate-100 hover:text-slate-900',
    outline: 'bg-workspace-card text-slate-700 border border-slate-200 hover:bg-slate-50 hover:border-slate-300'
  }

  const sizes: Record<NonNullable<ButtonProps['size']>, string> = {
    xs: 'h-7 px-2.5 text-xs gap-1',
    sm: 'h-8 px-3 text-xs gap-1.5',
    md: 'h-9 px-4 text-sm gap-2'
  }

  return (
    <button
      type={type}
      className={cn(
        'inline-flex items-center justify-center rounded-md font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:pointer-events-none select-none',
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    />
  )
}
