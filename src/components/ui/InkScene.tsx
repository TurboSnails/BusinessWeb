import React, { useId } from 'react'

/**
 * InkScene -- 卷首山水画（内联 SVG）。
 *
 * 远山三层 + 雾 + 近坡；朱日是独立圆，压在远山后面。
 * `<defs>` 里的渐变 id 用 useId 避免同页多实例冲突。
 *
 * @param sun      显示朱日（默认 true）
 * @param birds    显示飞鸟（默认 true）
 * @param inlineSun  日内嵌到 SVG 里（知识图谱解锁框用）
 */
export function InkScene({ sun = true, birds = true, inlineSun = false }: {
  sun?: boolean
  birds?: boolean
  inlineSun?: boolean
}): JSX.Element {
  const uid = useId()
  const mistId = `mist${uid}`
  return (
    <>
      {sun && !inlineSun && <span className="ss-hero__sun" aria-hidden="true" />}
      {birds && (
        <svg className="ss-hero__birds" viewBox="0 0 90 60" aria-hidden="true">
          <g className="ss-hero__ink-birds" fill="none" strokeWidth="1.6" strokeLinecap="round">
            <path d="M30 30 q7 -7 14 0 q7 -7 14 0" />
            <path d="M66 10 q5 -5 10 0 q5 -5 10 0" />
            <path d="M4 50 q4 -4 8 0 q4 -4 8 0" />
          </g>
        </svg>
      )}
      <svg className="ss-hero__scene" viewBox="0 150 1100 310" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={mistId} x1="0" y1="0" x2="0" y2="1">
            <stop className="ss-hero__mist" offset="0" stopOpacity="0" />
            <stop className="ss-hero__mist" offset="1" stopOpacity=".7" />
          </linearGradient>
        </defs>
        {inlineSun && <circle cx="800" cy="236" r="46" className="ss-hero__ink-sun" opacity=".9" />}
        <path d="M0 300 C50 292 90 250 140 252 C185 254 215 214 270 200 C320 188 350 226 400 230 C455 234 500 170 566 156 C612 146 640 186 690 196 C744 207 790 236 850 226 C915 215 955 168 1010 172 C1050 175 1080 196 1100 204 L1100 460 L0 460Z" className="ss-hero__ridge1" opacity=".62" />
        <rect x="0" y="230" width="1100" height="90" fill={`url(#${mistId})`} />
        <path d="M0 340 C70 318 120 292 190 300 C250 307 290 272 350 266 C420 259 460 306 530 304 C600 302 640 262 710 268 C770 273 800 310 870 304 C940 298 990 270 1050 276 C1075 278 1090 284 1100 288 L1100 460 L0 460Z" className="ss-hero__ridge2" opacity=".7" />
        <rect x="0" y="300" width="1100" height="70" fill={`url(#${mistId})`} opacity=".8" />
        <path d="M0 392 C90 362 170 380 260 366 C350 352 420 388 520 374 C620 360 690 392 790 378 C890 364 980 388 1100 366 L1100 460 L0 460Z" className="ss-hero__ridge3" opacity=".9" />
        <path d="M0 428 C140 404 260 432 400 418 C540 404 640 436 780 422 C900 410 1000 432 1100 416 L1100 460 L0 460Z" className="ss-hero__ridge4" />
      </svg>
    </>
  )
}
