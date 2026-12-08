// 首页「手记」用的日历小工具：按钟点问好、中文日期、二十四节气。全部按访客本机时间算，不联网。

const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六']

/** 「12 月 8 日 · 星期二」 */
export function cnDate(d: Date): string {
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 · 星期${WEEKDAY[d.getDay()]}`
}

export interface Greeting {
  /** 大标题：「早上好。」 */
  hello: string
  /** 跟在后面的一句话 */
  line: string
}

/** 按钟点问好；深夜那句劝人去睡觉 */
export function greeting(d: Date): Greeting {
  const h = d.getHours()
  if (h < 5) return { hello: '夜深了。', line: '市场早收盘了，规则也不会半夜变。看完这一页就去睡吧。' }
  if (h < 9) return { hello: '早上好。', line: '开盘前不用急着做决定，先看看规则这个月怎么说。' }
  if (h < 11) return { hello: '上午好。', line: '盘中涨跌是噪音，月底的读数才算数。' }
  if (h < 13) return { hello: '中午好。', line: '吃饭的时候不看盘，是这个站最想帮你养成的习惯。' }
  if (h < 17) return { hello: '下午好。', line: '收盘后再看数字，比盘中看安心得多。' }
  if (h < 19) return { hello: '傍晚好。', line: '收工了。今天的数据大多已经更新。' }
  return { hello: '晚上好。', line: '今天的数据都更新完了，慢慢看。' }
}

// 二十四节气：按太阳视黄经每 15° 一个节气（Meeus《天文算法》第 25 章低精度式，误差约 0.01°，即十几分钟），
// 交节日期按北京时间算。某天属于哪个节气 = 北京时间当天 24 点太阳黄经 ÷ 15 向下取整。
const TERM_BY_LONGITUDE = [
  '春分', '清明', '谷雨', '立夏', '小满', '芒种', '夏至', '小暑', '大暑', '立秋', '处暑', '白露',
  '秋分', '寒露', '霜降', '立冬', '小雪', '大雪', '冬至', '小寒', '大寒', '立春', '雨水', '惊蛰',
]
const DAY_MS = 86400000
const rad = (deg: number): number => (deg * Math.PI) / 180

/** UTC 毫秒时刻的太阳视黄经（度，0–360） */
export function sunLongitude(ms: number): number {
  const t = (ms / DAY_MS + 2440587.5 - 2451545) / 36525
  const l0 = 280.46646 + 36000.76983 * t + 0.0003032 * t * t
  const m = rad(357.52911 + 35999.05029 * t - 0.0001537 * t * t)
  const c = (1.914602 - 0.004817 * t - 0.000014 * t * t) * Math.sin(m) + (0.019993 - 0.000101 * t) * Math.sin(2 * m) + 0.000289 * Math.sin(3 * m)
  const omega = rad(125.04 - 1934.136 * t)
  const lambda = l0 + c - 0.00569 - 0.00478 * Math.sin(omega)
  return ((lambda % 360) + 360) % 360
}

/** 某个日历日（年月日）北京时间 24 点所在的节气序号（按黄经，0 = 春分） */
function termIndexAt(y: number, m: number, d: number): number {
  const endOfDayBeijing = Date.UTC(y, m, d + 1) - 8 * 3600000
  return Math.floor(sunLongitude(endOfDayBeijing) / 15)
}

export interface TermInfo {
  name: string
  /** 今天是这个节气的第几天（交节当天为 1） */
  day: number
}

/** 今天（按访客本机的年月日）所在的节气，以及是第几天 */
export function solarTerm(date: Date): TermInfo {
  const y = date.getFullYear()
  const m = date.getMonth()
  const d = date.getDate()
  const idx = termIndexAt(y, m, d)
  let back = 1
  while (back < 20 && termIndexAt(y, m, d - back) === idx) back++
  return { name: TERM_BY_LONGITUDE[idx], day: back }
}

const CN_NUM = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二', '十三', '十四', '十五', '十六']

/** 「大雪」「大雪第二天」「冬至第十五天」 */
export function termLabel(t: TermInfo): string {
  if (t.day === 1) return `今日${t.name}`
  return `${t.name}第${CN_NUM[t.day] ?? t.day}天`
}
