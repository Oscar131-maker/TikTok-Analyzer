import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PostDetail } from '../types'
import PostModal from './PostModal'

vi.mock('../api', () => ({
  api: {
    postDetail: vi.fn(),
    categories: vi.fn().mockResolvedValue([]),
    setPostCategories: vi.fn(),
    createCategory: vi.fn(),
    detectClips: vi.fn(),
  },
  pollJob: vi.fn(),
}))

import { api } from '../api'

const DETAIL = {
  id: 'p1',
  short_code: 'ABC',
  type: 'Video',
  product_type: 'clips',
  profile_username: 'natgeo',
  caption: 'Hola mundo',
  hashtags: ['nature'],
  mentions: [],
  url: 'https://www.tiktok.com/@natgeo/video/7440123456789',
  timestamp: '2026-01-10T10:00:00Z',
  likes_count: 500,
  comments_count: 12,
  video_play_count: 8000,
  video_duration: 30,
  is_pinned: 0,
  display_url: null,
  video_url: null,
  alt_text: null,
  music: null,
  location_name: null,
  first_comment: null,
  latest_comments: [],
  source: 'profile',
  media: { image: null, video: '/media/p1/video.mp4' },
  categories: [],
  slides: [],
  transcript: null,
  comments: [],
  notes: [],
  clips: [
    { id: 1, post_id: 'p1', n: 1, start_s: 0, end_s: 5.2, thumb_url: null },
    { id: 2, post_id: 'p1', n: 2, start_s: 5.2, end_s: 12.0, thumb_url: null },
  ],
} as unknown as PostDetail

describe('PostModal', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows a loading state before the post resolves', () => {
    vi.mocked(api.postDetail).mockReturnValue(new Promise(() => {}))
    render(<PostModal postId="p1" onClose={vi.fn()} />)
    expect(screen.getByText(/cargando post/i)).toBeTruthy()
  })

  it('renders the Clips tab with detected clips for video posts', async () => {
    vi.mocked(api.postDetail).mockResolvedValue(DETAIL)
    render(<PostModal postId="p1" onClose={vi.fn()} />)
    await screen.findByText('@natgeo')
    const clipsTab = screen.getByRole('button', { name: /clips/i })
    expect(clipsTab.textContent).toContain('2')
  })

  it('video posts show video tabs and hide Slides', async () => {
    vi.mocked(api.postDetail).mockResolvedValue(DETAIL)
    render(<PostModal postId="p1" onClose={vi.fn()} />)
    await screen.findByText('@natgeo')
    for (const t of ['Media', 'Audio', 'Transcripción', 'Caption',
                     'Comentarios', 'Métricas', 'Notas']) {
      expect(screen.getByRole('button', { name: t })).toBeTruthy()
    }
    expect(screen.getByRole('button', { name: /^clips/i })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Slides' })).toBeNull()
  })

  it('slideshow posts hide video-only tabs but keep Audio and Slides', async () => {
    vi.mocked(api.postDetail).mockResolvedValue({
      ...DETAIL, type: 'Slideshow', product_type: null, clips: [],
    })
    render(<PostModal postId="p1" onClose={vi.fn()} />)
    await screen.findByText('@natgeo')
    expect(screen.getByRole('button', { name: 'Slides' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Audio' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /clips/i })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Transcripción' })).toBeNull()
  })

  it('other post types only get the minimal tab set', async () => {
    vi.mocked(api.postDetail).mockResolvedValue({
      ...DETAIL, type: 'Image', product_type: null, clips: [],
    })
    render(<PostModal postId="p1" onClose={vi.fn()} />)
    await screen.findByText('@natgeo')
    for (const t of ['Media', 'Caption', 'Comentarios', 'Métricas', 'Notas']) {
      expect(screen.getByRole('button', { name: t })).toBeTruthy()
    }
    for (const t of ['Audio', 'Transcripción', 'Slides']) {
      expect(screen.queryByRole('button', { name: t })).toBeNull()
    }
    expect(screen.queryByRole('button', { name: /^clips/i })).toBeNull()
  })
})
