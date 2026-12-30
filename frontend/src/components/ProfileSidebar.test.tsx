import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Profile } from '../types'
import ProfileSidebar from './ProfileSidebar'

const PROFILE: Profile = {
  username: 'natgeo',
  full_name: 'Nat Geo',
  biography: null,
  followers_count: 1000,
  follows_count: 10,
  posts_count: 42,
  profile_pic_url: null,
  url: null,
  language: 'es',
  scraped_at: '2026-01-01T00:00:00Z',
  stored_posts: 42,
  newest_post_ts: null,
}

function renderSidebar(overrides: Partial<Parameters<typeof ProfileSidebar>[0]> = {}) {
  const props = {
    profiles: [PROFILE],
    active: null as string | null,
    onSelect: vi.fn(),
    savedCount: 3,
    onSelectSaved: vi.fn(),
    onAddAccount: vi.fn(),
    onDeleteProfile: vi.fn(),
    logsActive: false,
    onSelectLogs: vi.fn(),
    ...overrides,
  }
  render(<ProfileSidebar {...props} />)
  return props
}

describe('ProfileSidebar', () => {
  it('renders "Agregar nueva cuenta" as the FIRST nav button, before saved posts', () => {
    renderSidebar()
    const nav = screen.getByRole('navigation', { name: /historial/i })
    const buttons = nav.querySelectorAll(':scope > button')
    expect(buttons[0].textContent).toContain('Agregar nueva cuenta')
    expect(buttons[1].textContent).toContain('Posts guardados')
  })

  it('calls onAddAccount when the button is clicked', () => {
    const props = renderSidebar()
    fireEvent.click(screen.getByRole('button', { name: /agregar nueva cuenta/i }))
    expect(props.onAddAccount).toHaveBeenCalledTimes(1)
  })

  it('marks the button as current page on the home view', () => {
    renderSidebar({ active: null })
    expect(
      screen.getByRole('button', { name: /agregar nueva cuenta/i })
        .getAttribute('aria-current'),
    ).toBe('page')
  })

  it('does not mark it current when a profile or logs is active', () => {
    renderSidebar({ active: 'natgeo' })
    expect(
      screen.getByRole('button', { name: /agregar nueva cuenta/i })
        .getAttribute('aria-current'),
    ).toBeNull()
    renderSidebar({ active: null, logsActive: true })
    expect(
      screen.getAllByRole('button', { name: /agregar nueva cuenta/i })[0]
        .getAttribute('aria-current'),
    ).toBeNull()
  })

  it('still calls onSelectSaved for saved posts', () => {
    const props = renderSidebar()
    fireEvent.click(screen.getByRole('button', { name: /posts guardados/i }))
    expect(props.onSelectSaved).toHaveBeenCalledTimes(1)
  })
})
