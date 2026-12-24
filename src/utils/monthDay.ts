/** 2026-12-24 → 12 月 24 日。页面上说「哪天的数据」一律用它，不写「今天」：隔夜、周末打开时「今天」就错了 */
export const monthDay = (d: string): string => `${Number(d.slice(5, 7))} 月 ${Number(d.slice(8, 10))} 日`
