import { memo } from 'react'
import type { SkyPhase } from './sky'
import './lake.css'

/** 投资页的灯塔放在近岸，塔身和灯光在湖面上各有一段倒影。 */
function Lighthouse({ night }: { night: boolean }) {
  return <g transform="translate(771 207)">
    {night && <path d="M0 -82L-225 -94V-50Z" fill="var(--orb)" opacity=".13" />}
    <path d="M-38 9L-22 -3L0 -7L21 -5L49 7Z" fill="var(--shore)" />
    <path d="M-15 -2L-9 -70H9L15 -2Z" fill="var(--sail)" />
    <path d="M1 -70H9L15 -2H5Z" fill="var(--peak)" />
    <path d="M-12 -33L-11 -46H11L12 -33Z" fill="var(--ridge)" />
    <path d="M-4 -2V-12Q-4 -19 3 -15V-2ZM-4 -53V-61H0V-53Z" fill="var(--shore)" />
    <path d="M-10 -73V-88H10V-73Z" fill="var(--sun)" />
    <path d="M-14 -89L0 -99L14 -89ZM-14 -73H14L11 -68H-11Z" fill="var(--shore)" />
    <path d="M-14 -73V-79H14V-73M-10 -89V-73M10 -89V-73M0 -98V-105" fill="none" stroke="var(--shore)" strokeWidth="2" />
    <circle cy="-83" r="4.5" fill="var(--orb)" />
    <path d="M-13 15H9M-9 20H14M-15 25H7M-7 31H11M-5 40H4" stroke="var(--sail)" strokeWidth="2.5" opacity=".65" />
    <path d="M-6 49H7M-5 54H2" stroke="var(--sun)" strokeWidth="2" />
  </g>
}

/** 湖畔观测站。圆顶的开口朝向望远镜，入夜后窗灯映在水面。 */
function Observatory({ night }: { night: boolean }) {
  const windowFill = night ? 'var(--sun)' : 'var(--shore)'
  return <g transform="translate(783 205)">
    <path d="M-91 14L-73 6L-53 3L-44 -9H45L62 3L96 13Z" fill="var(--shore)" />
    <path d="M-55 -36H49V1H-55Z" fill="var(--sail)" />
    <path d="M8 -36H49V1H8Z" fill="var(--peak)" />
    <path d="M-66 -36H57V-29H-66ZM-61 -4H54V3H-61Z" fill="var(--shore)" />
    <path d="M-47 -36A44 44 0 0 1 41 -36Z" fill="var(--sail)" />
    <path d="M-3 -80A44 44 0 0 1 41 -36H19Q19 -67 -3 -80Z" fill="var(--peak)" />
    <path d="M-18 -77L-6 -80Q-23 -64 -22 -36H-39Q-37 -63 -18 -77Z" fill="var(--shore)" />
    <g transform="translate(-29 -51) rotate(39)">
      <path d="M-52 -7H5V7H-52Z" fill="var(--sail)" stroke="var(--shore)" strokeWidth="2.5" />
      <path d="M-52 2H4V6H-52Z" fill="var(--peak)" />
      <path d="M-56 -11H-45V11H-56ZM-20 -8H-14V8H-20Z" fill="var(--shore)" />
      <path d="M-45 -8H-39V8H-45Z" fill="var(--sun)" />
    </g>
    <path d="M-63 -28V-38M54 -38V-28M-60 -44H-45M40 -44H54" fill="none" stroke="var(--shore)" strokeWidth="2" />
    <path d="M-46 -19H-35M-28 -19H-17M-10 -19H1M16 -19H26M32 -19H42" stroke={windowFill} strokeWidth="9" />
    <path d="M-72 19H40M-44 24H55M-52 32H10M-23 39H29M-39 50H-7M-13 58H16" stroke="var(--sail)" strokeWidth="3" opacity=".5" />
    {night && <path d="M-43 28H-21M-15 28H3M9 28H29M-35 37H-6M-21 45H-2" stroke="var(--sun)" strokeWidth="2" opacity=".8" />}
  </g>
}

