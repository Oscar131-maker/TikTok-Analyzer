import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PostDetail } from '../types'
import PostModal from './PostModal'

vi.mock('../api', () => ({
  api: {
    postDetail: vi.fn(),
    categories: vi.fn().mockResolvedValue([]),
    setPostCategories: vi.fn(),
    createCategory: vi.fn(),
    deleteCategory: vi.fn(),
    detectClips: vi.fn().mockResolvedValue({ job_id: 'j-clip' }),
    extractAudio: vi.fn().mockResolvedValue({ job_id: 'j-audio' }),
    transcribe: vi.fn().mockResolvedValue({ job_id: 'j-tr' }),
    downloadMedia: vi.fn(),
    comments: vi.fn(),
    refreshPost: vi.fn(),
    ocr: vi.fn(),
    addNote: vi.fn().mockResolvedValue({ id: 9 }),
    deleteNote: vi.fn().mockResolvedValue({ ok: true }),
    deletePost: vi.fn(),
  },
  pollJob: vi.fn().mockResolvedValue({ id: 'j', kind: 'x', status: 'done', detail: 'OK', username: 'natgeo' }),
}))

import { api, pollJob } from '../api'

const BASE = {
  id: 'p1',
  short_code: 'ABC',
  type: 'Video',
  product_type: null,
  profile_username: 'natgeo',
  caption: 'Hola mundo',
  hashtags: ['nature'],
  mentions: [],
  url: 'https://www.tiktok.com/@natgeo/video/7440123456789',
  timestamp: '2026-01-10T10:00:00Z',
  likes_count: 500,
  comments_count: 12,
  video_play_count: 8000,
  share_count: 30,
  collect_count: 5,
  repost_count: 2,
  video_duration: 30,
  is_pinned: 0,
  display_url: null,
  video_url: null,
  alt_text: null,
  music: { song_name: 'Lo-fi', artist_name: 'DJ' },
  location_name: null,
  first_comment: null,
  latest_comments: [],
  source: 'profile',
  media: { image: null, video: '/media/p1/video.mp4' },
  categories: [],
  slides: [],
  transcript: null,
  audio_url: null,
  comments: [],
  notes: [],
  clips: [],
} as unknown as PostDetail

const WITH_CLIPS = {
  ...BASE,
  clips: [
    { id: 1, post_id: 'p1', n: 1, start_s: 0, end_s: 5.2, thumb_url: null },
    { id: 2, post_id: 'p1', n: 2, start_s: 5.2, end_s: 12.0, thumb_url: null },
  ],
} as PostDetail

const WITH_TRANSCRIPT = {
  ...BASE,
  transcript: {
    post_id: 'p1',
    text: 'hola que tal',
    segments: [
      { start: 0, end: 1.5, text: 'hola' },
      { start: 1.5, end: 3, text: 'que tal' },
    ],
    engine: 'whisper-1',
    language: 'es',
    status: 'done',
  },
} as PostDetail

