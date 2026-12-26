import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Company, Market } from './companies'
import { buildResolvedCompanies } from './companyShardBuild'
import { applyHoldingReview } from './coverage202612/holdings'
import { laterRows } from './coverage202612/laterBatches'
import { priceStudy } from './coverage202612/model'
import { CHEAP_US_REPORT, CHEAP_US_REVIEW_DATE } from './coverage202612/priorityCheapUs'
import { cheapUsRows } from './coverage202612/priorityCheapUsRows'
import { CHEAP_CN_REPORT, CHEAP_CN_REVIEW_DATE } from './coverage202612/priorityCheapCn'
import { cheapCnRows } from './coverage202612/priorityCheapCnRows'
import { LEFT_US_REPORT, LEFT_US_REVIEW_DATE } from './coverage202612/priorityLeftUs'
import { leftUsRows } from './coverage202612/priorityLeftUsRows'
import { NEXT_REPORT, NEXT_REVIEW_DATE } from './coverage202612/priorityNext'
import { nextRows } from './coverage202612/priorityNextRows'
import { NEAR_REPORT, NEAR_REVIEW_DATE } from './coverage202612/priorityNear'
import { nearRows } from './coverage202612/priorityNearRows'
import { MID_REPORT, MID_REVIEW_DATE } from './coverage202612/priorityMid'
import { midRows } from './coverage202612/priorityMidRows'
import { LATE_REPORT, LATE_REVIEW_DATE } from './coverage202612/priorityLate'
import { lateRows } from './coverage202612/priorityLateRows'
import { WIDE_REPORT, WIDE_REVIEW_DATE } from './coverage202612/priorityWide'
import { wideRows } from './coverage202612/priorityWideRows'
import { CLOSE_REPORT, CLOSE_REVIEW_DATE } from './coverage202612/priorityClose'
import { closeRows } from './coverage202612/priorityCloseRows'
import { AI_REPORT, AI_REVIEW_DATE } from './coverage202612/priorityAi'
import { aiFirstRows, aiRows } from './coverage202612/priorityAiRows'
import type { HoldingStudy } from './coverage202612/holdings'
import { studyValuation } from './coverage202612/valuation'
import { researchDateOf } from '../features/signals/reportFreshness'

