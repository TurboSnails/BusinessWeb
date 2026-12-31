// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { resetSkyForTests, setSkyMode } from './useSky'

afterEach(() => {
  resetSkyForTests()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
})

it('圆形动画结束后仍保留 sky-turning，直到视图过渡拆完', async () => {
  let finish!: () => void
  const finished = new Promise<void>(resolve => { finish = resolve })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  Object.assign(document, {
    startViewTransition: (update: () => void) => {
      update()
      return { ready: Promise.resolve(), finished }
    },
  })
  Object.defineProperty(document.documentElement, 'animate', {
    configurable: true,
    value: () => ({ finished: Promise.resolve() }),
  })

  setSkyMode('day', { x: 12, y: 8 })
  await Promise.resolve()
  await Promise.resolve()
  expect(document.documentElement.classList.contains('sky-turning')).toBe(true)

  finish()
  await finished
  await Promise.resolve()
  expect(document.documentElement.classList.contains('sky-turning')).toBe(false)
})
