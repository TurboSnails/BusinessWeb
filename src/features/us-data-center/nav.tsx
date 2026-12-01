import { USDC_PANELS } from './nav.data'
import React, { lazy } from 'react'
import {
  Activity,
  ArrowUpDown,
  CalendarDays,
  CandlestickChart,
  ChartNoAxesColumnIncreasing,
  Cpu,
  EyeOff,
  Flame,
  Layers3,
  BellRing,
  Newspaper,
  ListChecks,
  Rocket,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Zap,
} from 'lucide-react'
import IpoPanel from './IpoPanel'
import MoversPanel from './MoversPanel'
import PutCallPanel from './PutCallPanel'
import SectorPanel from './SectorPanel'
import LinkPanel from './LinkPanel'

const VolumeSurgePanel = lazy(() => import('./VolumeSurgePanel'))
const OptionsActivityPanel = lazy(() => import('./OptionsActivityPanel'))
const InsiderPanel = lazy(() => import('./InsiderPanel'))
const RatingsPanel = lazy(() => import('./RatingsPanel'))
const TrendingPanel = lazy(() => import('./TrendingPanel'))
const UsNewsPanel = lazy(() => import('./UsNewsPanel'))
const FlashNewsPanel = lazy(() => import('./FlashNewsPanel'))
const MemoryPricePanel = lazy(() => import('./MemoryPricePanel'))
const ShortVolumePanel = lazy(() => import('./ShortVolumePanel'))
const DarkPoolPanel = lazy(() => import('./DarkPoolPanel'))

const StockLookup = lazy(() => import('../stock-lookup/StockLookup'))

export interface UsdcItem {
  id: string
  label: string
  /** 一句话说明，显示在内容区标题下 */
  hint: string
  icon: JSX.Element
  render: () => JSX.Element
  /** 内容自身没有标题（个股查询、站内入口）时，由页面显示标题与说明 */
  pageHead?: boolean
}

export interface UsdcGroup {
  id: string
  label: string
  /** 一句话告诉新手这一组看什么 */
  blurb: string
  /** 进阶内容：需要一点期权、交易结构知识 */
  advanced?: boolean
  items: UsdcItem[]
}

const icon = (C: typeof Activity): JSX.Element => <C size={16} aria-hidden="true" />

/**
 * 美股数据中心的左侧功能清单。新功能先在这里登记一项：id 写进地址 ?tab=，
 * 旧页签 id（movers / ipo / sectors / putcall）保持不变，旧链接照常可用。
 */
export const USDC_GROUPS: UsdcGroup[] = [
  {
    id: 'stock',
    label: '个股',
    blurb: '查一只股票的行情、新闻和公司数据',
    items: [
      { ...USDC_PANELS['stock'], icon: icon(CandlestickChart), render: () => <StockLookup />, pageHead: true },
      {
        ...USDC_PANELS['watchlist'], icon: icon(ListChecks),
        render: () => <LinkPanel to="/candidates" title="打开候选池" text="候选池就是本站的关注列表：可以写买入条件、等待价格和证伪事件，并从这里进入估值与 DCF。" />,
        pageHead: true,
      },
    ],
  },
  {
    id: 'market',
    label: '行情',
    blurb: '今天谁在大涨大跌、哪个行业强',
    items: [
      { ...USDC_PANELS['movers'], icon: icon(Activity), render: () => <MoversPanel /> },
      { ...USDC_PANELS['volume-surge'], icon: icon(Zap), render: () => <VolumeSurgePanel /> },
      { ...USDC_PANELS['trending'], icon: icon(TrendingUp), render: () => <TrendingPanel /> },
      { ...USDC_PANELS['sectors'], icon: icon(Layers3), render: () => <SectorPanel /> },
      { ...USDC_PANELS['ipo'], icon: icon(Rocket), render: () => <IpoPanel /> },
    ],
  },
  {
    id: 'flow',
    label: '资金与期权',
    blurb: '交易结构的线索，适合有一定基础再看',
    advanced: true,
    items: [
      { ...USDC_PANELS['options-flow'], icon: icon(Flame), render: () => <OptionsActivityPanel /> },
      { ...USDC_PANELS['short'], icon: icon(TrendingDown), render: () => <ShortVolumePanel /> },
      { ...USDC_PANELS['darkpool'], icon: icon(EyeOff), render: () => <DarkPoolPanel /> },
      { ...USDC_PANELS['putcall'], icon: icon(ChartNoAxesColumnIncreasing), render: () => <PutCallPanel /> },
    ],
  },
  {
    id: 'events',
    label: '公司事件',
    blurb: '高管买卖自家股票、分析师改评级',
    items: [
      {
        ...USDC_PANELS['earnings'], icon: icon(CalendarDays),
        render: () => <LinkPanel to="/earnings" title="打开财报前瞻" text="财报日历按周排列，附一致预期、过去四季超预期幅度与已公布结果；候选池里的公司会标出来。" />,
        pageHead: true,
      },
      { ...USDC_PANELS['insider'], icon: icon(UserCheck), render: () => <InsiderPanel /> },
      { ...USDC_PANELS['ratings'], icon: icon(ArrowUpDown), render: () => <RatingsPanel /> },
    ],
  },
  {
    id: 'news',
    label: '资讯与产业',
    blurb: '新闻、快讯和存储芯片价格',
    items: [
      { ...USDC_PANELS['news'], icon: icon(Newspaper), render: () => <UsNewsPanel /> },
      { ...USDC_PANELS['flash'], icon: icon(BellRing), render: () => <FlashNewsPanel /> },
      { ...USDC_PANELS['memory'], icon: icon(Cpu), render: () => <MemoryPricePanel /> },
    ],
  },
]

export const USDC_ITEMS: UsdcItem[] = USDC_GROUPS.flatMap(g => g.items)
export const USDC_DEFAULT = 'movers'

/** 页头「新手先看」：三个最直接的入口，按读者想做的事描述 */
export const USDC_STARTERS: { id: string; question: string }[] = [
  { id: 'movers', question: '今天谁涨得最多、跌得最多？' },
  { id: 'sectors', question: '最近哪个行业更强？' },
  { id: 'stock', question: '想查一只股票' },
]
