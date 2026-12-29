import { useEffect, useMemo, useState } from 'react'
import { api, pollJob } from '../api'
import type { Job } from '../types'
import Progress from './Progress'

// Indicative Apify cost per result (~$3.7/1k for clockworks/tiktok-scraper,
// media download add-ons billed extra) — plan-dependent
const est = (n: number) =>
  n * 0.0037 < 0.01 ? '<$0.01 est.' : `~$${(n * 0.0037).toFixed(2)} est.`

// tiktok.com/@user/video|photo/{id}, share links vt./vm.tiktok.com/<code> or /t/<code>
const VALID = /^https?:\/\/(?:(?:vt|vm)\.tiktok\.com\/[\w-]+\/?|(?:[a-z0-9]+\.)?tiktok\.com\/(?:t\/|[a-z0-9]*@?[\w.-]+\/(?:video|photo)\/[0-9]+))/i

/** Paste-box for saving loose video/slideshow URLs into the library. */
export default function SavePostsForm({ onDone }: { onDone: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [prog, setProg] = useState<number | null>(null)
  const [recoverable, setRecoverable] = useState<Job | null>(null)

  const urls = useMemo(
    () => text.split('\n').map((s) => s.trim()).filter(Boolean),
    [text],
  )
  const invalid = urls.filter((u) => !VALID.test(u))

  /** Poll a job to completion, updating progress UI along the way. */
  const watch = async (jobId: string, onFinish?: (j: Job) => void) => {
    setBusy(true)
    try {
      const job = await pollJob(jobId, (j) => {
        setProg(j.progress && j.progress > 0 ? j.progress : null)
        setStatus(
          j.status === 'running'
            ? j.detail || 'Scrapeando y descargando media…'
            : j.status,
        )
      })
      setStatus(job.status === 'error' ? `Error: ${job.detail}` : `Listo: ${job.detail}`)
      if (job.status !== 'error') onFinish?.(job)
    } catch (e) {
      setStatus(`Error: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  // Re-attach to a job still running on the server, and offer free recovery
  // for an interrupted one whose Apify dataset was already paid for.
  useEffect(() => {
    let cancelled = false
    api.jobs().then((list) => {
      if (cancelled) return
      const running = list.find(
        (j) => j.status === 'running' &&
          (j.kind === 'scrape' || j.kind === 'recover'))
      if (running) {
        watch(running.id, () => onDone())
        return
      }
      const interrupted = list.find(
        (j) => j.status === 'error' && j.kind === 'scrape' && j.dataset_id)
      if (interrupted) setRecoverable(interrupted)
    }).catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const submit = async () => {
    const valid = urls.filter((u) => VALID.test(u))
    if (!valid.length || busy) return
    setStatus('Lanzando actor…')
    try {
      const { job_id } = await api.savePosts(valid)
      await watch(job_id, () => { setText(''); onDone() })
    } catch (e) {
      setStatus(`Error: ${(e as Error).message}`)
    }
  }

  return (
    <div className="rounded-lg border border-border bg-panel p-3 space-y-2">
      <label className="block text-xs text-gray-400">
        URLs de videos — una por línea (video o slideshow de cualquier cuenta)
      </label>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        placeholder={'https://www.tiktok.com/@usuario/video/7440123456789\nhttps://vt.tiktok.com/ZSabcdef/'}
        className="w-full rounded-md bg-panel border border-border px-3 py-2 text-xs text-gray-200 font-mono outline-none focus:border-accent resize-y placeholder:text-gray-600"
      />
      <div className="flex items-center gap-3">
        <button
          onClick={submit}
          disabled={busy || urls.length === 0}
          className="rounded-md bg-accent px-4 py-1.5 text-xs font-medium text-white hover:bg-[#e0264a] disabled:opacity-50"
        >
          {busy ? 'Guardando…' : `Guardar y analizar (${urls.length})`}
        </button>
        <span className="text-[11px] text-gray-500">
          {urls.length > 0 && `${urls.length} resultados = ${est(urls.length)}`}
        </span>
        {invalid.length > 0 && (
          <span className="text-[11px] text-amber-500">
            {invalid.length} URL(s) no son de post — se ignorarán
          </span>
        )}
      </div>
      {busy && <Progress value={prog} />}
      {recoverable && !busy && (
        <div className="flex items-center gap-2 rounded-md border border-amber-600/40 bg-amber-600/10 px-3 py-2 text-[11px] text-amber-200">
          <span className="flex-1">
            Un scrape se interrumpió pero su dataset de Apify ya está pagado —
            puedes recuperarlo sin costo.
          </span>
          <button
            onClick={async () => {
              const job = recoverable
              setRecoverable(null)
              try {
                const { job_id } = await api.recoverJob(job.id)
                await watch(job_id, () => onDone())
              } catch (e) {
                setStatus(`Error: ${(e as Error).message}`)
              }
            }}
            className="rounded bg-amber-600 px-2 py-0.5 font-medium text-white hover:bg-amber-500"
          >
            Recuperar
          </button>
        </div>
      )}
      {status && (
        <p className={`text-[11px] ${status.startsWith('Error') ? 'text-red-400' : 'text-gray-400'}`}>
          {status}
        </p>
      )}
    </div>
  )
}
