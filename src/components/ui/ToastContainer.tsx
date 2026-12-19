import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'
import { useDeviceStore } from '@/store/useDeviceStore'

export function ToastContainer() {
  const toasts = useDeviceStore((s) => s.toasts)
  const dismissToast = useDeviceStore((s) => s.dismissToast)

  if (toasts.length === 0) return null

  return (
    <div className="fixed bottom-4 right-4 z-[60] flex w-80 flex-col gap-2">
      {toasts.map((t) => {
        const icon =
          t.variant === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
          ) : t.variant === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
          ) : t.variant === 'warning' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-500" />
          ) : (
            <Info className="h-4 w-4 shrink-0 text-sky-500" />
          )

        return (
          <div
            key={t.id}
            className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-workspace-card p-3 shadow-lg"
          >
            {icon}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-slate-900">{t.title}</div>
              {t.description && (
                <div className="mt-0.5 break-words text-[11px] text-slate-500">{t.description}</div>
              )}
              {t.action && (
                <button
                  type="button"
                  onClick={() => {
                    t.action?.onClick()
                    dismissToast(t.id)
                  }}
                  className="mt-1.5 inline-flex items-center rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-[#e83d50] hover:bg-slate-100 cursor-pointer"
                >
                  {t.action.label}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
