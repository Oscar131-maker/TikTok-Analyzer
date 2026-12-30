import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Copy, Eraser, Save, Undo2 } from 'lucide-react'
import { api } from '../api'
import type { Slide } from '../types'

interface Props {
  slide: Slide
  postId: string
  onChanged: () => Promise<void> | void
}

/** Slide viewer: image on the left, editable OCR on the right, and a white
 *  slate (exact aspect ratio of the image) below for red-ink annotations. */
export default function SlideAnnotator({ slide, postId, onChanged }: Props) {
  const imgRef = useRef<HTMLImageElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [drawing, setDrawing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [slateMsg, setSlateMsg] = useState('')
  const [natural, setNatural] = useState<[number, number] | null>(null)

  const [draft, setDraft] = useState(slide.ocr_text ?? '')
  const [savedText, setSavedText] = useState(slide.ocr_text ?? '')
  const [ocrMsg, setOcrMsg] = useState('')
  const [copied, setCopied] = useState(false)

  const fitCanvas = useCallback(() => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    if (!wrap || !canvas) return
    canvas.width = wrap.clientWidth
    canvas.height = wrap.clientHeight
  }, [])

  useEffect(() => {
    window.addEventListener('resize', fitCanvas)
    return () => window.removeEventListener('resize', fitCanvas)
  }, [fitCanvas])

  useEffect(() => { fitCanvas() }, [natural, fitCanvas])

  const dirty = draft !== savedText

  const saveOcr = async () => {
    setOcrMsg('')
    try {
      await api.updateSlideOcr(slide.id, draft)
      setSavedText(draft)
      setOcrMsg('Guardado')
      await onChanged()
    } catch (e) {
      setOcrMsg(`Error al guardar: ${(e as Error).message}`)
    }
  }

  const undoOcr = () => { setDraft(savedText); setOcrMsg('') }

  const copySlideOcr = async () => {
    try {
      await navigator.clipboard.writeText(draft)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch (e) {
      setOcrMsg(`No se pudo copiar: ${(e as Error).message}`)
    }
  }

  const pos = (e: React.MouseEvent) => {
    const canvas = canvasRef.current!
    const r = canvas.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const start = (e: React.MouseEvent) => {
    const ctx = canvasRef.current?.getContext('2d')
    if (!ctx) return
    ctx.strokeStyle = '#ff1f1f'
    ctx.lineWidth = 3
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const p = pos(e)
    ctx.beginPath()
    ctx.moveTo(p.x, p.y)
    setDrawing(true)
    setSaved(false)
  }

  const move = (e: React.MouseEvent) => {
    if (!drawing) return
    const ctx = canvasRef.current?.getContext('2d')
    if (!ctx) return
    const p = pos(e)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
  }

  const end = () => setDrawing(false)

  const clear = () => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height)
    setSaved(false)
  }

  const save = async () => {
    const slate = canvasRef.current
    if (!slate) return
    setSaving(true)
    setSlateMsg('')
    try {
      // White slate + strokes, exported at the image's natural resolution
      const out = document.createElement('canvas')
      out.width = natural?.[0] ?? slate.width
      out.height = natural?.[1] ?? slate.height
      const ctx = out.getContext('2d')!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, out.width, out.height)
      ctx.drawImage(slate, 0, 0, slate.width, slate.height, 0, 0, out.width, out.height)
      const blob = await new Promise<Blob | null>((r) => out.toBlob(r, 'image/png'))
      if (!blob) {
        setSlateMsg('Error: no se pudo exportar la imagen')
        return
      }
      await api.saveAnnotation(postId, slide.n, blob)
      setSaved(true)
      setSlateMsg('Guardada')
    } catch (e) {
      setSlateMsg(`Error al guardar: ${(e as Error).message}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
      {/* LEFT — clean slide image */}
      <div>
        <img
          ref={imgRef}
          src={slide.image_url ?? undefined}
          onLoad={(e) => {
            const i = e.currentTarget
            if (i.naturalWidth) setNatural([i.naturalWidth, i.naturalHeight])
          }}
          alt={`slide ${slide.n}`}
          className="w-full h-auto max-h-[70vh] object-contain rounded-md border border-border"
          draggable={false}
        />
      </div>

      {/* RIGHT — editable OCR + white slate */}
      <div className="space-y-4 min-w-0">
        <div>
          <div className="flex items-center justify-between mb-1">
            <p className="text-[11px] font-medium text-gray-500">
              Texto OCR — Slide {slide.n}
            </p>
            <button
              onClick={copySlideOcr}
              className="px-2 py-1 rounded bg-panel border border-border text-xs hover:border-gray-500"
            >
              {copied ? <><Check size={13} aria-hidden /> Copiado</> : <><Copy size={13} aria-hidden /> Copiar OCR</>}
            </button>
          </div>
          <textarea
            value={draft}
            onChange={(e) => { setDraft(e.target.value); setOcrMsg('') }}
            rows={10}
            placeholder="Sin OCR todavía — ejecútalo o escríbelo manualmente"
            className="w-full rounded-md bg-panel border border-border px-3 py-2 text-xs text-gray-200 font-mono outline-none focus:border-accent resize-y placeholder:text-gray-600"
          />
          <div className="flex items-center gap-2 mt-1 text-xs">
            <button
              onClick={saveOcr}
              disabled={!dirty}
              className="px-3 py-1 rounded bg-accent text-white hover:bg-[#e0264a] disabled:opacity-50"
            >
              <Save size={13} aria-hidden /> Guardar OCR
            </button>
            <button
              onClick={undoOcr}
              disabled={!dirty}
              className="px-2 py-1 rounded bg-panel border border-border hover:border-gray-500 disabled:opacity-50"
            >
              <Undo2 size={13} aria-hidden /> Deshacer
            </button>
            {ocrMsg && <span className="text-[11px] text-gray-500">{ocrMsg}</span>}
            {slide.ocr_status === 'error' && (
              <span className="text-xs text-red-400">OCR falló en este slide</span>
            )}
          </div>
        </div>

        <div>
          <p className="text-[11px] font-medium text-gray-500 mb-1">
            Pizarra — dibuja en rojo con el mouse
          </p>
          <div
            ref={wrapRef}
            className="relative w-full bg-white rounded-md border border-border"
            style={{ aspectRatio: natural ? `${natural[0]} / ${natural[1]}` : '4 / 5' }}
          >
            <canvas
              ref={canvasRef}
              onMouseDown={start}
              onMouseMove={move}
              onMouseUp={end}
              onMouseLeave={end}
              className="absolute inset-0 w-full h-full cursor-crosshair"
            />
          </div>
          <div className="flex items-center gap-2 mt-1 text-xs">
            <button onClick={clear} className="px-2 py-1 rounded bg-panel border border-border hover:border-gray-500">
              <Eraser size={13} aria-hidden /> Limpiar
            </button>
            <button
              onClick={save}
              disabled={saving}
              className="px-3 py-1 rounded bg-accent text-white hover:bg-[#e0264a] disabled:opacity-50"
            >
              {saving ? 'Guardando…' : saved ? <><Check size={13} aria-hidden /> Guardado</> : <><Save size={13} aria-hidden /> Guardar pizarra</>}
            </button>
            {slide.annotation_url && (
              <a
                href={slide.annotation_url}
                target="_blank"
                rel="noreferrer"
                className="px-2 py-1 rounded bg-panel border border-border hover:border-gray-500"
              >
                Ver anotación previa
              </a>
            )}
            {slateMsg && (
              <span className={`text-[11px] ${slateMsg.startsWith('Error') ? 'text-red-400' : 'text-gray-500'}`}>
                {slateMsg}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
