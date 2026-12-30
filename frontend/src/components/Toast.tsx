import { useEffect, useSyncExternalStore } from 'react'
import { AlertTriangle, Check, Info, X } from 'lucide-react'

// ---- tiny external store: toasts + one confirm dialog at a time ----

export type ToastKind = 'error' | 'success' | 'info'
interface ToastItem { id: number; msg: string; kind: ToastKind }

interface ConfirmReq {
  title: string
  body?: string
  confirmLabel: string
  cancelLabel: string
  danger: boolean
  resolve: (ok: boolean) => void
}

interface StoreState { toasts: ToastItem[]; confirm: ConfirmReq | null }

let state: StoreState = { toasts: [], confirm: null }
const listeners = new Set<() => void>()
let nextId = 1

function emit(next: Partial<StoreState>) {
  state = { ...state, ...next }
  listeners.forEach((fn) => fn())
}
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
const getState = () => state

/** Show a transient toast. kind: error (red) / success (cyan) / info. */
export function toast(msg: string, kind: ToastKind = 'info') {
  const id = nextId++
  emit({ toasts: [...state.toasts, { id, msg, kind }] })
  setTimeout(() => dismissToast(id), kind === 'error' ? 6000 : 4000)
}
export function dismissToast(id: number) {
  emit({ toasts: state.toasts.filter((t) => t.id !== id) })
}

/** Promise-based replacement for window.confirm — resolves true/false. */
export function confirmDialog(opts: {
  title: string
  body?: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
}): Promise<boolean> {
  // a second confirm replaces the first (never happens in practice)
  state.confirm?.resolve(false)
  return new Promise((resolve) => {
    emit({
      confirm: {
        title: opts.title,
        body: opts.body,
        confirmLabel: opts.confirmLabel ?? 'Confirmar',
        cancelLabel: opts.cancelLabel ?? 'Cancelar',
        danger: opts.danger ?? false,
        resolve,
      },
    })
  })
}
function answerConfirm(ok: boolean) {
  state.confirm?.resolve(ok)
  emit({ confirm: null })
}

// ---- renderers ----

const KIND_STYLE: Record<ToastKind, { bar: string; icon: React.ReactNode }> = {
  error: { bar: 'border-accent/60', icon: <AlertTriangle size={14} className="text-accent" aria-hidden /> },
  success: { bar: 'border-accent2/60', icon: <Check size={14} className="text-accent2" aria-hidden /> },
  info: { bar: 'border-border', icon: <Info size={14} className="text-gray-400" aria-hidden /> },
}

export function Toasts() {
  const { toasts, confirm } = useSyncExternalStore(subscribe, getState)

  // Esc closes the confirm dialog
  useEffect(() => {
    if (!confirm) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') answerConfirm(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirm])

  return (
    <>
      {/* toast stack — bottom right */}
      <div className="fixed bottom-4 right-4 z-[90] flex w-80 flex-col gap-2" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`animate-slide-in flex items-start gap-2 rounded-lg border bg-raised px-3 py-2.5 shadow-pop ${KIND_STYLE[t.kind].bar}`}
          >
            <span className="mt-px shrink-0">{KIND_STYLE[t.kind].icon}</span>
            <p className="flex-1 text-xs leading-snug text-gray-200">{t.msg}</p>
            <button
              onClick={() => dismissToast(t.id)}
              aria-label="Cerrar aviso"
              className="shrink-0 text-gray-500 hover:text-gray-200"
            >
              <X size={13} aria-hidden />
            </button>
          </div>
        ))}
      </div>

      {/* confirm dialog */}
      {confirm && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={confirm.title}>
          <div className="w-80 rounded-xl border border-border bg-raised p-4 shadow-pop">
            <h3 className="text-sm font-semibold text-white">{confirm.title}</h3>
            {confirm.body && <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-gray-400">{confirm.body}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => answerConfirm(false)}
                className="rounded-full border border-border px-3 py-1 text-xs text-gray-300 hover:border-gray-500"
              >
                {confirm.cancelLabel}
              </button>
              <button
                autoFocus
                onClick={() => answerConfirm(true)}
                className={`rounded-full px-3 py-1 text-xs font-medium text-white transition ${
                  confirm.danger ? 'bg-accent hover:brightness-110' : 'border border-accent2/60 text-accent2 hover:bg-accent2/10'
                }`}
              >
                {confirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
