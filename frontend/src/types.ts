export interface Profile {
  username: string
  full_name: string | null
  biography: string | null
  followers_count: number | null
  follows_count: number | null
  posts_count: number | null
  profile_pic_url: string | null
  url: string | null
  language: string
  scraped_at: string | null
  stored_posts?: number
  newest_post_ts?: string | null
}

export interface PostMedia {
  image?: string | null
  video?: string | null
  audio?: string | null
  slides?: Record<string, string | null>
}

export interface Category {
  id: number
  name: string
  color: string | null
  created_at?: string
  post_count?: number
}

export interface Clip {
  id: number
  post_id: string
  n: number
  start_s: number
  end_s: number
  thumb_url: string | null
}

export interface Post {
  id: string
  short_code: string | null
  type: 'Video' | 'Slideshow' | string
  product_type: string | null
  profile_username: string
  caption: string | null
  hashtags: string[] | null
  mentions: string[] | null
  url: string | null
  timestamp: string | null
  likes_count: number | null
  comments_count: number | null
  video_play_count: number | null
  share_count: number | null
  collect_count: number | null
  repost_count: number | null
  video_duration: number | null
  is_pinned: number
  display_url: string | null
  video_url: string | null
  alt_text: string | null
  music: Record<string, unknown> | null
  location_name: string | null
  first_comment: string | null
  latest_comments: Comment[] | null
  source?: 'profile' | 'manual'
  media: PostMedia
  categories?: Category[]
}

export interface Slide {
  id: number
  post_id: string
  n: number
  image_path: string | null
  image_url: string | null
  ocr_text: string | null
  ocr_status: string
  annotation_url: string | null
}

export interface TranscriptSegment {
  start: number
  end: number
  text: string
}

export interface Transcript {
  post_id: string
  text: string
  segments: TranscriptSegment[]
  engine: string
  language: string
  status: string
}

export interface Comment {
  id: string
  post_id?: string
  text: string
  ownerUsername?: string
  owner_username?: string
  likesCount?: number
  likes_count?: number
  timestamp: string
}

export interface Note {
  id: number
  post_id: string
  kind: 'general' | 'works' | 'doesnt_work' | string
  text: string
  created_at: string
}

export interface PostDetail extends Post {
  slides: Slide[]
  transcript: Transcript | null
  audio_url: string | null
  comments: Comment[]
  clips: Clip[]
  notes: Note[]
}

export interface ProfileNote {
  id: number
  post_id: string
  kind: string
  text: string
  created_at: string
  post_type: string
  post_timestamp: string | null
  short_code: string | null
  post_url: string | null
}

export interface Job {
  id: string
  kind: string
  status: 'running' | 'done' | 'error'
  detail: string | null
  username: string | null
  progress?: number
  run_id?: string | null
  dataset_id?: string | null
}

export interface CostRow {
  id: number
  created_at: string
  provider: string
  service: string
  operation: string
  profile_username: string | null
  post_id: string | null
  post_source?: string | null
  post_profile?: string | null
  post_url?: string | null
  short_code?: string | null
  units: number | null
  unit_kind: string | null
  items: number | null
  cost_usd: number | null
  estimated: number
}

export interface CostsResponse {
  rows: CostRow[]
  summary: {
    total_usd: number
    count: number
    by_provider: Record<string, number>
  }
  by_profile: { username: string; cost_usd: number; runs: number }[]
  by_post: { post_id: string; short_code: string | null; url: string | null; cost_usd: number; runs: number }[]
}