/** 第二十一批起，每批加一项。yearEnd：2022–2025 年底的倍数，和各家模型同一口径，亏损的年份不列 */
interface Batch {
  name: string
  rows: readonly HoldingStudy[]
  report: string
  date: string
  yearEnd: Record<string, number[]>
  /** 那年利润在高处：低倍数不能拿来配坏年份的盈利，悲观只要求低于其余几年 */
  peakYear?: Record<string, number>
  /** 旧研究没有给过情景价的 */
  noOld?: string[]
  /** 第一次建档：没有上一轮可以存档 */
  first?: boolean
  /** 复核时已经到便宜价的 */
  cheap?: string[]
}
const BATCHES: Batch[] = [
  {
    name: '电脑粗算看着便宜的三十六家美国公司', rows: cheapUsRows, report: CHEAP_US_REPORT, date: CHEAP_US_REVIEW_DATE,
    yearEnd: {
      'us:LULU': [31.8, 40.0, 26.1, 15.7], 'us:DECK': [20.6, 22.9, 32.1, 14.8], 'us:NKE': [36.2, 27.5, 35.0, 40.3], 'us:YUM': [28.3, 25.3, 24.5, 25.0],
      'us:DPZ': [27.6, 28.9, 25.9, 23.6], 'us:CMG': [42.3, 51.0, 53.8, 31.6], 'us:MKC': [32.8, 25.3, 25.8, 22.7], 'us:KMB': [24.1, 18.5, 18.0, 13.4],
      'us:GIS': [19.5, 14.4, 15.1, 13.1], 'us:BF.B': [40.3, 26.7, 20.6, 17.0], 'us:TSCO': [23.2, 21.3, 26.0, 24.3], 'us:ROL': [48.7, 48.5, 46.8, 53.6],
      'us:SPGI': [29.9, 35.0, 31.7, 29.3], 'us:MCO': [32.5, 39.5, 38.0, 34.2], 'us:MSCI': [40.6, 41.8, 39.5, 33.2], 'us:EFX': [25.7, 36.9, 35.0, 28.4],
      'us:AMP': [12.4, 12.8, 15.2, 12.5], 'us:SCHW': [21.3, 22.0, 22.8, 20.5], 'us:AON': [22.4, 20.6, 23.0, 20.7], 'us:CI': [14.2, 11.9, 10.1, 9.2],
      'us:UHS': [14.3, 14.5, 10.8, 10.0], 'us:RJF': [14.3, 13.4, 15.5, 15.1], 'us:ALGN': [27.2, 31.8, 22.3, 14.9], 'us:FISV': [15.6, 17.7, 23.3, 7.8],
      'us:HON': [24.5, 22.9, 22.8, 19.9], 'us:OTIS': [24.7, 25.3, 24.2, 21.6], 'us:XYL': [38.8, 30.3, 27.2, 26.8], 'us:LII': [17.0, 24.9, 27.0, 21.0],
      'us:PPG': [20.8, 19.5, 15.2, 13.5], 'us:TDG': [36.7, 39.1, 37.3, 35.6], 'us:BR': [20.8, 29.4, 29.2, 26.1], 'us:TYL': [43.0, 53.6, 60.4, 40.1],
      'us:CPRT': [26.9, 38.3, 41.0, 24.6], 'us:CHTR': [11.0, 13.0, 9.8, 5.8], 'us:FSLR': [22.3, 14.7, 18.4], 'us:XEL': [22.1, 18.5, 19.3, 19.4],
    },
    noOld: ['us:LULU', 'us:DECK', 'us:NKE', 'us:YUM', 'us:SPGI', 'us:UHS', 'us:CHTR'],
    cheap: [],
  },
  {
    name: '电脑粗算看着便宜的二十七家 A 股公司', rows: cheapCnRows, report: CHEAP_CN_REPORT, date: CHEAP_CN_REVIEW_DATE,
    yearEnd: {
      'cn:000963': [34.1, 26.6, 18.1, 20.9], 'cn:601799': [44.6, 35.8, 28.0, 22.3], 'cn:300919': [39.7, 20.7, 26.4, 33.3], 'cn:603606': [55.7, 30.4, 39.8, 32.8],
      'cn:000528': [24.3, 23.1, 21.4, 17.0], 'cn:600309': [18.4, 14.7, 16.8, 19.8], 'cn:002487': [63.2, 46.2, 30.2, 30.8], 'cn:601139': [17.3, 14.5, 14.5, 13.1],
      'cn:002120': [30.0, 15.6, 13.3, 17.1], 'cn:601877': [17.9, 12.1, 13.7, 14.9], 'cn:688187': [36.3, 18.6, 19.8, 17.5], 'cn:601117': [9.7, 7.5, 9.2, 7.6],
      'cn:002683': [40.4, 22.8, 23.8, 38.7], 'cn:601878': [23.5, 23.2, 29.3, 20.7], 'cn:000728': [16.9, 17.6, 16.3, 14.9], 'cn:601066': [24.6, 23.6, 27.6, 21.9],
      'cn:600061': [14.6, 18.8, 18.4, 15.1], 'cn:601901': [24.7, 35.6, 24.6, 17.8], 'cn:601555': [19.2, 18.3, 16.4, 12.6], 'cn:601108': [22.4, 16.6, 16.8, 15.6],
      'cn:002939': [37.4, 22.5, 21.0, 17.5], 'cn:601377': [20.2, 27.2, 26.7, 22.6], 'cn:601788': [23.5, 38.0, 27.8, 22.8], 'cn:600109': [28.6, 20.5, 20.2, 15.8],
      'cn:002500': [33.8, 32.1, 32.2, 24.3], 'cn:601696': [40.2, 35.7, 36.7, 41.5], 'cn:601136': [87.7, 66.1, 62.1, 50.5],
    },
    peakYear: {'cn:601555': 12.6},
    noOld: ['cn:300919', 'cn:603606', 'cn:000528', 'cn:002487', 'cn:002120', 'cn:601877', 'cn:688187', 'cn:601117', 'cn:601878', 'cn:000728', 'cn:601066', 'cn:600061', 'cn:601901', 'cn:601555', 'cn:601108', 'cn:002939', 'cn:601377', 'cn:601788', 'cn:600109', 'cn:002500', 'cn:601696', 'cn:601136'],
    cheap: [],
  },
  {
    name: '还写着「条件关注」的最后十家美国公司', rows: leftUsRows, report: LEFT_US_REPORT, date: LEFT_US_REVIEW_DATE,
    yearEnd: {
      'us:BALL': [18.4, 19.8, 17.4, 14.8], 'us:CDW': [18.2, 23.0, 18.3, 13.6], 'us:DLTR': [19.6, 24.1, 14.7, 21.4], 'us:FDX': [11.6, 14.2, 15.5, 14.3],
      'us:UPS': [13.4, 17.9, 16.3, 13.9], 'us:FDXF': [23.3, 36.0, 32.2, 32.4], 'us:GEN': [11.8, 11.6, 12.3, 10.6], 'us:HII': [16.0, 15.2, 13.5, 22.1],
      'us:NOC': [21.4, 20.1, 18.0, 21.6], 'us:STZ': [21.8, 20.0, 16.0, 11.7],
    },
    noOld: [],
    cheap: [],
  },
  {
    name: '看着离便宜不远的十四家，加上建滔和华虹', rows: nextRows, report: NEXT_REPORT, date: NEXT_REVIEW_DATE,
    // 建滔集团、华虹是市净率；华虹 A 股 2023 年才上市
    yearEnd: {
      'us:LOW': [14.4, 17.0, 20.6, 19.6], 'us:AZO': [21.0, 19.5, 21.4, 23.4], 'us:AVY': [19.8, 25.6, 19.8, 19.1], 'us:PNR': [12.2, 19.4, 23.2, 21.2],
      'us:GL': [12.1, 11.5, 9.3, 10.6], 'adr:FUTU': [15.6, 14.0, 16.0, 15.9], 'cn:603799': [22.4, 18.2, 13.1, 22.4], 'cn:000708': [14.3, 13.5, 11.6, 14.1],
      'cn:002444': [15.7, 16.0, 16.8, 17.5], 'cn:002430': [34.4, 25.6, 24.9, 32.1], 'cn:600763': [93.4, 51.0, 40.0, 36.3], 'cn:002461': [33.3, 31.4, 28.7, 24.7],
      'cn:603899': [44.1, 24.9, 22.7, 22.2], 'cn:002262': [28.4, 27.0, 21.6, 23.2], 'hk:00148': [0.46, 0.35, 0.35, 0.5], 'hk:01888': [13.4, 21.1, 16.8, 16.5],
      'hk:01347': [1.51, 0.66, 0.77, 2.5], 'cn:688347': [1.69, 1.83, 4.15],
    },
    noOld: ['adr:FUTU', 'cn:002444', 'cn:603899'],
    cheap: [],
  },
  {
    name: '看着只差一两成的十九家', rows: nearRows, report: NEAR_REPORT, date: NEAR_REVIEW_DATE,
    // 银河娱乐 2022 年亏损不列；深圳能源已扣永续债利息；云南白药已去掉上海医药的一次性收益
    yearEnd: {
      'us:ERIE': [43.6, 39.3, 35.9, 23.4], 'us:TROW': [13.6, 14.2, 12.1, 10.5], 'hk:06862': [80.0, 15.9, 16.9, 17.2], 'hk:01929': [24.9, 17.3, 15.3, 20.7],
      'cn:600660': [19.6, 17.7, 21.9, 18.4], 'hk:03606': [16.2, 16.3, 18.4, 17.2], 'hk:00027': [28.0, 16.5, 15.7], 'hk:00322': [26.1, 15.7, 14.4, 14.1],
      'cn:000155': [39.9, 25.7, 28.3, 44.3], 'cn:000027': [20.6, 21.7, 30.4, 24.8], 'cn:600486': [16.7, 17.0, 20.2, 22.1], 'cn:600298': [35.3, 27.6, 26.8, 27.9],
      'cn:601688': [10.7, 9.8, 17.6, 13.1], 'cn:002736': [14.3, 12.8, 13.2, 12.2], 'cn:002673': [65.2, 24.6, 26.3, 20.3], 'cn:601990': [45.2, 43.6, 32.0, 32.2],
      'cn:000538': [32.6, 23.7, 24.1, 23.2], 'cn:601607': [15.3, 17.2, 19.2, 22.2], 'cn:000786': [16.5, 11.3, 14.4, 15.3], 'cn:000425': [14.1, 14.4, 16.3, 20.8],
    },
    noOld: ['cn:601688', 'cn:002736', 'cn:002673', 'cn:601990', 'cn:000786'],
    cheap: [],
  },
  {
    name: '看着只差两成左右的二十家', rows: midRows, report: MID_REPORT, date: MID_REVIEW_DATE,
    // 百胜中国 2022 年利润太少，那年倍数不列
    yearEnd: {
      'us:ELV': [18.0, 14.2, 11.2, 11.6], 'us:HRL': [25.0, 19.9, 19.9, 17.3], 'hk:00003': [26.0, 18.9, 19.5, 21.8], 'adr:YUMC': [21.2, 20.7, 19.0],
      'hk:09987': [21.3, 20.7, 18.9], 'cn:600517': [25.58, 20.39, 20.38, 13.82], 'cn:000088': [26.39, 37.3, 21.69, 16.1], 'cn:600820': [6.74, 6.68, 8.67, 10.17],
      'cn:601808': [35.08, 24.07, 22.54, 17.24], 'cn:002568': [80.65, 33.17, 43.71, 37.85], 'cn:603345': [47.55, 22.47, 17.58, 21.24], 'cn:300957': [66.28, 46.72, 75.26, 47.11],
      'cn:600233': [18.29, 11.74, 12.72, 13.32], 'cn:603786': [61.49, 49.34, 33.98, 39.27], 'cn:600563': [36.9, 20.86, 26.13, 20.93], 'cn:688301': [64.4, 56.07, 31.18, 34.56],
      'cn:600875': [27.49, 17.7, 25.01, 26.31], 'cn:600535': [21.87, 21.61, 20.86, 28.45], 'cn:600998': [14.09, 13.98, 14.23, 14.77], 'cn:600511': [11.02, 10.32, 12.93, 11.01],
      'cn:000513': [16.16, 17.19, 17.5, 15.23],
    },
    noOld: ['cn:600517', 'cn:000088', 'cn:600820', 'cn:600233', 'cn:600875'],
    cheap: [],
  },
  {
    name: '旧估价看着不贵的四十家', rows: lateRows, report: LATE_REPORT, date: LATE_REVIEW_DATE,
    // 有几家 2022 年利润在最高处、倍数在最低处，那年不列
    yearEnd: {
      'us:QCOM': [17.2, 15, 14.2], 'us:HPE': [7.9, 7.9, 10.7, 12.4], 'us:TEL': [15.7, 20.8, 18.9, 26], 'us:NTAP': [11.4, 15.8, 18, 14.8],
      'us:KEY': [9.07, 12.52, 14.78, 13.76], 'us:FITB': [9.51, 9.55, 12.55, 12.86], 'us:GPN': [10.66, 12.19, 9.7, 6.33], 'us:EBAY': [10.09, 10.29, 12.69, 15.78],
      'us:ADI': [17.1, 19.7, 33.3, 34.8], 'us:NXPI': [15, 21.5, 21.4, 27.3], 'us:TXN': [24.1, 36.1, 31.8], 'us:TER': [37, 39.1, 48.9],
      'us:PODD': [230.0, 78.9, 80.6, 57.2], 'us:DXCM': [130.2, 81.6, 47.4, 31.8], 'us:ABT': [20.6, 24.8, 24.2, 24.3], 'us:SYK': [26.2, 28.3, 29.5, 25.8],
      'cn:002920': [56.38, 49.01, 31.41, 29.75], 'cn:603049': [12.06], 'cn:601233': [1.0, 1.03, 0.78, 1.08], 'cn:600988': [74.88, 26.91, 15.28, 19.41],
      'hk:00823': [18.75, 15.99, 12.51, 12.76], 'hk:00522': [40.93, 72.02, 64.54], 'hk:03888': [60.89, 27.26, 17.52], 'hk:00857': [4.58, 6.07, 8.53],
      'cn:601857': [6.9, 9.44, 11.78], 'cn:600276': [72.08, 69.67, 47.39, 53.33], 'cn:300015': [76.39, 42, 39.88, 32.6], 'cn:600196': [33.27, 28.68, 30.23],
      'cn:300832': [31.77, 39.71, 32.36, 28.27], 'cn:300124': [54.52, 41.51, 39.08, 41.19], 'cn:600406': [25.95, 25.8, 27.42, 22.62], 'cn:000001': [5.98, 5.44, 5.51],
      'cn:603816': [22.73, 16.15, 17.42, 15.51], 'us:ATO': [20.01, 19, 20.39, 22.47], 'us:LNT': [19.72, 18.19, 19.45, 20.19], 'us:AOS': [18.23, 21.64, 18.29, 17.37],
      'us:BRO': [21.88, 26.57, 18.71], 'us:DG': [23.1, 18, 14.8, 19.4], 'us:CL': [26.5, 24.7, 25.3, 21.4], 'us:LMT': [17.9, 16.3, 17.4, 17],
      'us:UNP': [18.3, 20.5, 19.8],
    },
    noOld: ['cn:600406'],
    cheap: [],
  },
  {
    name: 'AI 产业链里以前看过的十家', rows: aiRows, report: AI_REPORT, date: AI_REVIEW_DATE,
    // 每股盈利都扣员工股票费用；Datadog、CrowdStrike 用市值 ÷ 收入；CoreWeave、Nebius 上市短，只有一两个年底
    yearEnd: {
      'adr:ARM': [127, 286, 113], 'us:KLAC': [18.5, 23.9, 28.1, 38.5], 'us:CDNS': [46.5, 65.5, 62.9, 54.4], 'us:SNPS': [49.2, 65.7, 50.4, 56.0],
      'us:ANET': [35.3, 42.6, 57.2, 52.0], 'us:DDOG': [16.6, 21.2, 20.1, 15.3], 'ndx:CRWV': [8.3], 'ndx:NBIS': [72, 63],
      'us:PANW': [433, 118, 107, 93], 'us:CRWD': [12.1, 21.5, 22.5, 25.9],
    },
    cheap: [],
  },
  {
    name: 'AI 产业链里第一次建档的三家', rows: aiFirstRows, report: AI_REPORT, date: AI_REVIEW_DATE, first: true,
    // Anthropic 2026 年 11 月才上市，没有年底可比
    yearEnd: { 'adr:SNOW': [24.8, 25.0, 14.9, 17.1], 'adr:MDB': [11.5, 18.6, 9.1, 14.7], 'adr:ANT': [] },
    cheap: [],
  },
  {
    name: '旧估价看着便宜或快便宜的四十四家', rows: wideRows, report: WIDE_REPORT, date: WIDE_REVIEW_DATE,
    // 利润在最高处、倍数在最低处的那年不列；上市或分拆不满几年的只有一两年
    yearEnd: {
      'us:BMY': [9.1, 6.6, 7.5, 7.1], 'us:PFE': [7.6, 15.4, 8.5, 7.2], 'us:VRTX': [18.9, 24.1, 22.2, 24.1], 'us:INCY': [28.9, 17.8, 16.0, 14.5],
      'us:COIN': [32.8, 56.1], 'ndx:MSTR': [1.8, 2.05, 1.06], 'adr:SOFI': [1.33, 2.76, 3.45, 3.73], 'ndx:ALAB': [136.4],
      'us:MET': [10.3, 9.0, 10.1, 8.9], 'us:AIG': [12.4, 15.3, 14.7, 12.1], 'us:APO': [12.9, 15.1, 24.3, 19.0], 'us:BEN': [7.3, 11.5, 8.5, 10.8],
      'adr:BP': [7.4, 9.1, 12.1], 'adr:TTE': [7.2, 7.0, 9.5], 'adr:E': [6.4, 7.9, 10.8], 'adr:DEO': [22.1, 18.5, 17.7, 13.1],
      'us:CTVA': [], 'us:GPC': [20.8, 14.8, 14.3, 16.7], 'us:MDLZ': [22.6, 22.7, 17.8, 18.4], 'us:SOLV': [9.9, 13.0],
      'cn:001389': [31.5, 35.2], 'cn:001309': [46.6, 78.7], 'cn:688110': [70.2], 'cn:603929': [18.6, 19.1, 9.3, 23.2],
      'cn:600549': [22.4, 17.4, 20.1, 29.8], 'cn:000975': [29.8, 29.5, 19.3, 22.3], 'cn:002738': [12.8, 42.5, 136.8], 'cn:002466': [12.8, 253.1],
      'cn:002756': [22.7, 44.9], 'cn:000630': [12.0, 15.4, 14.7, 23.9], 'cn:000737': [14.8, 16.6, 24.9, 37.7], 'cn:600160': [18.0, 54.1, 34.2, 25.3],
      'cn:600378': [40.6, 34.3, 39.8, 28.8], 'cn:600873': [9.1, 10.6, 12.9], 'cn:000893': [12.5, 19.1, 21.0, 23.9], 'cn:300972': [56.1, 29.7],
      'cn:601991': [17.5, 10.2], 'cn:600886': [21.5, 15.3, 19.6, 14.4], 'cn:000301': [2.37, 1.79, 1.59, 2.11], 'hk:01171': [10.0, 9.5, 7.9, 8.3],
      'cn:600188': [15.8, 14.0, 13.5, 12.6], 'cn:600016': [0.3, 0.31, 0.33, 0.3], 'cn:601166': [0.55, 0.47, 0.52, 0.54], 'cn:601229': [0.42, 0.39, 0.55, 0.58],
      'cn:601577': [0.5, 0.46, 0.53, 0.55],
    },
    noOld: [],
    cheap: [],
  },
  {
    name: '粗算离便宜价最近的五十二家', rows: closeRows, report: CLOSE_REPORT, date: CLOSE_REVIEW_DATE,
    // 利润在最高处、倍数在最低处的那年不列，利润薄到倍数没意义的也不列；刚分拆上市的霍尼韦尔航空航天、按几块业务相加的莫德纳没有年底倍数
    yearEnd: {
      'ndx:FER': [37.3, 32.5, 31.0, 41.1], 'us:FFIV': [20.7, 21.1, 24.1, 19.8], 'us:HPQ': [9.2, 9.7, 7.1], 'us:MSI': [26.9, 28.5, 36.3, 27.3],
      'us:WSM': [13.6, 21.1, 20.2], 'us:BBY': [11.3, 12.3, 13.5, 10.4], 'us:DRI': [18.7, 20.5, 21.0, 19.3], 'us:DHI': [1.58, 2.24, 1.79, 1.75],
      'us:VEEV': [62.8, 65.5, 46.6, 38.1], 'us:IQV': [20.2, 22.7, 17.7, 18.9], 'us:NDAQ': [23.1, 20.6, 27.4, 27.9], 'ndx:TRI': [44.6, 41.7, 42.5, 33.6],
      'us:WAT': [28.5, 28.0, 31.3, 28.9], 'us:TMO': [23.7, 24.6, 23.8, 25.3], 'us:DHR': [30.5, 30.7, 29.3], 'us:RVTY': [17.6, 23.5, 22.8, 19.1],
      'us:HSIC': [14.9, 16.8, 15.1, 16.3], 'us:MCK': [15.7, 16.8, 19.7, 22.6], 'us:COR': [15.0, 17.1, 16.3, 21.1], 'us:ZBH': [18.5, 16.1, 13.2, 11.0],
      'us:ORLY': [25.2, 24.7, 29.2, 30.7], 'us:ULTA': [19.5, 18.8, 17.2, 23.6], 'us:HAS': [13.7, 13.9, 14.8], 'us:HONA': [],
      'us:TSN': [18.5, 14.2], 'us:MNST': [45.5, 36.9, 31.7, 37.2], 'us:KDP': [21.2, 18.6, 16.7, 13.7], 'us:SJM': [17.8, 12.7, 10.9, 10.7],
      'us:ILMN': [34.8, 32.1, 27.1], 'us:BDX': [22.4, 20.0, 17.3, 13.5], 'adr:UL': [18.3, 16.9, 18.4, 18.1], 'adr:SHEL': [11.0, 11.7, 10.4, 11.7],
      'hk:00291': [19.2, 16.1, 13.4], 'hk:06186': [12.4, 13.3, 15.1], 'hk:00001': [0.343, 0.295, 0.297, 0.36], 'hk:00101': [16.4, 11.8, 9.3, 13.2],
      'hk:00386': [10.4, 17.3], 'cn:600028': [16.9, 25.3], 'hk:01919': [0.57, 0.58, 0.81, 0.83], 'cn:601919': [0.83, 0.79, 1.05, 1.01],
      'hk:02319': [23.6, 15.6, 15.6, 13.3], 'adr:MELI': [88.8, 80.8, 51.1, 45.1], 'cn:600968': [13.86, 10.12, 11.41], 'cn:601958': [28.38, 16.03],
      'cn:600131': [23.21, 32.72, 32.28], 'cn:600578': [14.12], 'cn:002284': [40, 27.7], 'cn:000703': [14.5, 19.0, 14.3],
      'cn:603659': [24.4, 25.1, 32.0, 26.3], 'cn:600989': [13.8, 19.0, 19.2, 13.1], 'us:DASH': [2.75, 4.5, 6.73, 7.26], 'us:MAR': [22.3, 26.8, 29.7, 31.0],
      'us:MRNA': [], 'us:GEV': [135, 93],
    },
    noOld: ['cn:601919', 'us:DASH', 'us:MAR'],
    cheap: [],
  },
]

