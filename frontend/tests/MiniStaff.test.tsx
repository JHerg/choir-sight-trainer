import { render } from '@testing-library/react'
import { expect, it } from 'vitest'
import { MiniStaff } from '../src/ui/MiniStaff'

it('zeichnet A♯2 zwischen den unteren Basslinien und entfernt den Ton bei Stille', () => {
  const { container, rerender } = render(<MiniStaff voice="bass" note="A♯2" />)
  const lines = container.querySelectorAll('line')
  expect(lines).toHaveLength(5)
  const lower = Number(lines[0]!.getAttribute('y1'))
  const upper = Number(lines[1]!.getAttribute('y1'))
  const group = container.querySelector('ellipse')!.parentElement!
  expect(group.getAttribute('transform')).toBe(`translate(140 ${(lower + upper) / 2})`)
  expect(group.querySelector('path')).not.toBeNull()

  rerender(<MiniStaff voice="bass" note="A2" />)
  expect(group.querySelector('path')).toBeNull()
  rerender(<MiniStaff voice="bass" note="" />)
  expect(container.querySelector('ellipse')).toBeNull()
  expect(container.querySelectorAll('line')).toHaveLength(5)
})

it('aktualisiert die Hilfslinien beim Profilwechsel und bei Stille', () => {
  const { container, rerender } = render(<MiniStaff voice="alto" note="E3" />)
  expect(container.querySelectorAll('line')).toHaveLength(8)
  rerender(<MiniStaff voice="tenor" note="E3" />)
  expect(container.querySelectorAll('line')).toHaveLength(5)
  rerender(<MiniStaff voice="soprano" note="C♯6" />)
  expect(container.querySelectorAll('line')).toHaveLength(7)
  rerender(<MiniStaff voice="soprano" note="" />)
  expect(container.querySelectorAll('line')).toHaveLength(5)
  expect(container.querySelector('ellipse')).toBeNull()
})
