import { useCallback, useEffect, useState } from 'react'
import { BarChart3, Bookmark, RefreshCw, StickyNote, Telescope } from 'lucide-react'
import { api, pollJob } from './api'
import ProfileSidebar from './components/ProfileSidebar'
import ScrapeForm from './components/ScrapeForm'
import PostCard from './components/PostCard'
import PostModal from './components/PostModal'
import LogPanel from './components/LogPanel'
import NotesModal from './components/NotesModal'
import RefreshMenu from './components/RefreshMenu'
import SavePostsForm from './components/SavePostsForm'
import ReportView from './components/ReportView'
import LogsView from './components/LogsView'
import Progress from './components/Progress'
import FilterBar, { EMPTY_FILTERS, applyFilters, sortPosts } from './components/FilterBar'
import { Toasts, confirmDialog, toast } from './components/Toast'
import type { Post, Profile } from './types'

const SAVED = '__saved__'

export default function App() {
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [active, setActive] = useState<string | null>(null)
  const [posts, setPosts] = useState<Post[]>([])
  const [openPost, setOpenPost] = useState<string | null>(null)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [showNotes, setShowNotes] = useState(false)
  const [compare, setCompare] = useState(false)
  const [savedCount, setSavedCount] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshProg, setRefreshProg] = useState<number | null>(null)
  const [loadingPosts, setLoadingPosts] = useState(false)
  const [reportMode, setReportMode] = useState(false)
  const [logsMode, setLogsMode] = useState(false)

  const refreshProfiles = useCallback(async () => {
    try {
      setProfiles(await api.profiles())
    } catch (e) {
      console.warn('No se pudo cargar /api/profiles (¿backend abajo?):', e)
    }
  }, [])

  const selectProfile = useCallback(async (username: string) => {
    setActive(username)
    setReportMode(false)
    setLogsMode(false)
    setLoadingPosts(true)
    try {
      setPosts(await api.posts(username))
    } catch (e) {
      setPosts([])
      toast(`No se pudieron cargar los posts de @${username}: ${(e as Error).message}`, 'error')
    } finally {
      setLoadingPosts(false)
    }
  }, [])

  const selectSaved = useCallback(async () => {
    setActive(SAVED)
    setReportMode(false)
    setLogsMode(false)
    setLoadingPosts(true)
    try {
      const list = await api.savedPosts()
      setPosts(list)
      setSavedCount(list.length)
    } catch (e) {
      setPosts([])
      toast(`No se pudieron cargar los posts guardados: ${(e as Error).message}`, 'error')
    } finally {
      setLoadingPosts(false)
    }
  }, [])

  /** Back to the initial view: the scrape form (new account) + empty state. */
  const goHome = useCallback(() => {
    setActive(null)
    setPosts([])
    setOpenPost(null)
    setReportMode(false)
    setLogsMode(false)
  }, [])

  useEffect(() => {
    refreshProfiles()
    api.savedPosts().then((l) => setSavedCount(l.length)).catch(() => {})
  }, [refreshProfiles])

  const refreshAllSaved = async () => {
    if (refreshing) return
    setRefreshing(true)
    setRefreshProg(null)
    try {
      const { job_id } = await api.refreshSavedPosts()
      await pollJob(job_id, (j) =>
        setRefreshProg(j.progress && j.progress > 0 ? j.progress : null))
      await selectSaved()
    } catch {
      /* logged in LogPanel */    } finally {
      setRefreshing(false)
      setRefreshProg(null)
    }
  }

  const onScrapeDone = async (username: string) => {
    await refreshProfiles()
    await selectProfile(username)
  }

  const deleteProfile = useCallback(async (username: string) => {
    const prof = profiles.find((p) => p.username === username)
    const n = prof?.stored_posts ?? 0
    const ok = await confirmDialog({
      title: `Eliminar @${username}`,
      body: `Se eliminarán sus ${n} posts de la base de datos.\nEsta acción no se puede deshacer.`,
      confirmLabel: 'Eliminar',
      danger: true,
    })
    if (!ok) return
    try {
      await api.deleteProfile(username)
      await refreshProfiles()
      if (active === username) {
        setActive(null)
        setPosts([])
        setOpenPost(null)
      }
    } catch (e) {
      toast(`No se pudo eliminar @${username}: ${(e as Error).message}`, 'error')
    }
  }, [profiles, active, refreshProfiles])

  const filtered = sortPosts(applyFilters(posts, filters), filters.sort)
  const activeProfile = profiles.find((p) => p.username === active) ?? null

  // Engagement sorting hint: show avg for quick "what works" scan
  const avgLikes =
    posts.length > 0
      ? Math.round(posts.reduce((s, p) => s + (p.likes_count ?? 0), 0) / posts.length)
      : 0

  return (
    <div className="flex h-full">
      <ProfileSidebar
        profiles={profiles}
        active={active}
        onSelect={selectProfile}
        savedCount={savedCount}
        onSelectSaved={selectSaved}
        onAddAccount={goHome}
        onDeleteProfile={deleteProfile}
        logsActive={logsMode}
        onSelectLogs={() => {
          setLogsMode(true)
          setOpenPost(null)
        }}
      />

      <main className="flex-1 flex flex-col overflow-hidden">
        {logsMode ? (
          <LogsView
            onOpenPost={(id) => setOpenPost(id)}
            onClose={() => setLogsMode(false)}
          />
        ) : (
        <>
        {active !== SAVED && (
          <div className="p-4 border-b border-border bg-panel/50">
            <ScrapeForm onDone={onScrapeDone} />
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4">
          {!active ? (
            <div className="h-full flex flex-col items-center justify-center gap-3 text-center text-gray-500 text-sm">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-raised text-gray-400 ring-1 ring-border">
                <Telescope size={22} aria-hidden />
              </span>
              <p className="max-w-xs">Analiza una cuenta con la URL de arriba o elige una del historial.</p>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 mb-3 flex-wrap">
                <h2 className="inline-flex items-center gap-2 text-lg font-semibold text-white mr-2">
                  {active === SAVED && <Bookmark size={17} className="text-accent" aria-hidden />}
                  {active === SAVED ? 'Posts guardados' : `@${active}`}
                </h2>
                <span className="text-xs text-gray-500">{posts.length} posts · likes prom. {avgLikes.toLocaleString()}</span>
                {activeProfile?.newest_post_ts && (
                  <span className="text-[11px] text-gray-500">
                    · último post {new Date(activeProfile.newest_post_ts).toLocaleDateString()}
                    · scrape {activeProfile.scraped_at ? new Date(activeProfile.scraped_at).toLocaleDateString() : '—'}
                  </span>
                )}
                {activeProfile && (
                  <RefreshMenu
                    profile={activeProfile}
                    onDone={() => selectProfile(active)}
                  />
                )}
                <button
                  onClick={() => setReportMode((v) => !v)}
                  disabled={posts.length === 0 && !reportMode}
                  className={`px-3 py-1 rounded-full text-xs border ${
                    reportMode
                      ? 'border-accent text-white bg-accent/20'
                      : 'border-border text-gray-300 hover:border-accent'
                  } disabled:opacity-50`}
                >
                  <BarChart3 size={13} aria-hidden /> Reporte
                </button>
                {active === SAVED ? (
                  <>
                    <button
                      onClick={refreshAllSaved}
                      disabled={refreshing || posts.length === 0}
                      className="ml-auto px-3 py-1 rounded-full text-xs border border-border text-gray-300 hover:border-accent disabled:opacity-50"
                    >
                      <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} aria-hidden />
                      {refreshing ? 'Actualizando…' : `Actualizar todo (${posts.length})`}
                    </button>
                    {refreshing && <Progress value={refreshProg} className="w-28" />}
                  </>
                ) : (
                  <button
                    onClick={() => setShowNotes(true)}
                    className="ml-auto px-3 py-1 rounded-full text-xs border border-border text-gray-300 hover:border-accent"
                  >
                    <StickyNote size={13} aria-hidden /> Ver notas
                  </button>
                )}
              </div>
              {active === SAVED && (
                <div className="mb-4">
                  <SavePostsForm onDone={selectSaved} />
                </div>
              )}
              <div className="mb-4">
                <FilterBar
                  filters={filters}
                  onChange={setFilters}
                  matchCount={filtered.length}
                  posts={posts}
                  compare={compare}
                  onCompare={setCompare}
                />
              </div>
              {reportMode ? (
                <ReportView
                  posts={filtered}
                  title={active === SAVED ? 'Posts guardados' : `@${active}`}
                  followers={activeProfile?.followers_count ?? null}
                  savedMode={active === SAVED}
                  onClose={() => setReportMode(false)}
                />
              ) : loadingPosts ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                {Array.from({ length: 10 }).map((_, i) => (
                  <div key={i} className="aspect-square animate-pulse rounded-xl border border-border bg-panel" />
                ))}
              </div>
              ) : (
              <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                {filtered.map((p) => (
                  <PostCard
                    key={p.id}
                    post={p}
                    onOpen={() => setOpenPost(p.id)}
                    delta={
                      compare && avgLikes > 0
                        ? (((p.likes_count ?? 0) - avgLikes) / avgLikes) * 100
                        : null
                    }
                  />
                ))}
              </div>
              {filtered.length === 0 && (
                <p className="text-sm text-gray-500">Ningún post coincide con los filtros.</p>
              )}
              </>
              )}
            </>
          )}
        </div>
        </>
        )}
      </main>

      {openPost && (
        <PostModal
          postId={openPost}
          onClose={() => setOpenPost(null)}
          onDeleted={active === SAVED ? selectSaved : undefined}
        />
      )}
      {showNotes && active && (
        <NotesModal
          username={active}
          onOpenPost={(id) => { setOpenPost(id); setShowNotes(false) }}
          onClose={() => setShowNotes(false)}
        />
      )}
      <LogPanel />
      <Toasts />
    </div>
  )
}
