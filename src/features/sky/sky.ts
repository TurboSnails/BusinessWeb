// 「看天色」：按本机时间把一天分成四段，决定页面配色。index.html 里有一份同样规则的小脚本，
// 赶在样式之前写好 <html> 上的标记，避免夜里先闪一下白屏；两处规则由 sky.test.ts 对齐。

export type SkyPhase = 'dawn' | 'day' | 'dusk' | 'night'
/** auto 跟着时间走；day / night 是手动固定 */
export type SkyMode = 'auto' | 'day' | 'night'
export type Theme = 'light' | 'dark'

export const SKY_KEY = 'live.sky'
export const THEME_COLOR: Record<SkyPhase | 'dark', string> = {
  dawn: '#F5F4FA', day: '#F1F5FA', dusk: '#F7F4F3', night: '#F1F5FA', dark: '#0F1531',
}

/** 与首页窗景插画同一条分界：19 点到次日 5 点是夜里 */
export function phaseAt(hour: number): SkyPhase {
  if (hour < 5 || hour >= 19) return 'night'
  if (hour < 8) return 'dawn'
  return hour < 17 ? 'day' : 'dusk'
}

export interface Sky { mode: SkyMode; phase: SkyPhase; theme: Theme }

/** 手动选了白天 / 夜里就固定；自动时夜里或系统开着深色模式都用夜间配色 */
export function resolveSky(mode: SkyMode, hour: number, systemDark: boolean): Sky {
  if (mode === 'night') return { mode, phase: 'night', theme: 'dark' }
  const phase = phaseAt(hour)
  if (mode === 'day') return { mode, phase: phase === 'night' ? 'day' : phase, theme: 'light' }
  return systemDark || phase === 'night' ? { mode, phase: 'night', theme: 'dark' } : { mode, phase, theme: 'light' }
}

export function readMode(): SkyMode {
  try {
    const saved = localStorage.getItem(SKY_KEY)
    return saved === 'day' || saved === 'night' ? saved : 'auto'
  } catch {
    return 'auto'
  }
}

export function writeMode(mode: SkyMode): void {
  try {
    if (mode === 'auto') localStorage.removeItem(SKY_KEY)
    else localStorage.setItem(SKY_KEY, mode)
  } catch {
    // 存不了就只在这次打开时有效
  }
}

export function applySky({ phase, theme }: Sky, root: HTMLElement = document.documentElement): void {
  root.dataset.sky = phase
  root.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme === 'dark' ? 'dark' : phase])
}
