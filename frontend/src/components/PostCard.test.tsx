import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Post } from '../types'
import PostCard from './PostCard'

const post = (over: Partial<Post> = {}): Post => ({
  id: 'p1',
  short_code: 'ABC123',
  type: 'Video',
  product_type: 'clips',
  profile_username: 'natgeo',
  caption: null,
  hashtags: null,
  mentions: null,
  url: 'https://www.tiktok.com/@natgeo/video/7440123456789',
  timestamp: '2026-01-10T10:00:00Z',
  likes_count: 12_500,
  comments_count: 340,
  video_play_count: null,
  share_count: null,
  collect_count: null,
  repost_count: null,
  video_duration: 45,
  is_pinned: 0,
  display_url: null,
  video_url: null,
  alt_text: null,
  music: null,
  location_name: null,
  first_comment: null,
  latest_comments: null,
  media: { image: null },
})

describe('PostCard', () => {
  it('renders the type badge and formatted like count', () => {
    render(<PostCard post={post()} onOpen={() => {}} />)
    expect(screen.getByText('Video')).toBeTruthy()
    expect(screen.getByText('12.5K')).toBeTruthy()
  })

  it('shows "sin media" when no thumbnail is available', () => {
    render(<PostCard post={post()} onOpen={() => {}} />)
    expect(screen.getByText('sin media')).toBeTruthy()
  })

  it('fires onOpen when clicked', () => {
    const onOpen = vi.fn()
    render(<PostCard post={post()} onOpen={onOpen} />)
    fireEvent.click(screen.getByRole('button'))
    expect(onOpen).toHaveBeenCalledOnce()
  })

  it('renders positive delta with + sign (compare mode)', () => {
    render(<PostCard post={post()} onOpen={() => {}} delta={42} />)
    expect(screen.getByText('+42%')).toBeTruthy()
  })
})
