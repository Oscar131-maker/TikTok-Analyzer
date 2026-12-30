import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Toasts, confirmDialog, toast } from './Toast'

describe('Toast + confirmDialog (custom replacements for alert/confirm)', () => {
  it('renders a toast message and dismisses it with the close button', async () => {
    render(<Toasts />)
    act(() => { toast('Algo salió mal', 'error') })
    const msg = screen.getByText('Algo salió mal')
    expect(msg).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /cerrar aviso/i }))
    expect(screen.queryByText('Algo salió mal')).toBeNull()
  })

  it('confirmDialog resolves true on confirm and false on cancel', async () => {
    render(<Toasts />)

    let answer: boolean | null = null
    act(() => {
      void confirmDialog({ title: 'Borrar?', confirmLabel: 'Sí', danger: true })
        .then((v) => { answer = v })
    })
    expect(screen.getByRole('dialog')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Sí' }))
    await vi.waitFor(() => expect(answer).toBe(true))
    expect(screen.queryByRole('dialog')).toBeNull()

    answer = null
    act(() => {
      void confirmDialog({ title: 'Otra?' }).then((v) => { answer = v })
    })
    fireEvent.click(screen.getByRole('button', { name: /cancelar/i }))
    await vi.waitFor(() => expect(answer).toBe(false))
  })

  it('Escape resolves the confirm as false', async () => {
    render(<Toasts />)
    let answer: boolean | null = null
    act(() => {
      void confirmDialog({ title: 'Seguro?' }).then((v) => { answer = v })
    })
    fireEvent.keyDown(window, { key: 'Escape' })
    await vi.waitFor(() => expect(answer).toBe(false))
  })
})
