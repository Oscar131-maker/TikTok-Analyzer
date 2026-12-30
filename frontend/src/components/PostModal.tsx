import { useEffect, useRef, useState } from 'react'
import { Check, Copy, ExternalLink, Heart, Loader2, MapPin, Music2, Play, Plus, Scissors, Tags, Trash2, X, XCircle } from 'lucide-react'
import { api, pollJob } from '../api'
import type { Category, Job, PostDetail } from '../types'
import Progress from './Progress'
import SlideAnnotator from './SlideAnnotator'
import TranscriptPanel from './TranscriptPanel'
import { confirmDialog, toast } from './Toast'

const TABS = ['Media', 'Clips', 'Audio', 'Transcripción', 'Caption', 'Comentarios', 'Métricas', 'Slides', 'Notas'] as const
type Tab = (typeof TABS)[number]

function fmt(n: number | null | undefined): string {
  if (n == null || n < 0) return '—'
  return n.toLocaleString()
}

const fmtClipTime = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`

function ActionButton({
  label, onRun, busy,
}: { label: string; onRun: () => Promise<string>; busy: boolean }) {
  const [running, setRunning] = useState(false)
  const [msg, setMsg] = useState('')
  const run = async () => {
    setRunning(true)
    setMsg('')
    try {
      setMsg(await onRun())
    } catch (e) {
      setMsg(`Error: ${(e as Error).message}`)
    } finally {
      setRunning(false)
    }
  }
  return (
    <span className="inline-flex items-center gap-2">
      <button
        onClick={run}
        disabled={running || busy}
        className="px-3 py-1.5 rounded-md bg-panel border border-border text-xs hover:border-accent disabled:opacity-50"
      >
        {running && <Loader2 size={12} className="animate-spin" aria-hidden />}
        {running ? 'Procesando…' : label}
      </button>
      {running && <Progress value={null} className="w-16" />}
      {msg && <span className="text-[11px] text-gray-500">{msg}</span>}
    </span>
  )
}

export default function PostModal({
  postId,
  onClose,
  onDeleted,
}: {
  postId: string
  onClose: () => void
  onDeleted?: () => void
}) {
  const [post, setPost] = useState<PostDetail | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('Media')
  const [slideIdx, setSlideIdx] = useState(0)
  const [noteKind, setNoteKind] = useState('general')
  const [noteText, setNoteText] = useState('')
  const [copiedAll, setCopiedAll] = useState(false)
  const [allCats, setAllCats] = useState<Category[]>([])
  const [catMenu, setCatMenu] = useState(false)
  const [newCat, setNewCat] = useState('')
  const [clipJob, setClipJob] = useState<{ prog: number; msg: string; running: boolean } | null>(null)
  const clipVideo = useRef<HTMLVideoElement | null>(null)
  const clipEnd = useRef<number | null>(null)

  const reload = async () => {
    try {
      setPost(await api.postDetail(postId))
      setLoadError(null)
    } catch (e) {
      setLoadError((e as Error).message)
    }
  }

  useEffect(() => {
    // Reset per-post UI state so switching posts never leaks the previous
    // tab, slide index or clip job into the new post.
    setPost(null)
    setLoadError(null)
    setTab('Media')
    setSlideIdx(0)
    setCatMenu(false)
    setClipJob(null)
    clipEnd.current = null
    reload()
    api.categories().then(setAllCats).catch(() => {})
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId])

  if (!post) {
    return (
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50">
        {loadError ? (
          <div className="flex flex-col items-center gap-3 text-center">
            <p className="text-sm text-red-400">No se pudo cargar el post: {loadError}</p>
            <div className="flex gap-2">
              <button
                onClick={reload}
                className="px-3 py-1.5 rounded-md bg-panel border border-border text-xs text-gray-200 hover:border-accent"
              >
                Reintentar
              </button>
              <button
                onClick={onClose}
                className="px-3 py-1.5 rounded-md border border-border text-xs text-gray-400 hover:text-gray-200"
              >
                Cerrar
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-gray-400 text-sm">
            <Loader2 size={16} className="animate-spin" aria-hidden />
            Cargando post…
          </div>
        )}
      </div>
    )
  }

  const runJob = async (start: () => Promise<{ job_id: string }>) => {
    const { job_id } = await start()
    const job: Job = await pollJob(job_id)
    await reload()
    return job.status === 'error' ? `Error: ${job.detail}` : job.detail || 'OK'
  }

  const runDetect = async () => {
    setClipJob({ prog: 0, msg: 'Iniciando…', running: true })
    try {
      const { job_id } = await api.detectClips(postId)
      const job = await pollJob(job_id, (j) =>
        setClipJob({ prog: j.progress ?? 0, msg: j.detail ?? 'Analizando…', running: true }))
      await reload()
      setClipJob({
        prog: 100,
        running: false,
        msg: job.status === 'error' ? `Error: ${job.detail}` : `${job.detail}`,
      })
    } catch (e) {
      setClipJob({ prog: 0, running: false, msg: `Error: ${(e as Error).message}` })
    }
  }

  const addNote = async () => {
    if (!noteText.trim()) return
    try {
      await api.addNote(postId, noteKind, noteText.trim())
      setNoteText('')
      await reload()
    } catch (e) {
      toast(`No se pudo guardar la nota: ${(e as Error).message}`, 'error')
    }
  }

  const copyAllOcr = async () => {
    try {
      // Refetch so manually edited+saved OCR is always what gets copied
      const fresh = await api.postDetail(post.id)
      const blocks = fresh.slides.map((s) => `Slide ${s.n}\n${s.ocr_text ?? ''}`)
      await navigator.clipboard.writeText(`Enlace: ${post.url ?? ''}\n` + blocks.join('\n'))
      setCopiedAll(true)
      setTimeout(() => setCopiedAll(false), 1500)
    } catch (e) {
      toast(`No se pudo copiar: ${(e as Error).message}`, 'error')
    }
  }

  const media = post.media
  const isVideo = post.type === 'Video'
  const isSlideshow = post.type === 'Slideshow'
  // TikTok slideshows also carry a music track (musicMeta.playUrl)
  const hasAudio = isVideo || isSlideshow
  const assignedIds = (post.categories ?? []).map((c) => c.id)

  const toggleCat = async (id: number) => {
    const next = assignedIds.includes(id)
      ? assignedIds.filter((x) => x !== id)
      : [...assignedIds, id]
    try {
      await api.setPostCategories(post.id, next)
      await reload()
    } catch (e) {
      toast(`No se pudo actualizar categorías: ${(e as Error).message}`, 'error')
    }
  }

  const createCat = async () => {
    const name = newCat.trim()
    if (!name) return
    try {
      const c = await api.createCategory(name)
      setAllCats((prev) => (prev.some((x) => x.id === c.id) ? prev : [...prev, c]))
      await api.setPostCategories(post.id, [...assignedIds, c.id])
      setNewCat('')
      await reload()
    } catch (e) {
      toast(`No se pudo crear la categoría: ${(e as Error).message}`, 'error')
    }
  }

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div
        className={`w-full ${tab === 'Transcripción' || tab === 'Slides' || tab === 'Clips' ? 'max-w-6xl' : 'max-w-4xl'} max-h-[90vh] overflow-y-auto rounded-2xl bg-surface border border-border shadow-pop`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-3 bg-surface/95 border-b border-border backdrop-blur">
          <div className="flex items-center gap-3 text-sm">
            <span className="font-semibold text-white">@{post.profile_username}</span>
            <span className="text-gray-500">{post.type}{post.product_type ? ` · ${post.product_type}` : ''}</span>
            {post.video_duration != null && post.video_duration > 0 && (
              <span className="text-gray-500">{Math.round(post.video_duration)}s</span>
            )}
            {post.timestamp && (
              <span className="text-gray-500">{new Date(post.timestamp).toLocaleString()}</span>
            )}
          </div>
          <div className="flex items-center gap-3">
            {post.url && (
              <a href={post.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-accent hover:underline">
                Abrir en TikTok <ExternalLink size={13} aria-hidden />
              </a>
            )}
            {post.source === 'manual' && onDeleted && (
              <button
                onClick={async () => {
                  const ok = await confirmDialog({
                    title: 'Eliminar este post',
                    body: 'Se eliminará el post y su media de la biblioteca.',
                    confirmLabel: 'Eliminar',
                    danger: true,
                  })
                  if (!ok) return
                  await api.deletePost(post.id)
                  onDeleted()
                  onClose()
                }}
                className="text-xs text-red-400 hover:text-red-300"
              >
                <Trash2 size={13} aria-hidden />
                Eliminar
              </button>
            )}
            <button onClick={onClose} aria-label="Cerrar" className="text-gray-400 hover:text-white">
              <X size={18} aria-hidden />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 px-5 pt-3 border-b border-border overflow-x-auto">
          {TABS.map((t) => {
            if (t === 'Clips' && !isVideo) return null
            return (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`px-3 py-2.5 text-xs font-medium -mb-px border-b-2 whitespace-nowrap transition ${
                  tab === t
                    ? 'text-white border-accent'
                    : 'text-gray-400 border-transparent hover:text-gray-200'
                }`}
              >
                {t}
                {t === 'Clips' && post.clips.length > 0 && ` (${post.clips.length})`}
                {t === 'Slides' && post.slides.length > 0 && ` (${post.slides.length})`}
              </button>
            )
          })}
        </div>

        {/* Categories — Notion-style tags */}
        <div className="flex flex-wrap items-center gap-1.5 px-5 py-2 border-b border-border">
          <Tags size={13} className="text-gray-500" aria-hidden />
          {(post.categories ?? []).map((c) => (
            <button
              key={c.id}
              onClick={() => toggleCat(c.id)}
              title="Quitar categoría"
              className="flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition hover:opacity-80"
              style={{
                borderColor: `${c.color ?? '#6e768a'}66`,
                color: c.color ?? '#9aa4b8',
                background: `${c.color ?? '#6e768a'}1f`,
              }}
            >
              {c.name}
              <X size={10} aria-hidden />
            </button>
          ))}
          <div className="relative">
            <button
              onClick={() => setCatMenu((v) => !v)}
              aria-expanded={catMenu}
              className="flex items-center gap-1 rounded-full border border-dashed border-border px-2 py-0.5 text-[11px] text-gray-500 hover:border-accent hover:text-accent"
            >
              <Plus size={10} aria-hidden /> Añadir
            </button>
            {catMenu && (
              <>
                <button aria-hidden tabIndex={-1} className="fixed inset-0 z-40 cursor-default" onClick={() => setCatMenu(false)} />
                <div className="absolute left-0 z-50 mt-1 w-56 rounded-lg border border-border bg-raised p-2 shadow-pop">
                  {allCats.length === 0 && (
                    <p className="px-2 py-1 text-[11px] text-gray-500">Aún no hay categorías.</p>
                  )}
                  {allCats.map((c) => {
                    const on = assignedIds.includes(c.id)
                    return (
                      <div key={c.id} className="group/cat flex items-center rounded-md hover:bg-white/5">
                        <button
                          onClick={() => toggleCat(c.id)}
                          className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-xs text-gray-300"
                        >
                          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: c.color ?? '#6e768a' }} aria-hidden />
                          <span className="truncate">{c.name}</span>
                          {on && <Check size={12} className="ml-auto text-accent" aria-hidden />}
                        </button>
                        <button
                          onClick={async () => {
                            const ok = await confirmDialog({
                              title: `Eliminar la categoría "${c.name}"`,
                              body: 'Se quitará de todos los posts.',
                              confirmLabel: 'Eliminar',
                              danger: true,
                            })
                            if (!ok) return
                            try {
                              await api.deleteCategory(c.id)
                              setAllCats((prev) => prev.filter((x) => x.id !== c.id))
                              await reload()
                            } catch (e) {
                              toast(`No se pudo eliminar la categoría: ${(e as Error).message}`, 'error')
                            }
                          }}
                          title="Eliminar categoría"
                          className="mr-1 hidden rounded p-1 text-gray-600 hover:text-red-400 group-hover/cat:block"
                        >
                          <Trash2 size={11} aria-hidden />
                        </button>
                      </div>
                    )
                  })}
                  <div className="mt-1 flex gap-1 border-t border-border pt-2">
                    <input
                      value={newCat}
                      onChange={(e) => setNewCat(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && createCat()}
                      placeholder="Nueva categoría…"
                      className="min-w-0 flex-1 rounded-md border border-border bg-panel px-2 py-1 text-[11px] text-gray-200 outline-none focus:border-accent"
                    />
                    <button
                      onClick={createCat}
                      disabled={!newCat.trim()}
                      className="rounded-md bg-accent px-2 py-1 text-[11px] text-white disabled:opacity-40"
                    >
                      Crear
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="p-5">
          {/* MEDIA */}
          {tab === 'Media' && (
            <div className="space-y-4">
              {isVideo && media.video ? (
                <video src={media.video} controls className="max-h-[60vh] rounded-md mx-auto" />
              ) : isSlideshow && post.slides.length > 0 ? (
                <div className="flex gap-2 overflow-x-auto pb-2">
                  {post.slides.map((s) => (
                    <img key={s.n} src={s.image_url ?? undefined} alt="" className="h-56 rounded-md border border-border" />
                  ))}
                </div>
              ) : (
                <img src={media.image ?? post.display_url ?? undefined} alt="" className="max-h-[60vh] rounded-md mx-auto" />
              )}
              <div className="flex flex-wrap items-center gap-2">
                <ActionButton
                  label="Descargar media"
                  onRun={() => runJob(() => api.downloadMedia(post.id))}
                  busy={false}
                />
              </div>
              {post.music && (
                <p className="text-xs text-gray-400">
                  <Music2 size={13} className="inline -mt-0.5 mr-1" aria-hidden />{(post.music as Record<string, string>).song_name ?? ''}{' '}
                  {(post.music as Record<string, string>).artist_name ?? ''}
                </p>
              )}
              {post.alt_text && <p className="text-xs text-gray-500">ALT: {post.alt_text}</p>}
            </div>
          )}

          {/* AUDIO — isolated audio player */}
          {tab === 'Audio' && (
            <div className="space-y-4">
              {!hasAudio && <p className="text-sm text-gray-500">Este post no tiene audio (no es un video ni slideshow).</p>}
              {hasAudio && (
                <div className="rounded-md bg-panel border border-border p-4 space-y-3">
                  <p className="text-[11px] font-medium text-gray-500">Pista de audio</p>
                  {post.audio_url ? (
                    <audio src={post.audio_url} controls className="w-full" />
                  ) : (
                    <>
                      <p className="text-sm text-gray-500">
                        El audio aún no está extraído. Extráelo del video con ffmpeg (o quedará disponible
                        automáticamente si ya se usó para transcribir).
                      </p>
                      <ActionButton
                        label="Extraer audio del video"
                        onRun={() => runJob(() => api.extractAudio(post.id))}
                        busy={false}
                      />
                    </>
                  )}
                  {post.music && (
                    <p className="text-xs text-gray-400">
                      <Music2 size={13} className="inline -mt-0.5 mr-1" aria-hidden />{(post.music as Record<string, string>).song_name ?? ''}{' '}
                      {(post.music as Record<string, string>).artist_name ?? ''}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TRANSCRIPTION */}
          {tab === 'Transcripción' && (
            <div className="space-y-4">
              {!isVideo && <p className="text-sm text-gray-500">Solo los videos tienen transcripción (los slideshows usan OCR).</p>}
              {isVideo && (
                <>
                  <ActionButton
                    label={post.transcript ? 'Re-transcribir' : 'Transcribir audio'}
                    onRun={() => runJob(() => api.transcribe(post.id))}
                    busy={false}
                  />
                  {post.transcript ? (
                    <TranscriptPanel post={post} />
                  ) : (
                    <p className="text-sm text-gray-500">Aún no hay transcripción.</p>
                  )}
                </>
              )}
            </div>
          )}

          {/* CAPTION */}
          {tab === 'Caption' && (
            <div className="space-y-4">
              <div className="rounded-md bg-panel border border-border p-4">
                <p className="text-[11px] font-medium text-gray-500 mb-2">Caption</p>
                <p className="whitespace-pre-wrap text-sm text-gray-200">{post.caption || '—'}</p>
              </div>
              <div className="flex flex-wrap gap-4 text-sm">
                <div>
                  <p className="text-[11px] font-medium text-gray-500 mb-1">Hashtags ({post.hashtags?.length ?? 0})</p>
                  <div className="flex flex-wrap gap-1">
                    {(post.hashtags ?? []).map((h) => (
                      <span key={h} className="text-xs px-2 py-0.5 rounded-full bg-blue-600/20 text-blue-300">#{h}</span>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-gray-500 mb-1">Menciones ({post.mentions?.length ?? 0})</p>
                  <div className="flex flex-wrap gap-1">
                    {(post.mentions ?? []).map((m) => (
                      <span key={m} className="text-xs px-2 py-0.5 rounded-full bg-accent2/15 text-accent2">@{m}</span>
                    ))}
                  </div>
                </div>
              </div>
              {post.location_name && <p className="text-xs text-gray-400"><MapPin size={13} className="inline -mt-0.5 mr-1" aria-hidden />{post.location_name}</p>}
            </div>
          )}

          {/* COMMENTS */}
          {tab === 'Comentarios' && (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <ActionButton
                  label="Scrapear comentarios (Apify)"
                  onRun={() => runJob(() => api.comments(post.id))}
                  busy={false}
                />
                <span className="text-xs text-gray-500">{post.comments_count ?? 0} comentarios según TikTok</span>
              </div>
              {post.comments.length === 0 && (post.latest_comments?.length ?? 0) === 0 && (
                <p className="text-sm text-gray-500">Sin comentarios guardados.</p>
              )}
              <ul className="space-y-2">
                {(post.comments.length > 0 ? post.comments : post.latest_comments ?? []).map((c) => (
                  <li key={c.id} className="rounded-md bg-panel border border-border p-3 text-sm">
                    <div className="flex items-center gap-2 text-xs text-gray-500 mb-1">
                      <span className="text-gray-300 font-medium">@{c.owner_username ?? c.ownerUsername ?? '?'}</span>
                      <span>{new Date(c.timestamp).toLocaleDateString()}</span>
                      <span className="inline-flex items-center gap-1"><Heart size={12} aria-hidden /> {c.likes_count ?? c.likesCount ?? 0}</span>
                    </div>
                    <p className="text-gray-200">{c.text || <em className="text-gray-500">[media]</em>}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* METRICS */}
          {tab === 'Métricas' && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <ActionButton
                  label="Actualizar métricas desde TikTok"
                  onRun={() => runJob(() => api.refreshPost(post.id))}
                  busy={false}
                />
                <span className="text-[11px] text-gray-600">~1 resultado de Apify</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'Likes', value: fmt(post.likes_count) },
                { label: 'Comentarios', value: fmt(post.comments_count) },
                { label: 'Reproducciones', value: fmt(post.video_play_count) },
                { label: 'Compartidos', value: fmt(post.share_count) },
                { label: 'Guardados', value: fmt(post.collect_count) },
                { label: 'Reposts', value: fmt(post.repost_count) },
                { label: 'Duración', value: post.video_duration ? `${Math.round(post.video_duration)}s` : '—' },
                { label: 'Ratio comments/likes', value: post.likes_count && post.likes_count > 0 && post.comments_count != null
                    ? `${((post.comments_count / post.likes_count) * 100).toFixed(2)}%` : '—' },
                { label: 'Tipo', value: post.type },
                { label: 'Producto', value: post.product_type ?? '—' },
                { label: 'Fijado', value: post.is_pinned ? 'Sí' : 'No' },
              ].map((m) => (
                <div key={m.label} className="rounded-md bg-panel border border-border p-3">
                  <p className="text-[11px] font-medium text-gray-500">{m.label}</p>
                  <p className="text-lg font-semibold text-white mt-1">{m.value}</p>
                </div>
              ))}
              </div>
            </div>
          )}

            {/* CLIPS — detected scene cuts, each playable on its own */}
          {tab === 'Clips' && (
            <div className="space-y-4">
              {media.video ? (
                <video
                  ref={clipVideo}
                  src={media.video}
                  controls
                  className="max-h-[46vh] rounded-md mx-auto"
                  onTimeUpdate={(e) => {
                    const v = e.currentTarget
                    if (clipEnd.current != null && v.currentTime >= clipEnd.current) {
                      v.pause()
                      clipEnd.current = null
                    }
                  }}
                />
              ) : (
                <p className="text-sm text-gray-500">Descarga la media del post para previsualizar los clips.</p>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <button
                  onClick={runDetect}
                  disabled={clipJob?.running}
                  className="px-3 py-1.5 rounded-md bg-panel border border-border text-xs hover:border-accent disabled:opacity-50"
                >
                  {clipJob?.running
                    ? 'Analizando…'
                    : post.clips.length ? 'Re-detectar cortes' : 'Detectar cortes'}
                </button>
                {clipJob?.running ? (
                  <Progress value={clipJob.prog || null} label={clipJob.msg} className="w-56" />
                ) : (
                  clipJob?.msg && (
                    <span className={`text-[11px] ${clipJob.msg.startsWith('Error') ? 'text-red-400' : 'text-gray-500'}`}>
                      {clipJob.msg}
                    </span>
                  )
                )}
                {post.clips.length > 0 && (
                  <span className="ml-auto text-xs text-gray-500">{post.clips.length} clips</span>
                )}
              </div>

              {post.clips.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                  {post.clips.map((c) => (
                    <button
                      key={c.n}
                      onClick={() => {
                        const v = clipVideo.current
                        if (!v) return
                        v.currentTime = c.start_s
                        clipEnd.current = c.end_s
                        v.play()?.catch(() => {})
                        v.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
                      }}
                      title={`Reproducir clip ${c.n}`}
                      className="group rounded-lg overflow-hidden border border-border bg-panel text-left hover:border-accent transition"
                    >
                      <div className="relative aspect-video bg-black">
                        {c.thumb_url ? (
                          <img src={c.thumb_url} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <div className="grid h-full place-items-center text-gray-600">
                            <Scissors size={18} aria-hidden />
                          </div>
                        )}
                        <span className="absolute inset-0 grid place-items-center bg-black/30 opacity-0 group-hover:opacity-100 transition">
                          <Play size={22} className="text-white" fill="currentColor" aria-hidden />
                        </span>
                        <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1 text-[10px] tabular-nums text-gray-200">
                          {(c.end_s - c.start_s).toFixed(1)}s
                        </span>
                      </div>
                      <div className="flex justify-between px-2 py-1.5 text-[11px] text-gray-300">
                        <span>Clip {c.n}</span>
                        <span className="tabular-nums text-gray-500">
                          {fmtClipTime(c.start_s)}–{fmtClipTime(c.end_s)}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

        {/* SLIDES — one slate per slideshow image, red drawing */}
          {tab === 'Slides' && (
            <div className="space-y-4">
              {!isSlideshow && <p className="text-sm text-gray-500">Este post no es un slideshow.</p>}
              {isSlideshow && post.slides.length === 0 && (
                <div className="space-y-3">
                  <p className="text-sm text-gray-500">No hay slides descargados.</p>
                  <ActionButton label="Descargar media" onRun={() => runJob(() => api.downloadMedia(post.id))} busy={false} />
                </div>
              )}
              {isSlideshow && post.slides.length > 0 && (
                <>
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="flex gap-1">
                      {post.slides.map((s, i) => (
                        <button
                          key={s.n}
                          onClick={() => setSlideIdx(i)}
                          className={`w-9 h-9 rounded-md text-xs border ${
                            i === slideIdx ? 'border-accent text-white bg-accent/20' : 'border-border text-gray-400'
                          }`}
                        >
                          {s.n}
                        </button>
                      ))}
                    </div>
                    <ActionButton label="OCR en todos los slides" onRun={() => runJob(() => api.ocr(post.id))} busy={false} />
                    <button
                      onClick={copyAllOcr}
                      className="px-3 py-1.5 rounded-md bg-panel border border-border text-xs hover:border-gray-500"
                    >
                      {copiedAll
                        ? <><Check size={13} aria-hidden /> Copiado</>
                        : <><Copy size={13} aria-hidden /> Copiar todos los OCR</>}
                    </button>
                  </div>
                  <SlideAnnotator
                    key={post.slides[slideIdx].id}
                    slide={post.slides[slideIdx]}
                    postId={post.id}
                    onChanged={reload}
                  />
                </>
              )}
            </div>
          )}

          {/* NOTES */}
          {tab === 'Notas' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <select
                    value={noteKind}
                    onChange={(e) => setNoteKind(e.target.value)}
                    className="rounded-md bg-panel border border-border px-2 py-1.5 text-xs"
                  >
                    <option value="general">General</option>
                    <option value="works">Funciona</option>
                    <option value="doesnt_work">No funciona</option>
                  </select>
                  <button onClick={addNote} className="px-3 py-1.5 rounded-md bg-accent text-white text-xs hover:bg-[#e0264a]">
                    Agregar
                  </button>
                </div>
                <textarea
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) addNote() }}
                  placeholder="Escribe una observación… (Ctrl+Enter para guardar)"
                  rows={4}
                  className="w-full rounded-md bg-panel border border-border px-3 py-2 text-sm outline-none focus:border-accent resize-y"
                />
              </div>
              <ul className="space-y-2">
                {post.notes.map((n) => (
                  <li key={n.id} className="flex items-start justify-between rounded-md bg-panel border border-border p-3 text-sm">
                    <div>
                      <span className={`inline-flex items-center gap-1 text-xs font-medium ${
                        n.kind === 'works' ? 'text-emerald-400' : n.kind === 'doesnt_work' ? 'text-red-400' : 'text-gray-500'
                      }`}>
                        {n.kind === 'works'
                          ? <><Check size={12} aria-hidden /> funciona</>
                          : n.kind === 'doesnt_work'
                            ? <><XCircle size={12} aria-hidden /> no funciona</>
                            : 'nota'}
                      </span>
                      <p className="text-gray-200 mt-1">{n.text}</p>
                    </div>
                    <button
                      onClick={() =>
                        api.deleteNote(n.id)
                          .then(reload)
                          .catch((e) => toast(`No se pudo borrar la nota: ${(e as Error).message}`, 'error'))}
                      className="text-gray-500 hover:text-red-400 text-xs"
                    >
                      borrar
                    </button>
                  </li>
                ))}
                {post.notes.length === 0 && <p className="text-sm text-gray-500">Sin notas todavía.</p>}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