const pages = new Map<string, Company>()
const metric = (c: Company, label: string) => c.metrics.find(([k]) => k === label)?.[1] ?? ''
const gateOf = (s: HoldingStudy) => { const [low, base] = priceStudy(s).values; return (base + 2 * low) / 3 }
beforeAll(async () => {
  const read = async (file: string) => JSON.parse(readFileSync(`public/data/${file}`, 'utf8'))
  for (const market of ['us', 'hk', 'adr', 'cn', 'ndx'] as Market[]) {
    const codes = laterRows.filter(s => s.key.startsWith(`${market}:`)).map(s => s.key.split(':')[1])
    if (codes.length) for (const c of (await buildResolvedCompanies(market, read, codes)).values()) pages.set(`${market}:${c.code}`, c)
  }
}, 60_000)

it('每一批都在测试里', () => {
  expect(BATCHES.flatMap(b => b.rows.map(s => s.key))).toEqual(laterRows.map(s => s.key))
  expect(new Set(laterRows.map(s => s.key)).size).toBe(laterRows.length)
})

describe.each(BATCHES)('$name', ({ rows, report: path, date, yearEnd, peakYear = {}, noOld = [], first = false, cheap = [] }) => {
  const report = readFileSync('public/' + path, 'utf8')

  it('公司页换成新结论、新情景和新报告，旧结论留档；到没到便宜价和写的一致', () => {
    expect(rows.map(s => s.key)).toEqual(Object.keys(yearEnd))
    for (const study of rows) {
      const c = pages.get(study.key)!
      const [low, base, high] = priceStudy(study).values
      expect([c.headline, c.rating, c.auto], study.key).toEqual([study.headline, study.rating, false])
      expect(c.plainLead, study.key).toBeUndefined()
      expect(c.researchReport, study.key).toBe(`${path}#${study.key.replace(':', '-')}`)
      expect(researchDateOf(c.marketRefresh?.originalAsOf ?? c.asOf), study.key).toEqual({ date, basis: 'research' })
      expect(applyHoldingReview(c), study.key).toBe(c)
      if (first) {
        expect(study.change, study.key).toMatch(/^首次建档/)
        expect(c.metrics.some(([k]) => k.startsWith('上轮')), study.key).toBe(false)
      } else {
        const was = /评级(?:由|仍是)「([^」]+)」/.exec(study.change!)?.[1]
        expect(was, study.key).toBeTruthy()
        expect(metric(c, '上轮评级存档'), study.key).toContain(was)
      }
      const { price, priceDate } = c.marketRefresh!
      if (['2026-12-24', '2026-12-25'].includes(priceDate)) expect(price <= gateOf(study), study.key).toBe(cheap.includes(study.key))
      expect(studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, priceDate: '2026-12-23' } }, study, '2026-12-25')!.value, study.key).toMatchObject({ low, base, high })
      if (first) continue
      if (noOld.includes(study.key)) { expect(study.change, study.key).toMatch(/^原来(?:没有给情景价|只按整家公司估过市值)/); continue }
      const old = /^原情景 ([\d.,]+) \/ ([\d.,]+) \/ ([\d.,]+)/.exec(study.change!)!.slice(1).map(n => Number(n.replace(/,/g, '')))
      for (const n of old) expect(metric(c, '上轮情景假设存档').replace(/,/g, ''), `${study.key} ${n}`).toContain(String(n))
    }
  })

  it('标题、纪律里写的便宜价和情景算出来的一致，来源齐，报告里都有', () => {
    for (const study of rows) {
      for (const text of [study.headline, study.discipline.add]) {
        const said = Number(/到 ([\d.,]+) (?:美元|元|港元)(?:左右|附近)/.exec(text)![1].replace(/,/g, ''))
        expect(Math.abs(said / gateOf(study) - 1), `${study.key} ${said}`).toBeLessThan(0.02)
      }
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(3)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
      expect(report).toContain(study.headline)
    }
  })

  it('不靠市场重新喜欢它：基准倍数不高于过去几年年底的中间，悲观倍数低于每一年年底', () => {
    for (const study of rows) {
      const past = [...yearEnd[study.key]].sort((a, b) => a - b)
      if (!past.length) { expect(['adr:ANT', 'us:CTVA', 'us:HONA', 'us:MRNA']).toContain(study.key); continue }
      const mid = (past[Math.floor((past.length - 1) / 2)] + past[Math.ceil((past.length - 1) / 2)]) / 2
      const [bear, base] = study.model.cases.map(c => c.multiple)
      expect(base, study.key).toBeLessThanOrEqual(mid)
      expect(bear, study.key).toBeLessThan(past.filter(n => n !== peakYear[study.key])[0])
    }
  })
})