/** 自由之路的湖边小屋。门廊连着小码头，夜里窗灯亮起。 */
function Cabin({ night }: { night: boolean }) {
  const light = night ? 'var(--sun)' : 'var(--sail)'
  return <g transform="translate(779 205)">
    <path d="M-84 13L-53 4L-39 -7L36 -10L72 3L101 12Z" fill="var(--shore)" />
    <path d="M2 -42V-76H15V-39ZM0 -76V-81H17V-76Z" fill="var(--shore)" />
    <path d="M-21 -69H24L64 -7H19Z" fill="var(--ridge)" />
    <path d="M-5 -62L27 -12M8 -62L40 -12M21 -62L53 -12" stroke="var(--peak)" strokeWidth="1.5" opacity=".63" />
    <path d="M12 -10H57V1H12Z" fill="var(--peak)" />
    <path d="M-56 1L-22 -63L15 1Z" fill="var(--sun)" />
    <path d="M-62 1L-22 -70L21 1" fill="none" stroke="var(--shore)" strokeWidth="8" />
    <path d="M-65 0L-22 -74H26L68 -7H18L-22 -74" fill="none" stroke="var(--sail)" strokeWidth="4" strokeLinejoin="round" />
    <path d="M-32 -32L-22 -51L-11 -32ZM-43 -1V-26H0V-1Z" fill={light} stroke="var(--shore)" strokeWidth="3" />
    <path d="M-22 -50V-31M-43 -15H0M-32 -26V-1M-12 -26V-1" fill="none" stroke="var(--shore)" strokeWidth="2" />
    <path d="M-91 3H62M-81 4V15M-57 4V11" stroke="var(--shore)" strokeWidth="4" />
    <path d="M-91 0H58" stroke="var(--sail)" strokeWidth="2" />
    <path d="M-67 16H27M-34 23H42M-50 30H2M-28 39H15M-32 49H-13" stroke="var(--shore)" strokeWidth="3" opacity=".45" />
    <path d="M-47 18H2M-36 25H-5M-42 31H-23M-24 37H-10M-29 44H-19" stroke={light} strokeWidth="2.5" opacity=".85" />
  </g>
}

/** 湖边图书馆。山墙上是一本翻开的书，夜里三扇拱窗的灯光落在湖面。 */
function Library({ night }: { night: boolean }) {
  const light = night ? 'var(--sun)' : 'var(--peak)'
  return <g transform="translate(779 205)">
    <path d="M-97 13L-69 4L-44 -8H47L93 13Z" fill="var(--shore)" />
    <path d="M-61 -49H44V0H-61Z" fill="var(--sail)" />
    <path d="M44 -48H67V0H44Z" fill="var(--peak)" />
    <path d="M-72 -51L-9 -88H16L77 -51Z" fill="var(--ridge)" />
    <path d="M-71 -51L-9 -88L54 -51Z" fill="var(--sail)" />
    <path d="M-55 -55L-9 -82L37 -55Z" fill="var(--shore)" />
    <path d="M-24 -71Q-17 -72 -10 -68V-58Q-17 -62 -24 -61ZM6 -71Q-1 -72 -8 -68V-58Q-1 -62 6 -61Z" fill="var(--sun)" />
    <path d="M-72 -51H77V-46H-72ZM-67 -3H71V2H-67Z" fill="var(--shore)" />
    {[-41, -9, 23].map(x => <g key={x} transform={`translate(${x} 0)`}>
      <path d="M-12 -3V-28A12 12 0 0 1 12 -28V-3Z" fill="var(--shore)" />
      <path d="M-9 -4V-28A9 9 0 0 1 9 -28V-4Z" fill={light} />
      <path d="M-10 -27H10M0 -27V-3" stroke="var(--shore)" strokeWidth="2.5" />
    </g>)}
    <path d="M51 -10V-36H59V-10Z" fill="var(--shore)" />
    <path d="M-66 2H48L57 10H-75Z" fill="var(--sail)" />
    <path d="M-71 6H53" stroke="var(--peak)" strokeWidth="2" />
    <path d="M-74 17H52M-55 24H27M-41 31H48M-30 41H16M-41 48H-9M-13 56H3" stroke="var(--sail)" strokeWidth="3" opacity=".52" />
    {night && <path d="M-53 20H-35M-20 20H-1M12 20H31M-48 28H-30M-17 27H1M16 27H24M-31 36H-16M-3 36H11M-21 45H-3" stroke="var(--sun)" strokeWidth="2" />}
  </g>
}

