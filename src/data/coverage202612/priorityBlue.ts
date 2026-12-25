// 2026-12-25 第十九批：大家最常听说的大公司，最新财报还没细看过的三十五家（五家两地上市，各多一行，共四十行）。
// 起因：公司库里这些名字最常被搜到，页面写的还是 10 月初或 9 月下旬的旧结论。
// 选法：看结果之前先定名单——市值大、普通人都听过名字、公司库里还没有新结论的，全部看完，没有再挑。
// 贵州茅台是名单定好之后补进来的：原名单漏了，它最常被搜到；补的时候还没看它的结果。
// 套用方式同 priority.ts；报告：public/research/blue-refresh-2026-12-25/。三档由两边各算一遍：一边只看事实底稿，另一边逐项核对假设，不同的地方写在 README 里。
import type { HoldingStudy } from './holdings'

export const BLUE_REVIEW_DATE = '2026-12-25'
export const BLUE_REPORT = 'research/blue-refresh-2026-12-25/index.html'

export type BlueRow = Omit<HoldingStudy, 'report' | 'reviewedAt'>
export const sec = (path: string): `https://${string}` => `https://www.sec.gov/Archives/edgar/data/${path}`
export const cninfo = (path: string): `https://${string}` => `https://static.cninfo.com.cn/finalpage/${path}.PDF`
export const hkex = (path: string): `https://${string}` => `https://www1.hkexnews.hk/listedco/listconews/sehk/${path}.pdf`
