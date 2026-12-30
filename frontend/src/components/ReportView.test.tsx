import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Post } from '../types'
import ReportView from './ReportView'

const post = (id: string, likes: number, comments: number): Post => ({
  id,
  short_code: id,
  type: 'Video',
  product_type: null,
  profile_username: 'natgeo',
  caption: `caption ${id}`,
  hashtags: ['fyp'],
  mentions: [],
  url: `https://tiktok.com/x/${id}`,
  timestamp: '2026-01-10T10:00:00Z',
  likes_count: likes,
  comments_count: comments,
  video_play_count: likes * 10,
  share_count: 10,
  collect_count: 2,
  repost_count: 0,
  video_duration: 30,
  is_pinned: 0,
  display_url: null,
  video_url: null,
  alt_text: null,
  music: null,
  location_name: null,
  first_comment: null,
  latest_comments: [],
  media: {},
  categories: [],
})

const POSTS = [post('a', 100, 10), post('b', 200, 20), post('c', 300, 30)]

describe('ReportView', () => {
  it('renders all report sections', () => {
    render(<ReportView posts={POSTS} title="@natgeo" followers={1000} savedMode={false} onClose={() => {}} />)
    for (const t of [
      /distribución likes/i,
      /engagement en el tiempo/i,
      /cuándo funciona/i,
      /por tipo \/ producto/i,
      /duración de video/i,
      /matriz likes × comments/i,
      /correlaciones vs likes/i,
      /términos del caption/i,
      /análisis profundo — transcript/i,
      /posts que replicar/i,
    ]) {
      expect(screen.getByText(t)).toBeTruthy()
    }
  })

  it('every chart card has an info tooltip that explains the axes', () => {
    const { container } = render(
      <ReportView posts={POSTS} title="@natgeo" followers={null} savedMode={false} onClose={() => {}} />,
    )
    const tips = container.querySelectorAll('[role="tooltip"]')
    expect(tips.length).toBeGreaterThan(8)
    // chart tooltips must describe what the axes represent
    expect(screen.getAllByText(/eje x/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/eje y/i).length).toBeGreaterThan(0)
  })

  it('renders in saved mode with the leaderboard card', () => {
    render(<ReportView posts={POSTS} title="guardados" followers={null} savedMode onClose={() => {}} />)
    expect(screen.getByText(/leaderboard por cuenta/i)).toBeTruthy()
  })
})
