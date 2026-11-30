// 响应式断点（7.7）。CSS 自定义属性不能写进 @media，所以断点值在这里登记，CSS 里直接写这些数字：
//   phone 480   小屏手机微调（max-width: 480px）
//   sm    640   手机：单列、表格转卡片（max-width: 640px；与 min-width: 640px 配对时用 639px）
//   md    768   平板竖屏 / 导航收起（max-width: 767px ↔ min-width: 768px）
//   nav   900   窄桌面：侧栏收起、双栏变单栏（max-width: 900px）
//   lg    1024  平板横屏 / 小桌面（max-width: 1023px ↔ min-width: 1024px）
//   xl    1280  宽桌面（max-width: 1279px ↔ min-width: 1280px）
// 新写的 @media 只用这几档；breakpoints.test.ts 会拦下新的非标准值。还没迁的旧值列在 LEGACY_BREAKPOINTS。
export const BREAKPOINTS = { phone: 480, sm: 640, md: 768, nav: 900, lg: 1024, xl: 1280 } as const

/** matchMedia 用的查询串 */
export const MQ = {
  phone: `(max-width: ${BREAKPOINTS.phone}px)`,
  sm: `(max-width: ${BREAKPOINTS.sm}px)`,
  belowMd: `(max-width: ${BREAKPOINTS.md - 1}px)`,
  md: `(min-width: ${BREAKPOINTS.md}px)`,
  nav: `(max-width: ${BREAKPOINTS.nav}px)`,
  belowLg: `(max-width: ${BREAKPOINTS.lg - 1}px)`,
  lg: `(min-width: ${BREAKPOINTS.lg}px)`,
} as const

/**
 * 还没迁到标准档的旧断点（2026-12-01 盘点）。迁移会改到真实设备上的版式，需要逐页看过再改：
 * 360 / 390 / 420 / 430：针对具体机型的小屏微调（430 是 Pro Max 宽度，不能并进 480）；
 * 720 / 740：并进 767 会改变 iPad mini 竖屏（744）的版式；
 * 800 / 960 / 1060 / 1099 / 1100 / 1199 / 1200：桌面档，并进 900 / 1024 会改变 iPad 横屏（1024）；
 * 560 / 860：只剩候选池样式（candidates.css，另一项改动进行中，暂不碰）。
 */
export const LEGACY_BREAKPOINTS: readonly number[] = [360, 390, 420, 430, 560, 720, 740, 800, 860, 960, 1060, 1099, 1100, 1199, 1200]