/** 全站目录的岔路口。沿岸木栈道尽头的指路牌，夜里点亮桩灯。 */
function Signpost({ night }: { night: boolean }) {
  return <g transform="translate(779 205)">
    <path d="M-91 10L-54 -2L-31 -5L36 0L75 -12L141 -15V13H-91Z" fill="var(--shore)" />
    <path d="M-113 8L-62 -1H44L99 8Z" fill="var(--sail)" />
    <path d="M-113 8H99V14H-113ZM-102 13H-96V25H-102ZM-48 13H-42V21H-48ZM27 13H33V24H27Z" fill="var(--shore)" />
    <path d="M-98 3H70M-80 6H-16M8 6H86" stroke="var(--peak)" strokeWidth="1.5" />
    <path d="M-6 3V-104L0 -110L6 -104V3Z" fill="var(--shore)" />
    <path d="M-4 2V-104" stroke="var(--sail)" strokeWidth="2.5" />
    <g stroke="var(--shore)" strokeWidth="2.5" strokeLinejoin="round">
      <path d="M-26 -95H46L61 -85L46 -75H-26Z" fill="var(--sun)" />
      <path d="M19 -68H-52L-68 -58L-52 -48H19Z" fill="var(--sail)" />
      <path d="M-17 -41H36L50 -32L36 -23H-17Z" fill="var(--mist)" />
    </g>
    <path d="M13 -85H40M-48 -58H-20M12 -32H32" stroke="var(--shore)" strokeWidth="3" strokeLinecap="round" />
    <path d="M-94 6V-19H-80V6ZM-99 -18L-87 -28L-75 -18Z" fill="var(--shore)" />
    <path d="M-91 -15H-83V-5H-91Z" fill={night ? 'var(--sun)' : 'var(--sail)'} />
    {night && <circle cx="-87" cy="-10" r="21" fill="var(--sun)" opacity=".16" />}
    <path d="M-104 19H16M-84 25H53M-96 32H-30M-11 33H37M-57 44H-2M-5 52H16" stroke="var(--sail)" strokeWidth="3" opacity=".54" />
    <path d="M-97 28H-78M-91 37H-72M-88 47H-78M-14 60H23M7 68H35" stroke="var(--sun)" strokeWidth="2.5" opacity={night ? .95 : .6} />
  </g>
}

/** 关于页沿用原来窗边的橘猫。它坐在长椅上看湖，入夜后亮起路灯。 */
function Bench({ night }: { night: boolean }) {
  const lamp = night ? 'var(--sun)' : 'var(--sail)'
  return <g transform="translate(774 206)">
    <path d="M-115 12Q-94 1 -57 -2T17 -5L70 -14L146 -14V12Z" fill="var(--shore)" />
    <path d="M-111 10Q-67 -2 18 1L84 8Z" fill="var(--peak)" />
    <path d="M-77 4H-57L-63 -3V-82H-71V-3ZM-72 -80H-62L-57 -102H-77Z" fill="var(--shore)" />
    {night && <circle cx="-67" cy="-94" r="43" fill="url(#lake-halo)" />}
    <path d="M-71 -85H-63L-60 -100H-74Z" fill={lamp} />
    <path d="M-81 -101H-53L-65 -111V-115H-69V-111Z" fill="var(--shore)" />
    <path d="M-76 -81H-58" stroke="var(--shore)" strokeWidth="3" />
    <path d="M-26 -40V4M48 -40V4" stroke="var(--shore)" strokeWidth="5" />
    <path d="M-37 -36H58V-27H-37ZM-37 -24H58V-17H-37ZM-43 -14H64V-8H-43Z" fill="var(--sail)" />
    <path d="M-44 -9H65M-37 -27H58M-37 -17H58" stroke="var(--shore)" strokeWidth="2" />
    <g fill="var(--sun)" stroke="var(--shore)" strokeWidth="2" strokeLinejoin="round">
      <path d="M-17 -15Q-20 -28 -13 -36Q-21 -41 -17 -55L-10 -50Q-6 -52 -2 -50L6 -56Q9 -41 1 -36Q9 -26 6 -15Z" />
      <path d="M2 -15C19 -13 12 4 23 -2" fill="none" strokeWidth="7" strokeLinecap="round" />
      <path d="M2 -15C19 -13 12 4 23 -2" fill="none" stroke="var(--sun)" strokeWidth="4" strokeLinecap="round" />
      <path d="M-8 -50L-7 -46M-3 -50V-47M-16 -29L-11 -28M-17 -24L-12 -23" fill="none" opacity=".55" />
    </g>
    <path d="M-88 18H41M-38 24H69M-28 32H24M-4 40H40M-22 52H8" stroke="var(--sail)" strokeWidth="3" opacity=".48" />
    <path d="M-78 23H-57M-73 31H-50M-85 42H-65M-74 53H-59M-66 69H-55" stroke={lamp} strokeWidth="3" opacity={night ? .9 : .5} />
  </g>
}