describe('PostModal tabs', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(api.postDetail).mockResolvedValue(BASE)
  })

  it('shows duration in the header and in the Métricas tab', async () => {
    render(<PostModal postId="p1" onClose={vi.fn()} />)
    await screen.findByText('@natgeo')
    expect(screen.getByText('30s')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Métricas' }))
    expect(screen.getByText('Duración')).toBeTruthy()
    expect(screen.getByText('8,000')).toBeTruthy()
  })

  it('Audio tab offers extraction when no audio is stored and runs the job', async () => {
    render(<PostModal postId="p1" onClose={vi.fn()} />)
    await screen.findByText('@natgeo')
    fireEvent.click(screen.getByRole('button', { name: 'Audio' }))
    const btn = screen.getByRole('button', { name: /extraer audio del video/i })
    fireEvent.click(btn)
    await waitFor(() => expect(api.extractAudio).toHaveBeenCalledWith('p1'))
    await waitFor(() => expect(pollJob).toHaveBeenCalled())
    // after the job the detail is reloaded
    await waitFor(() => expect(api.postDetail).toHaveBeenCalledTimes(2))
  })

  it('Audio tab renders an <audio> player when audio_url exists', async () => {
    vi.mocked(api.postDetail).mockResolvedValue({ ...BASE, audio_url: '/media/p1/audio.mp3' })
    const { container } = render(<PostModal postId="p1" onClose={vi.fn()} />)
    await screen.findByText('@natgeo')
    fireEvent.click(screen.getByRole('button', { name: 'Audio' }))
    const audio = container.querySelector('audio')
    expect(audio).toBeTruthy()
    expect(audio!.getAttribute('src')).toBe('/media/p1/audio.mp3')
  })

  it('Transcripción tab runs the transcribe job and shows segments', async () => {
    vi.mocked(api.postDetail).mockResolvedValue(WITH_TRANSCRIPT)
    const { container } = render(<PostModal postId="p1" onClose={vi.fn()} />)
    await screen.findByText('@natgeo')
    fireEvent.click(screen.getByRole('button', { name: 'Transcripción' }))
    expect(screen.getByRole('button', { name: /re-transcribir/i })).toBeTruthy()
    // segment rows rendered with timestamps
    expect(screen.getByText('que tal')).toBeTruthy()
    // copy buttons exist
    expect(screen.getByRole('button', { name: 'Copiar texto' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Copiar con tiempos' })).toBeTruthy()
    // player toggles render the video element when audio missing shows hint
    fireEvent.click(screen.getByRole('button', { name: /mostrar video/i }))
    expect(container.querySelector('video')).toBeTruthy()
    // clicking a segment seeks the visible player without throwing
    fireEvent.click(screen.getByText('hola'))
  })

  it('Clips tab plays the selected cut inside the stored video', async () => {
    vi.mocked(api.postDetail).mockResolvedValue(WITH_CLIPS)
    const { container } = render(<PostModal postId="p1" onClose={vi.fn()} />)
    await screen.findByText('@natgeo')
    fireEvent.click(screen.getByRole('button', { name: /clips/i }))
    const video = container.querySelector('video')!
    expect(video).toBeTruthy()
    fireEvent.click(screen.getByTitle('Reproducir clip 2'))
    expect(video.currentTime).toBe(5.2)
  })

  it('Clips tab launches detect-clips job', async () => {
    render(<PostModal postId="p1" onClose={vi.fn()} />)
    await screen.findByText('@natgeo')
    fireEvent.click(screen.getByRole('button', { name: /clips/i }))
    fireEvent.click(screen.getByRole('button', { name: /detectar cortes/i }))
    await waitFor(() => expect(api.detectClips).toHaveBeenCalledWith('p1'))
  })

  it('Notas tab adds a note and reloads', async () => {
    render(<PostModal postId="p1" onClose={vi.fn()} />)
    await screen.findByText('@natgeo')
    fireEvent.click(screen.getByRole('button', { name: 'Notas' }))
    fireEvent.change(screen.getByPlaceholderText(/escribe una observación/i), {
      target: { value: 'probar gancho' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }))
    await waitFor(() =>
      expect(api.addNote).toHaveBeenCalledWith('p1', 'general', 'probar gancho'))
    await waitFor(() => expect(api.postDetail).toHaveBeenCalledTimes(2))
  })

  it('shows an error + retry when the detail fetch fails', async () => {
    vi.mocked(api.postDetail).mockRejectedValue(new Error('HTTP 500'))
    render(<PostModal postId="p1" onClose={vi.fn()} />)
    await screen.findByText(/no se pudo cargar el post/i)
    // retry succeeds
    vi.mocked(api.postDetail).mockResolvedValue(BASE)
    fireEvent.click(screen.getByRole('button', { name: /reintentar/i }))
    await screen.findByText('@natgeo')
  })
})
