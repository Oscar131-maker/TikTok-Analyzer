import { Fragment, useMemo, useState } from 'react'
import { ArrowLeft, BarChart3, Check, Download, Heart, Info } from 'lucide-react'
import {
  Bar, CartesianGrid, Cell, ComposedChart, Line, LineChart, ReferenceLine,
  ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis,
} from 'recharts'
import { api } from '../api'
import Progress from './Progress'
import type { Post, PostDetail } from '../types'
import {
  aggregate, byCategory, byDayHour, deepAnalyze, durBucket, emojiCount, groupAvg,
  hasCta, histogram, median, pearson, questionCount, slidesBucket, topTerms,
  type DeepRow,
} from '../report/stats'

const DOW = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
const HOUR_B = ['0-4', '4-8', '8-12', '12-16', '16-20', '20-24']

const fmt = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${Math.round(n)}`)

function Card({ title, tip, children, className = '' }: {
  title: string; tip?: string; children: React.ReactNode; className?: string
}) {
  return (
    <section className={`rounded-lg border border-border bg-panel p-4 ${className}`}>
      <h3 className="text-[13px] font-semibold text-gray-300 mb-3 flex items-center gap-1.5">
        {title}
        {tip && (
          <span
            tabIndex={0}
            aria-label="Cómo leer esta gráfica"
            className="group relative inline-flex cursor-help text-gray-500 hover:text-accent focus-visible:text-accent"
          >
            <Info size={14} aria-hidden />
            {/* left-anchored so the bubble never clips outside the viewport;
                scrollable if the explanation is long on small screens */}
            <span
              role="tooltip"
              className="pointer-events-none absolute left-0 top-5 z-40 hidden w-80 max-w-[85vw] max-h-72 overflow-y-auto whitespace-pre-line rounded-lg border border-border bg-raised p-3.5 text-left text-[11px] font-sans font-normal leading-relaxed normal-case tracking-normal text-gray-200 shadow-pop group-hover:block group-focus:block"
            >
              {tip}
            </span>
          </span>
        )}
      </h3>
      {children}
    </section>
  )
}

function Kpi({ label, value, sub, tip }: { label: string; value: string; sub?: string; tip?: string }) {
  return (
    <div className="rounded-lg border border-border bg-panel p-3" title={tip}>
      <p className="text-[11px] font-medium text-gray-500">{label}</p>
      <p className="text-2xl font-display font-bold text-white mt-1">{value}</p>
      {sub && <p className="text-[11px] text-gray-500 mt-0.5">{sub}</p>}
    </div>
  )
}

const chartStyle = {
  contentStyle: { background: '#14141a', border: '1px solid #2a2a33', borderRadius: 8, fontSize: 11 },
  labelStyle: { color: '#9ca3af' },
  itemStyle: { color: '#e5e7eb' },
}

// Axis-label styling shared by every chart so users always know what
// each axis represents without guessing.
const AXIS_LABEL = { fontSize: 9, fill: '#6b7280' } as const
const xLabel = (value: string) =>
  ({ value, position: 'insideBottom', offset: -2, style: AXIS_LABEL }) as const
const yLabel = (value: string) =>
  ({ value, angle: -90, position: 'insideLeft', offset: 10, style: AXIS_LABEL }) as const

export default function ReportView({ posts, title, followers, savedMode, onClose }: {
  posts: Post[]
  title: string
  followers: number | null
  savedMode: boolean
  onClose: () => void
}) {
  const [deep, setDeep] = useState<DeepRow | null>(null)
  const [deepLoading, setDeepLoading] = useState(false)
  const [deepProg, setDeepProg] = useState('')
  const [deepPct, setDeepPct] = useState(0)
  const [exported, setExported] = useState(false)

  const r = useMemo(() => aggregate(posts), [posts])
  const meanComments = r.comments.length ? r.comments.reduce((a, b) => a + b, 0) / r.comments.length : 0
  const meanShares = r.shares.length ? r.shares.reduce((a, b) => a + b, 0) / r.shares.length : 0
  const meanSaves = r.saves.length ? r.saves.reduce((a, b) => a + b, 0) / r.saves.length : 0
  const meanViews = r.views.length ? r.views.reduce((a, b) => a + b, 0) / r.views.length : 0
  // TikTok signals: likes+comments+shares. Standard rate is per view;
  // follower-based kept when the profile has follower data.
  const meanEng = r.meanLikes + meanComments + meanShares
  const engRateViews = meanViews > 0 ? (meanEng / meanViews) * 100 : null
  const engRate = followers ? (meanEng / followers) * 100 : null

  const histLikes = useMemo(() => histogram(r.likes), [r])
  const histComments = useMemo(() => histogram(r.comments), [r])
  const histViews = useMemo(() => histogram(r.views.filter((v) => v > 0)), [r])

  const timeline = useMemo(() =>
    [...posts]
      .filter((p) => p.timestamp)
      .sort((a, b) => +new Date(a.timestamp!) - +new Date(b.timestamp!))
      .map((p) => ({
        date: new Date(p.timestamp!).toLocaleDateString('es', { month: 'short', day: 'numeric' }),
        eng: (p.likes_count ?? 0) + (p.comments_count ?? 0) + (p.share_count ?? 0),
      })), [posts])

  const heat = useMemo(() => byDayHour(posts), [posts])
  const maxHeat = Math.max(1, ...heat.map((h) => h.eng))
  const cell = (dow: number, hb: number) => {
    const lo = hb * 4
    const rows = heat.filter((h) => h.dow === dow && h.hour >= lo && h.hour < lo + 4)
    if (!rows.length) return null
    return rows.reduce((s, x) => s + x.eng * x.posts, 0) / rows.reduce((s, x) => s + x.posts, 0)
  }

  const byType = useMemo(() => groupAvg(posts, (p) => `${p.type}${p.product_type ? `/${p.product_type}` : ''}`), [posts])
  const catReport = useMemo(() => byCategory(posts), [posts])
  const byDur = useMemo(() => groupAvg(posts, (p) => durBucket(p.video_duration)), [posts])
  const byOwner = useMemo(() => groupAvg(posts, (p) => `@${p.profile_username}`), [posts])
  const slideshowSlides = useMemo(() =>
    groupAvg(
      posts.filter((p) => p.type === 'Slideshow'),
      (p) => slidesBucket(p.media?.slides ? Object.keys(p.media.slides).length : 2),
    ), [posts])

  const scatter = posts.map((p) => ({ x: p.likes_count ?? 0, y: p.comments_count ?? 0 }))

  const corrs = useMemo(() => {
    const rows = posts.map((p) => ({
      likes: p.likes_count ?? 0,
      capLen: (p.caption ?? '').length,
      hashtags: p.hashtags?.length ?? 0,
      emojis: emojiCount(p.caption),
      questions: questionCount(p.caption),
      dur: p.video_duration ?? null,
    }))
    const durRows = rows.filter((x) => x.dur != null)
    return [
      { feature: 'Longitud del caption', r: pearson(rows.map((x) => x.capLen), rows.map((x) => x.likes)) },
      { feature: 'Nº de hashtags', r: pearson(rows.map((x) => x.hashtags), rows.map((x) => x.likes)) },
      { feature: 'Nº de emojis', r: pearson(rows.map((x) => x.emojis), rows.map((x) => x.likes)) },
      { feature: 'Preguntas en caption', r: pearson(rows.map((x) => x.questions), rows.map((x) => x.likes)) },
      { feature: 'Duración del video', r: pearson(durRows.map((x) => x.dur!), durRows.map((x) => x.likes)) },
    ]
  }, [posts])

  const terms = useMemo(() => topTerms(posts, 'caption'), [posts])
  const tags = useMemo(() => topTerms(posts, 'hashtags'), [posts])
  const ctaSplit = useMemo(() =>
    groupAvg(posts, (p) => (hasCta(p.caption) ? 'Con CTA' : 'Sin CTA')), [posts])

  const loadDeep = async () => {
    setDeepLoading(true)
    setDeepPct(0)
    const details: PostDetail[] = []
    try {
      for (let i = 0; i < posts.length; i++) {
        setDeepProg(`${i + 1}/${posts.length} posts`)
        setDeepPct(((i + 1) / posts.length) * 100)
        details.push(await api.postDetail(posts[i].id))
      }
      setDeep(deepAnalyze(details))
      setDeepProg('')
    } catch (e) {
      setDeepProg(`Error: ${(e as Error).message}`)
    } finally {
      setDeepLoading(false)
    }
  }

  const exportMd = async () => {
    const css = `<style>body{font-family:ui-monospace,monospace;background:#101014;color:#e5e7eb;max-width:820px;margin:2rem auto;padding:0 1rem}h1{color:#fe2c55}h2{border-bottom:1px solid #2a2a33;padding-bottom:.3rem}table{border-collapse:collapse;width:100%;font-size:.85rem}th,td{border:1px solid #2a2a33;padding:.35rem .6rem;text-align:left}th{background:#1c1c24;color:#fe2c55}.k{color:#9ca3af}</style>\n\n`
    const tbl = (head: string[], rows: (string | number)[][]) =>
      `| ${head.join(' | ')} |\n|${head.map(() => '---').join('|')}|\n` +
      rows.map((r2) => `| ${r2.join(' | ')} |`).join('\n') + '\n'
    const md =
      css +
      `# Reporte — ${title}\n\n<span class="k">Generado: ${new Date().toLocaleString()} · ${r.n} posts</span>\n\n` +
      `## Resumen\n\n` + tbl(['Métrica', 'Valor'], [
        ['Likes media / mediana', `${Math.round(r.meanLikes).toLocaleString()} / ${Math.round(r.medLikes).toLocaleString()}`],
        ['Desv. estándar likes', Math.round(r.sdLikes).toLocaleString()],
        ['Compartidos / Guardados media', `${Math.round(meanShares).toLocaleString()} / ${Math.round(meanSaves).toLocaleString()}`],
        ...(engRateViews != null ? [['Engagement por view', `${engRateViews.toFixed(2)}%`]] : []),
        ...(engRate != null ? [['Engagement por seguidor', `${engRate.toFixed(2)}%`]] : []),
        ['Posts >1σ (hits) / >2σ (virales)', `${r.hits.length} / ${r.viral.length}`],
        ['Top post', r.top ? `${(r.top.likes_count ?? 0).toLocaleString()} ♥ ${r.top.url ?? ''}` : '—'],
      ]) +
      `\n## Por formato\n\n` + tbl(['Formato', 'Posts', 'Likes prom.', 'Comentarios prom.', 'Shares prom.', 'Views prom.'],
        byType.map((f) => [f.name, f.posts, f.avgLikes.toLocaleString(), f.avgComments.toLocaleString(), f.avgShares.toLocaleString(), f.avgViews.toLocaleString()])) +
      (catReport.rows.length ? `\n## Por categoría\n\n` + tbl(
        ['Categoría', 'Posts', 'Likes prom.', 'Lift vs media', 'Hit-rate >1σ', 'Formato ganador'],
        catReport.rows.map((c) => [
          c.name, c.posts, c.avgLikes.toLocaleString(),
          `${c.lift > 0 ? '+' : ''}${c.lift.toFixed(0)}%`,
          `${c.hitRate.toFixed(0)}%`, c.bestFormat ?? '—',
        ])) : '') +
      `\n## Correlaciones (r de Pearson vs likes)\n\n` + tbl(['Feature', 'r'], corrs.map((c) => [c.feature, c.r.toFixed(2)])) +
      `\n## Top términos del caption\n\n` + tbl(['Término', 'Posts', 'Likes prom.'], terms.map((t) => [t.term, t.posts, t.avgLikes.toLocaleString()])) +
      `\n## Top hashtags\n\n` + tbl(['Hashtag', 'Posts', 'Likes prom.'], tags.map((t) => [`#${t.term}`, t.posts, t.avgLikes.toLocaleString()])) +
      (savedMode ? `\n## Por cuenta\n\n` + tbl(['Cuenta', 'Posts', 'Likes prom.', 'Shares prom.'], byOwner.map((f) => [f.name, f.posts, f.avgLikes.toLocaleString(), f.avgShares.toLocaleString()])) : '') +
      (deep ? `\n## Análisis profundo\n\n` + tbl(['Métrica', 'Valor'], [
        ['Words/min en videos', deep.wpm ?? '—'],
        ['Posts con transcript / con OCR', `${deep.hasTranscript} / ${deep.hasOcr}`],
        ['Comentarios scrapeados', deep.commentCount],
        ['Palabras gancho (3s)', deep.hookWords.join(', ') || '—'],
      ]) : '')
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `reporte-${title.replace(/[^\w-]+/g, '_')}.md`
    a.click()
    URL.revokeObjectURL(a.href)
    setExported(true)
    setTimeout(() => setExported(false), 1500)
  }

  const Hist = ({ data, name, xName }: {
    data: ReturnType<typeof histogram>; name: string; xName: string
  }) => (
    <ResponsiveContainer width="100%" height={170}>
      <ComposedChart data={data}>
        <CartesianGrid stroke="#2a2a33" vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 9, fill: '#6b7280' }} interval="preserveStartEnd" label={xLabel(xName)} />
        <YAxis tick={{ fontSize: 9, fill: '#6b7280' }} allowDecimals={false} width={52} label={yLabel('nº de posts')} />
        <Tooltip {...chartStyle} />
        <Bar dataKey="count" name={name} fill="#fe2c55" opacity={0.75} radius={[3, 3, 0, 0]} />
        <Line dataKey="bell" name="Gauss" stroke="#25f4ee" dot={false} strokeWidth={1.5} />
      </ComposedChart>
    </ResponsiveContainer>
  )

  const TermTable = ({ rows, name }: { rows: { term: string; posts: number; avgLikes: number }[]; name: string }) => (
    <table className="w-full text-xs">
      <thead><tr className="text-left text-gray-500">
        <th className="py-1 font-normal">{name}</th><th className="font-normal">Posts</th><th className="font-normal">Likes prom.</th>
      </tr></thead>
      <tbody>
        {rows.slice(0, 10).map((t) => (
          <tr key={t.term} className="border-t border-border/50">
            <td className="py-1 text-gray-200 truncate max-w-[180px]">{t.term}</td>
            <td className="text-gray-400">{t.posts}</td>
            <td className="text-gray-200">{t.avgLikes.toLocaleString()}</td>
          </tr>
        ))}
        {rows.length === 0 && <tr><td colSpan={3} className="py-2 text-gray-500">Datos insuficientes (≥2 posts por término).</td></tr>}
      </tbody>
    </table>
  )

  return (
    <div className="space-y-4">
      {/* header */}
      <div className="flex items-center gap-3 flex-wrap">
        <button onClick={onClose} className="px-3 py-1 rounded-full text-xs border border-border text-gray-300 hover:border-accent">
          <ArrowLeft size={13} aria-hidden /> Volver al grid
        </button>
        <h2 className="inline-flex items-center gap-2 text-base font-semibold text-white">
          <BarChart3 size={16} className="text-accent" aria-hidden /> Reporte de {title}
        </h2>
        <span className="text-xs text-gray-500">{r.n} posts filtrados</span>
        <button
          onClick={exportMd}
          className="ml-auto px-3 py-1 rounded-full text-xs border border-border text-gray-300 hover:border-accent"
        >
          {exported
            ? <><Check size={13} aria-hidden /> Descargado</>
            : <><Download size={13} aria-hidden /> Exportar reporte (.md)</>}
        </button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        <Kpi label="Posts" value={`${r.n}`} />
        <Kpi label="Likes mediana" value={fmt(r.medLikes)} sub={`media ${fmt(r.meanLikes)}`} />
        <Kpi label="Comentarios mediana" value={fmt(median(r.comments))} tip="La mitad de los posts tiene más comentarios que esto y la otra mitad menos. Más robusta que la media frente a virales." />
        <Kpi label="σ likes" value={fmt(r.sdLikes)} tip="Desviación estándar de los likes: cuánto varía el rendimiento entre posts. Un post 'hit' está por encima de media + 1σ; 'viral' >2σ." />
        <Kpi label="Shares mediana" value={fmt(median(r.shares))} sub={`guardados ${fmt(median(r.saves))}`} />
        {engRateViews != null && <Kpi label="Engagement/view" value={`${engRateViews.toFixed(2)}%`} sub="likes+com+shares ÷ views" tip="Por cada 100 reproducciones, cuántas interacciones (likes + comentarios + shares) recibes de media." />}
        {engRate != null && <Kpi label="Engagement/seguidor" value={`${engRate.toFixed(2)}%`} sub={`${followers?.toLocaleString()} seguidores`} />}
        <Kpi label="Hits >1σ" value={`${r.hits.length}`} sub={`virales >2σ: ${r.viral.length}`} tip="Posts que rinden por encima de media + 1σ de likes. Son los que debes analizar para replicar." />
        <Kpi
          label="Top post"
          value={r.top ? fmt((r.top.likes_count ?? 0) + (r.top.comments_count ?? 0)) : '—'}
          sub={r.top ? `${r.top.type} · ${new Date(r.top.timestamp ?? '').toLocaleDateString()}` : ''}
        />
      </div>

      {/* distributions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title="Distribución likes + campana" tip={'Eje X (abajo): rango de likes · Eje Y (izquierda): cuántos posts caen en ese rango. La curva cyan es la distribución normal esperada según tu media y desviación.\n\nCómo leerla: si casi todas las barras están a la izquierda y unas pocas muy a la derecha, la cuenta depende de virales puntuales. Los posts fuera de la curva, a la derecha, son los que debes analizar y replicar.'}>
          <Hist data={histLikes} name="posts" xName="likes" />
        </Card>
        <Card title="Distribución comentarios + campana" tip={'Eje X (abajo): rango de comentarios · Eje Y (izquierda): cuántos posts caen en ese rango. La curva cyan es la distribución normal esperada.\n\nCómo leerla: barras a la derecha = posts que generan conversación o debate. Compara su forma con la de likes: un post con likes normales pero muchos comentarios suele ser polémico o una pregunta que funcionó.'}>
          <Hist data={histComments} name="posts" xName="comentarios" />
        </Card>
        <Card title="Distribución views + campana" tip={'Eje X (abajo): rango de reproducciones · Eje Y (izquierda): cuántos videos caen en ese rango. Solo cuenta posts con views.\n\nCómo leerla: campana ancha y plana = alcance impredecible; estrecha = alcance consistente. Crúzala con likes: muchas views y pocos likes = el contenido entretiene pero no conecta.'}>
          <Hist data={histViews} name="posts" xName="reproducciones" />
        </Card>
      </div>

      {/* temporal */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Engagement en el tiempo" tip={'Eje X (abajo): fecha de publicación · Eje Y (izquierda): engagement del post = likes + comentarios + compartidos. Cada punto es un post.\n\nCómo leerla: fíjate en la tendencia general, no en picos aislados. Si la línea baja, el formato se está agotando; si sube, vas mejorando. Picos repetidos tras cierto tipo de post = eso funciona.'}>
          <ResponsiveContainer width="100%" height={170}>
            <LineChart data={timeline}>
              <CartesianGrid stroke="#2a2a33" vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 9, fill: '#6b7280' }} label={xLabel('fecha de publicación')} />
              <YAxis tick={{ fontSize: 9, fill: '#6b7280' }} width={52} label={yLabel('engagement')} />
              <Tooltip {...chartStyle} />
              <Line dataKey="eng" name="engagement (L+C+S)" stroke="#fe2c55" dot={false} strokeWidth={1.5} />
            </LineChart>
          </ResponsiveContainer>
        </Card>
        <Card title="Cuándo funciona — día × hora (engagement prom.)" tip={'Filas: día de la semana · Columnas: franja horaria (0-4h … 20-24h). Cada celda = engagement promedio de los posts publicados ahí; cuanto más roja, mejor rindieron. Pasa el mouse sobre una celda para ver el número exacto.\n\nCómo leerla: publica en las celdas más rojas. Ojo: si una celda tiene un solo post, el promedio puede engañar — prioriza franjas donde ya tienes varios posts.'}>
          <div className="grid gap-1" style={{ gridTemplateColumns: `2rem repeat(${HOUR_B.length},1fr)` }}>
            <span />
            {HOUR_B.map((h) => <span key={h} className="text-[9px] text-gray-500 text-center">{h}h</span>)}
            {DOW.map((d, dow) => (
              <Fragment key={dow}>
                <span className="text-[9px] text-gray-500 leading-6">{d}</span>
                {HOUR_B.map((_, hb) => {
                  const v = cell(dow, hb)
                  return (
                    <div
                      key={`${dow}-${hb}`}
                      title={v == null ? 'sin posts' : `eng prom. ${Math.round(v).toLocaleString()}`}
                      className="h-6 rounded-sm border border-border/40"
                      style={{ background: v == null ? 'transparent' : `rgba(254,44,85,${0.15 + 0.85 * (v / maxHeat)})` }}
                    />
                  )
                })}
              </Fragment>
            ))}
          </div>
        </Card>
      </div>

      {/* format */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title="Por tipo / producto" tip={'Eje Y (izquierda): formato del post (Video, Slideshow/photo…) · Eje X (abajo): promedio por post de likes (rosa), comentarios (cyan) y compartidos (gris).\n\nCómo leerla: el formato con las barras más largas es tu caballo ganador — dedícale más volumen. Un formato con pocos posts pero buen promedio = oportunidad sin explotar.'}>
          <ResponsiveContainer width="100%" height={160}>
            <ComposedChart data={byType} layout="vertical">
              <XAxis type="number" tick={{ fontSize: 9, fill: '#6b7280' }} label={xLabel('promedio por post')} />
              <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 9, fill: '#9ca3af' }} />
              <Tooltip {...chartStyle} />
              <Bar dataKey="avgLikes" name="likes prom." fill="#fe2c55" radius={[0, 3, 3, 0]} />
              <Bar dataKey="avgComments" name="comments prom." fill="#25f4ee" radius={[0, 3, 3, 0]} />
              <Bar dataKey="avgShares" name="shares prom." fill="#9ca3af" radius={[0, 3, 3, 0]} />
            </ComposedChart>
          </ResponsiveContainer>
        </Card>
        <Card title="Duración de video (likes prom.)" tip={'Eje X (abajo): duración del video agrupada · Eje Y (izquierda): likes promedio de los videos de esa duración.\n\nCómo leerla: si gana ≤15s, tu audiencia prefiere contenido rápido; si gana >60s, premia la profundidad. Ajusta la duración de tus próximos videos al grupo ganador.'}>
          <ResponsiveContainer width="100%" height={160}>
            <ComposedChart data={byDur}>
              <XAxis dataKey="name" tick={{ fontSize: 9, fill: '#9ca3af' }} label={xLabel('duración del video')} />
              <YAxis tick={{ fontSize: 9, fill: '#6b7280' }} width={52} label={yLabel('likes prom.')} />
              <Tooltip {...chartStyle} />
              <Bar dataKey="avgLikes" name="likes prom." fill="#fe2c55" radius={[3, 3, 0, 0]} />
            </ComposedChart>
          </ResponsiveContainer>
        </Card>
        <Card title="Slideshows — nº de slides (likes prom.)" tip={'Eje X (abajo): cuántas imágenes tiene el slideshow · Eje Y (izquierda): likes promedio de los slideshows de ese tamaño.\n\nCómo leerla: el grupo ganador te dice cuántas slides crear. Regla práctica: 4-6 funciona para tutoriales, 10+ para storytelling detallado. Evita el grupo con peor promedio.'}>
          {slideshowSlides.length ? (
            <ResponsiveContainer width="100%" height={160}>
              <ComposedChart data={slideshowSlides}>
                <XAxis dataKey="name" tick={{ fontSize: 9, fill: '#9ca3af' }} label={xLabel('nº de slides')} />
                <YAxis tick={{ fontSize: 9, fill: '#6b7280' }} width={52} label={yLabel('likes prom.')} />
                <Tooltip {...chartStyle} />
                <Bar dataKey="avgLikes" name="likes prom." fill="#25f4ee" radius={[3, 3, 0, 0]} />
              </ComposedChart>
            </ResponsiveContainer>
          ) : <p className="text-xs text-gray-500">Sin slideshows en el filtro.</p>}
        </Card>
      </div>

      {/* categories — cross-analysis */}
      {catReport.rows.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card title="Likes prom. por categoría" tip={'Eje Y (izquierda): categoría · Eje X (abajo): likes promedio de sus posts. La línea cyan punteada = media global de todos los posts filtrados (un post con varias categorías cuenta en cada una).\n\nCómo leerla: barras que pasan la línea = temas ganadores; las que se quedan cortas arrastran el promedio. Ojo: no es causalidad — puede ganar porque le echas más ganas a esos posts.'}>
            <ResponsiveContainer width="100%" height={Math.max(120, catReport.rows.length * 36)}>
              <ComposedChart data={catReport.rows} layout="vertical">
                <XAxis type="number" tick={{ fontSize: 9, fill: '#6b7280' }} label={xLabel('likes promedio')} />
                <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 9, fill: '#9ca3af' }} />
                <Tooltip {...chartStyle} />
                <ReferenceLine x={catReport.globalAvgLikes} stroke="#25f4ee" strokeDasharray="4 4" />
                <Bar dataKey="avgLikes" name="likes prom." radius={[0, 3, 3, 0]}>
                  {catReport.rows.map((c) => (
                    <Cell key={c.name} fill={c.color ?? '#fe2c55'} />
                  ))}
                </Bar>
              </ComposedChart>
            </ResponsiveContainer>
            <p className="text-[10px] text-gray-500 mt-1">
              Línea cyan = media global ({catReport.globalAvgLikes.toLocaleString()} likes).
            </p>
          </Card>
          <Card title="Categorías — lift · hit-rate · formato ganador" tip={'Lift = % que el promedio de likes de la categoría supera (o no) la media global. Hit-rate = % de sus posts que son hits estadísticos (>1σ). Formato ganador = el formato con más likes prom. dentro de la categoría.\n\nCómo usarla: lift alto + hit-rate alto = categoría consistentemente buena. Lift alto + hit-rate bajo = promedio inflado por pocos virales. Si el formato ganador difiere del que más usas, ahí hay una oportunidad.'}>
            <table className="w-full text-xs">
              <thead><tr className="text-left text-gray-500">
                <th className="py-1 font-normal">Categoría</th>
                <th className="font-normal">Posts</th>
                <th className="font-normal">Likes prom.</th>
                <th className="font-normal">Lift</th>
                <th className="font-normal">Hit-rate</th>
                <th className="font-normal">Formato ganador</th>
              </tr></thead>
              <tbody>
                {catReport.rows.map((c) => (
                  <tr key={c.name} className="border-t border-border/50">
                    <td className="py-1.5 text-gray-200">
                      <span className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle" style={{ background: c.color ?? '#6e768a' }} aria-hidden />
                      {c.name}
                    </td>
                    <td className="text-gray-400">{c.posts}</td>
                    <td className="text-gray-200">{c.avgLikes.toLocaleString()}</td>
                    <td className={c.lift > 10 ? 'text-emerald-400' : c.lift < -10 ? 'text-red-400' : 'text-gray-400'}>
                      {c.lift > 0 ? '+' : ''}{c.lift.toFixed(0)}%
                    </td>
                    <td className="text-gray-300">{c.hitRate.toFixed(0)}%</td>
                    <td className="text-gray-400">{c.bestFormat ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {catReport.uncategorized > 0 && (
              <p className="text-[10px] text-gray-500 mt-2">
                {catReport.uncategorized} posts sin categoría en este filtro.
              </p>
            )}
          </Card>
        </div>
      )}

      {/* matrix + correlations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Matriz likes × comments (cuadrantes)" tip={'Eje X (abajo): likes · Eje Y (izquierda): comentarios. Cada punto es un post; las líneas cyan punteadas son los promedios y dividen el mapa en 4 cuadrantes.\n\nArriba-derecha: viral (mucho de ambos) → replica su formato/tema.\nArriba-izquierda: controversial (muchos comentarios, pocos likes) → debate, revisa si te conviene.\nAbajo-derecha: sleeper (muchos likes, pocos comentarios) → contenido aspiracional, agrega un CTA de comentario.\nAbajo-izquierda: bajo rendimiento → evita repetir.'}>
          <ResponsiveContainer width="100%" height={220}>
            <ScatterChart>
              <CartesianGrid stroke="#2a2a33" />
              <XAxis type="number" dataKey="x" name="likes" tick={{ fontSize: 9, fill: '#6b7280' }} label={xLabel('likes')} />
              <YAxis type="number" dataKey="y" name="comments" tick={{ fontSize: 9, fill: '#6b7280' }} width={52} label={yLabel('comentarios')} />
              <Tooltip {...chartStyle} cursor={{ strokeDasharray: '3 3' }} />
              <ReferenceLine x={r.meanLikes} stroke="#25f4ee" strokeDasharray="4 4" />
              <ReferenceLine y={meanComments} stroke="#25f4ee" strokeDasharray="4 4" />
              <Scatter data={scatter} fill="#fe2c55" />
            </ScatterChart>
          </ResponsiveContainer>
          <p className="text-[11px] text-gray-500 mt-1">
            Líneas cyan = promedios. Cuadrantes: ↗↗ viral · ↖ controversial · ↘ sleeper · ↙ bajo rendimiento
          </p>
        </Card>
        <Card title="Correlaciones vs likes (Pearson r)" tip={'Cada fila mide cuánto se relaciona ese feature con los likes, de -1 a +1: positivo = más de eso suele traer más likes; negativo = menos; cerca de 0 = no influye.\n\nCómo usarla: r > 0.3 → potencia ese feature (si “preguntas” sale positivo, cierra captions con pregunta). r < -0.3 → redúcelo. Verde = te favorece, rojo = te perjudica. Ojo: correlación no es causalidad — úsalo como pista, no como ley.'}>
          <table className="w-full text-xs">
            <tbody>
              {corrs.map((c) => (
                <tr key={c.feature} className="border-t border-border/50 first:border-0">
                  <td className="py-1.5 text-gray-300">{c.feature}</td>
                  <td className={`text-right font-mono ${c.r > 0.3 ? 'text-emerald-400' : c.r < -0.3 ? 'text-red-400' : 'text-gray-400'}`}>
                    {c.r.toFixed(2)}
                  </td>
                  <td className="w-24 text-right text-[11px] text-gray-500">
                    {Math.abs(c.r) < 0.1 ? 'nula' : Math.abs(c.r) < 0.3 ? 'débil' : Math.abs(c.r) < 0.6 ? 'moderada' : 'fuerte'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3">
            <p className="text-[11px] font-medium text-gray-500 mb-1">CTA en caption</p>
            <table className="w-full text-xs">
              <tbody>
                {ctaSplit.map((c) => (
                  <tr key={c.name} className="border-t border-border/50">
                    <td className="py-1 text-gray-300">{c.name}</td>
                    <td className="text-gray-400">{c.posts} posts</td>
                    <td className="text-right text-gray-200">{c.avgLikes.toLocaleString()} likes prom.</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      {/* linguistic */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Términos del caption (≥2 posts)" tip={'Tabla con las palabras más usadas en tus captions (sin conectores), ordenadas por likes promedio de los posts que las usan. Columnas: término · nº de posts que lo usan · likes promedio.\n\nCómo leerla: los términos de arriba son tus temas ganadores — úsalos más. Si un tema recurrente está abajo, cambia el enfoque o déjalo.'}>
          <TermTable rows={terms} name="término" />
        </Card>
        <Card title="Hashtags (≥2 posts)" tip={'Tabla de hashtags ordenados por likes promedio de los posts donde aparecen (mínimo 2 posts para evitar falsos positivos). Columnas: hashtag · nº de posts · likes promedio.\n\nCómo leerla: prioriza los del top en nuevos posts; descarta los que arrastran el promedio hacia abajo.'}>
          <TermTable rows={tags.map((t) => ({ ...t, term: `#${t.term}` }))} name="hashtag" />
        </Card>
      </div>

      {/* deep analysis */}
      <Card title="Análisis profundo — transcript · OCR slides · comentarios" tip={'Carga datos pesados (transcripción, OCR de slides, comentarios) post por post — solo se calcula al pulsar el botón.\n\nQué aporta: “palabras/min” mide el ritmo de habla de los videos; “palabras gancho” muestra cómo abren tus videos los primeros 3 segundos; “términos OCR” revela qué texto ponen en las imágenes los mejores slideshows.'}>
        {!deep && (
          <div className="flex items-center gap-3">
            <button
              onClick={loadDeep}
              disabled={deepLoading || posts.length === 0}
              className="px-3 py-1.5 rounded-md bg-accent text-white text-xs hover:bg-[#e0264a] disabled:opacity-50"
            >
              {deepLoading ? `Cargando… ${deepProg}` : `Cargar análisis profundo (${posts.length} posts)`}
            </button>
            {deepLoading && (
              <Progress value={deepPct} label={`Descargando detalles ${deepProg}`} className="w-56" />
            )}
            {!deepLoading && deepProg && (
              <span className={`text-xs ${deepProg.startsWith('Error') ? 'text-red-400' : 'text-gray-500'}`}>{deepProg}</span>
            )}
            {!deepLoading && !deepProg && (
              <span className="text-[11px] text-gray-500">Lee transcript, OCR de slides y comentarios guardados.</span>
            )}
          </div>
        )}
        {deep && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <p className="text-[11px] font-medium text-gray-500">Videos</p>
              <p className="text-sm text-gray-200 mt-1">{deep.wpm != null ? `${deep.wpm} palabras/min` : '—'}</p>
              <p className="text-[11px] text-gray-500">{deep.hasTranscript} con transcript</p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-gray-500">Palabras gancho (primeros 3s)</p>
              <p className="text-sm text-gray-200 mt-1">{deep.hookWords.join(' · ') || '—'}</p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-gray-500">Slides con OCR</p>
              <p className="text-sm text-gray-200 mt-1">{deep.hasOcr} posts</p>
              <p className="text-[11px] text-gray-500">{deep.commentCount} comentarios scrapeados</p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-gray-500 mb-1">Términos OCR top</p>
              {deep.ocrTerms.slice(0, 6).map((t) => (
                <p key={t.term} className="text-xs text-gray-300">{t.term} — {t.avgLikes.toLocaleString()} likes prom.</p>
              ))}
              {deep.ocrTerms.length === 0 && <p className="text-xs text-gray-500">Sin OCR.</p>}
            </div>
          </div>
        )}
      </Card>

      {/* saved-mode leaderboard */}
      {savedMode && (
        <Card title="Leaderboard por cuenta (biblioteca)" tip={'Tabla de promedios por cada cuenta dueña de los posts que guardaste (incluye cuentas que nunca analizaste como perfil). Columnas: cuenta · nº de posts guardados · likes, comentarios y shares promedio.\n\nCómo leerla: las cuentas del top son tu referencia — estudia qué hacen sus posts. Si guardaste mucho de una cuenta con promedio bajo, quizá guardas por gusto y no por estrategia.'}>
          <table className="w-full text-xs">
            <thead><tr className="text-left text-gray-500">
              <th className="py-1 font-normal">Cuenta</th><th className="font-normal">Posts</th>
              <th className="font-normal">Likes prom.</th><th className="font-normal">Comments prom.</th><th className="font-normal">Shares prom.</th>
            </tr></thead>
            <tbody>
              {byOwner.map((o) => (
                <tr key={o.name} className="border-t border-border/50">
                  <td className="py-1 text-gray-200">{o.name}</td>
                  <td className="text-gray-400">{o.posts}</td>
                  <td className="text-gray-200">{o.avgLikes.toLocaleString()}</td>
                  <td className="text-gray-200">{o.avgComments.toLocaleString()}</td>
                  <td className="text-gray-200">{o.avgShares.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {/* hits list */}
      <Card title="Posts que replicar — hits >1σ" tip={'Lista de posts por encima de 1 desviación estándar (σ) sobre la media de likes; en verde los >2σ (virales). “z” = cuántas σ está cada post sobre el promedio.\n\nCómo leerla: es tu lista de oro. Abre cada post, mira su formato/caption/slides y extrae el patrón para replicarlo. Lista vacía = ningún post destaca: sube el volumen o varía el formato.'}>
        <div className="space-y-1">
          {r.viral.map((p) => (
            <a key={p.id} href={p.url ?? '#'} target="_blank" rel="noreferrer"
              className="flex justify-between text-xs py-1 border-b border-border/40 hover:text-accent">
              <span className="text-gray-200 truncate max-w-[60%]">{(p.caption ?? '').slice(0, 80) || p.short_code}</span>
              <span className="text-emerald-400 font-mono shrink-0">
                z={(z => z.toFixed(1))(((p.likes_count ?? 0) - r.meanLikes) / (r.sdLikes || 1))} · {(p.likes_count ?? 0).toLocaleString()} <Heart size={11} className="inline -mt-0.5" aria-label="likes" />
              </span>
            </a>
          ))}
          {r.hits.filter((p) => !r.viral.includes(p)).map((p) => (
            <a key={p.id} href={p.url ?? '#'} target="_blank" rel="noreferrer"
              className="flex justify-between text-xs py-1 border-b border-border/40 hover:text-accent">
              <span className="text-gray-400 truncate max-w-[60%]">{(p.caption ?? '').slice(0, 80) || p.short_code}</span>
              <span className="text-gray-400 font-mono shrink-0">
                z={(((p.likes_count ?? 0) - r.meanLikes) / (r.sdLikes || 1)).toFixed(1)} · {(p.likes_count ?? 0).toLocaleString()} <Heart size={11} className="inline -mt-0.5" aria-label="likes" />
              </span>
            </a>
          ))}
          {r.hits.length === 0 && <p className="text-xs text-gray-500">Ningún post supera +1σ en el filtro.</p>}
        </div>
      </Card>
    </div>
  )
}
