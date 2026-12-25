// 2026-12-25 第二十批：公司库里还写着「条件关注」「优先」「唯一达标」的二十二家（中芯国际两地上市，多一行，共二十三行）。
// 起因：别的页面都说「没有一家够便宜」，这二十二家的公司页却还写着旧的「条件关注」「唯一达标」，容易让人误会能买。
// 选法：看结果之前按规则定名单——公司库里旧结论带「条件关注」「优先」「达标」、还没有新结论的，定了二十二家，全部看完，没有再挑。上线前复查发现漏了十二家电脑按统一规则写的美股（联邦快递、联合包裹等），放到下一批。
// 套用方式同 priority.ts；报告：public/research/last-refresh-2026-12-25/。三档由两边各算一遍：一边只看事实底稿，另一边逐项核对假设，不同的地方写在 README 里。
import type { HoldingStudy } from './holdings'

export const LAST_REVIEW_DATE = '2026-12-25'
export const LAST_REPORT = 'research/last-refresh-2026-12-25/index.html'

export type LastRow = Omit<HoldingStudy, 'report' | 'reviewedAt'>
export { cninfo, hkex, sec } from './priorityBlue.ts'
