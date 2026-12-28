/** 站点的脸：白天是会笑的太阳，夜里是睡着的月亮。太阳与 favicon 同一张脸 */
export function SkyFace({ night, size = 34, className }: { night: boolean; size?: number; className?: string }): JSX.Element {
  return (
    <svg className={['sky-face', className].filter(Boolean).join(' ')} data-night={night || undefined} width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      {night ? <>
        <path className="sky-face__moon" d="M27.6 30.4A14 14 0 1 1 21 6.2a11.4 11.4 0 0 0 6.6 24.2Z" />
        <path className="sky-face__line" d="M9.4 19.4q1.6 1.5 3.2 0m3.6.6q1.6 1.5 3.2 0M12.4 25.2q2.2 1.8 4.6.2" />
        <path className="sky-face__star" d="m30.5 9 1.1 2.9 2.9 1.1-2.9 1.1-1.1 2.9-1.1-2.9-2.9-1.1 2.9-1.1Z" />
      </> : <>
        <path className="sky-face__rays" d="M20 2v4m9-1.6-2 3.5m8.6 3.1-3.5 2M38 20h-4m1.6 9-3.5-2M29 35.6l-2-3.5M20 38v-4m-9 1.6 2-3.5M4.4 29l3.5-2M2 20h4m-1.6-9 3.5 2M11 4.4l2 3.5" />
        <circle className="sky-face__disc" cx="20" cy="20" r="11.4" />
        <path className="sky-face__line sky-face__eyes" d="M15.5 18.3v1.2m9-1.2v1.2" />
        <path className="sky-face__line" d="M17 23q3 3.4 6 0" />
      </>}
    </svg>
  )
}