export type LakeLandmark = 'lighthouse' | 'observatory' | 'cabin' | 'library' | 'signpost' | 'bench'

/** 共用一片天色，按栏目选择近岸建筑。拖动日轨时无需下载新图。 */
export const Lake = memo(function Lake({ phase, landmark }: { phase: SkyPhase; landmark?: LakeLandmark }) {
  const night = phase === 'night'
  return (
    <svg className="lake" viewBox="0 0 920 300" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="lake-sky" x2="0" y2="1">
          <stop stopColor="var(--zenith)" /><stop offset=".55" stopColor="var(--horizon)" />
        </linearGradient>
        <radialGradient id="lake-water" cx=".70" cy="0" r=".78">
          <stop stopColor="var(--orb)" stopOpacity={night ? .38 : .65} />
          <stop offset=".22" stopColor="var(--mist)" />
          <stop offset="1" stopColor="var(--water)" />
        </radialGradient>
        <linearGradient id="lake-slope" x2=".1" y2="1">
          <stop stopColor="var(--ridge)" />
          <stop offset="1" stopColor="var(--ridge)" stopOpacity=".48" />
        </linearGradient>
        <linearGradient id="lake-haze" x2="0" y2="1">
          <stop stopColor="var(--peak)" /><stop offset="1" stopColor="var(--mist)" />
        </linearGradient>
        <radialGradient id="lake-halo">
          <stop stopColor="var(--orb)" stopOpacity=".6" /><stop offset="1" stopColor="var(--orb)" stopOpacity="0" />
        </radialGradient>
        <path id="lake-pine" d="M0 0 -3 -1 -2 -6 -7 -5 -3 -13 -6 -12 -2 -20 -4 -19 0 -32 4 -18 2 -20 6 -11 3 -13 7 -4 2 -6 3 0Z" />
        <path id="lake-bank" d="M920 84Q894 94 888 105T854 134C825 153 800 145 775 162S713 174 697 184L920 191Z" />
        <g id="lake-isle">
          <path d="M746 213Q758 207 781 205T829 191T875 186T920 165V218Z" />
          {[14, 24, 16, 21, 34, 28, 55, 35, 42, 76, 27, 38, 55, 45, 75, 100, 61, 90].map((h, i) =>
            <g key={i} transform={`translate(${776 + 8.6 * i} ${207 - 1.94 * i}) scale(${h / 42} ${h / 32})`}>
              <use className="lake-pine" href="#lake-pine" />
            </g>)}
        </g>
      </defs>

      <path fill="url(#lake-sky)" d="M0 0H920V300H0Z" />
      <circle className="lake-glow" cx="648" cy="86" r="180" fill="url(#lake-halo)" />
      {night && <g fill="var(--orb)">{Array.from({ length: 94 }, (_, i) =>
        <circle key={i} cx={i * 197 % 920} cy={(i * i * 41) % 133} r={i % 6 === 0 ? 1.2 : .68} opacity={.35 + (i % 5) * .14} />)}
        <path d="M779 48l1.5 5 5 1-5 1-1.5 5-1-5-5-1 5-1zM488 26l1 4 4 1-4 1-1 4-1-4-4-1 4-1z" />
      </g>}
      <circle className={night ? undefined : 'lake-sun'} cx="648" cy="86" r={night ? 27 : 34} fill="var(--orb)" />
      <g className="lake-clouds" fill="var(--orb)" opacity={night ? .12 : .53}>
        <path d="M318 72Q376 67 405 53T460 55Q482 50 499 62L568 69Z" />
        <path d="M683 86L741 79Q757 67 774 72Q809 50 840 69L903 76Z" />
      </g>
      <path fill="url(#lake-haze)" d="M180 154L352 91L382 97L411 85L428 90L487 122L544 93L558 100L570 98L628 136L704 106L731 111L778 92L852 135L920 132V185H180Z" />
      <path fill="var(--mist)" opacity=".56" d="M488 122L544 93L558 100L570 98L602 119L566 106L573 113L546 103L527 121L535 106Z" />
      <path fill="var(--peak)" opacity=".72" d="M0 64C310 55 369 97 423 111S479 112 529 138S590 147 637 176H0ZM522 176C614 141 655 156 714 127S772 134 822 100L920 61V182Z" />
      <path fill="url(#lake-slope)" d="M0 53C200 42 253 132 371 134C463 136 468 169 551 182H0Z" />
      <use href="#lake-bank" fill="url(#lake-slope)" />
      <path fill="url(#lake-water)" d="M0 179H920V300H0Z" />
      <g opacity=".19" fill="var(--ridge)">
        <use href="#lake-bank" transform="translate(0 258) scale(1 -.43)" />
        <path d="M0 178L536 179L450 195L390 198L234 247H0Z" />
      </g>
      <use href="#lake-isle" fill="var(--shore)" />
      <use href="#lake-isle" fill="var(--shore)" transform="translate(0 334) scale(1 -.54)" opacity=".35" />
      <g stroke="var(--orb)" strokeLinecap="round">
        {/* 相邻的波光错开起伏，整片水面只需三组动画。 */}
        {[0, 1, 2].map(layer => <g className="lake-ripples" key={layer}>
          {Array.from({ length: 18 }, (_, row) => {
            const i = 3 * row + layer
            const x = 648 + ((i * 37 % 17) - 8) * (1 + i / 10)
            const y = 181 + i * 2.2
            return <path key={i} d={`M${x - 8} ${y}h${6 + i * 17 % 28}`} opacity={i % 3 ? .42 : .8} strokeWidth={i % 4 ? 1 : 2} />
          })}
        </g>)}
        <path className="lake-waves" opacity=".5" d="M395 223h89m38-9h21m-98 47h68m68-27h25m111-35h57m-18 32h58m-68 33h77m-11 16h41m-42-54h91m-17 18h36" />
      </g>
      {landmark === 'lighthouse' && <Lighthouse night={night} />}
      {landmark === 'observatory' && <Observatory night={night} />}
      {landmark === 'cabin' && <Cabin night={night} />}
      {landmark === 'library' && <Library night={night} />}
      {landmark === 'signpost' && <Signpost night={night} />}
      {landmark === 'bench' && <Bench night={night} />}
      <g transform={landmark ? 'translate(526 221) scale(.8)' : 'translate(556 222)'}>
        <g className="lake-drift">
          <g className="lake-boat">
            <path d="M-24 1H25L16 7H-16Z" fill="var(--shore)" />
            <path d="M1 -54V1" stroke="var(--shore)" strokeWidth="1.4" />
            <path d="M-2 -52Q-23 -22 -19 -4H-2Z" fill="var(--sail)" />
            <path d="M4 -42L22 -4H4Z" fill="var(--sun)" />
          </g>
          <path className="lake-wake" d="M-18 10H17M-10 14H15M-17 18H6M-10 22H3M-13 27H0" stroke="var(--sail)" strokeWidth="2" opacity=".64" />
        </g>
      </g>
      <g className="lake-flock" stroke="var(--shore)" strokeWidth="1.8" fill="none" strokeLinecap="round">
        <g transform="translate(499 82)">
          <path d="M-9 -4q6 -1 9 4" /><path d="M0 0q2 -6 8 -7" />
        </g>
        <g transform="translate(528 68)">
          <path d="M-6 -3q4 0 6 3" /><path d="M0 0q1 -4 5 -5" />
        </g>
        <g transform="translate(552 51)">
          <path d="M-8 -4q6 1 8 4" /><path d="M0 0q3 -5 8 -5" />
        </g>
      </g>
    </svg>
  )
})
