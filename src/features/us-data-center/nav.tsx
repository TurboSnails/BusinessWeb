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
      { id: 'stock', label: '个股分析', hint: '多周期 K 线、新闻、场外成交、分析师评级、内部人交易与做空数据。', icon: icon(CandlestickChart), render: () => <StockLookup />, pageHead: true },
      {
        id: 'watchlist', label: '我的关注', hint: '关注的股票放在候选池：排序、写备注、云同步，每家一键进入估值、DCF 与网格。', icon: icon(ListChecks),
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
      { id: 'movers', label: '涨跌幅与异动', hint: '当日涨幅榜、跌幅榜、成交最活跃榜与成交量激增榜。', icon: icon(Activity), render: () => <MoversPanel /> },
      { id: 'volume-surge', label: '成交量激增与急速涨跌', hint: '收盘后扫描约 770 只美股：成交量达到 20 日均量 3 倍以上、单日涨跌 8% 以上、5 日涨跌 20% 以上。', icon: icon(Zap), render: () => <VolumeSurgePanel /> },
      { id: 'trending', label: '今日热门股', hint: 'Yahoo 热门代码与 Reddit 讨论最多的股票（ApeWisdom 统计），附当日涨跌。', icon: icon(TrendingUp), render: () => <TrendingPanel /> },
      { id: 'sectors', label: '板块追踪', hint: '行业与主题 ETF 的区间涨跌，看资金往哪边轮动。', icon: icon(Layers3), render: () => <SectorPanel /> },
      { id: 'ipo', label: '新股上市', hint: '近期与即将上市的美股新股日历。', icon: icon(Rocket), render: () => <IpoPanel /> },
    ],
  },
  {
    id: 'flow',
    label: '资金与期权',
    blurb: '交易结构的线索，适合有一定基础再看',
    advanced: true,
    items: [
      { id: 'options-flow', label: '期权成交异常', hint: '收盘后看标普 100 与纳指 100 成分股：哪些合约当天成交量远超持仓量；只看成交量，不能判断方向。', icon: icon(Flame), render: () => <OptionsActivityPanel /> },
      { id: 'short', label: '做空比例（每日）', hint: 'FINRA 每日卖空成交占比（场外报告部分），含做市商对冲，不等于空头持仓。', icon: icon(TrendingDown), render: () => <ShortVolumePanel /> },
      { id: 'darkpool', label: '暗池（周度）', hint: 'FINRA 暗池（ATS）周度成交与占比，延迟约 2–4 周，不是实时大单。', icon: icon(EyeOff), render: () => <DarkPoolPanel /> },
      { id: 'putcall', label: '看跌 / 看涨比（Put/Call）', hint: 'Cboe 全市场期权成交的看跌 / 看涨比与历史位置。', icon: icon(ChartNoAxesColumnIncreasing), render: () => <PutCallPanel /> },
    ],
  },
  {
    id: 'events',
    label: '公司事件',
    blurb: '高管买卖自家股票、分析师改评级',
    items: [
      {
        id: 'earnings', label: '财报预测', hint: '未来六周财报日、一致预期、近四季超预期幅度与「这次要验证什么」。', icon: icon(CalendarDays),
        render: () => <LinkPanel to="/earnings" title="打开财报前瞻" text="财报日历按周排列，附一致预期、过去四季超预期幅度与已公布结果；候选池里的公司会标出来。" />,
        pageHead: true,
      },
      { id: 'insider', label: '公司内部交易', hint: '全市场高管与大股东的买入、卖出申报，标出多人同时买入；申报后约 2 个工作日公开。', icon: icon(UserCheck), render: () => <InsiderPanel /> },
      { id: 'ratings', label: '分析师评级变动', hint: '本站公司库约 580 家美股最近 10 天的评级上调、下调与目标价变化。', icon: icon(ArrowUpDown), render: () => <RatingsPanel /> },
    ],
  },
  {
    id: 'news',
    label: '资讯与产业',
    blurb: '新闻、快讯和存储芯片价格',
    items: [
      { id: 'news', label: '美股新闻', hint: '大盘指数、宽基 ETF 与大市值龙头的相关新闻，每天更新 2 次，保留原文标题。', icon: icon(Newspaper), render: () => <UsNewsPanel /> },
      { id: 'flash', label: '全球快讯（7×24）', hint: '宏观、地缘、央行与公司要闻的滚动快讯，每 2 分钟自动刷新。', icon: icon(BellRing), render: () => <FlashNewsPanel /> },
      { id: 'memory', label: '存储芯片价格', hint: 'DRAM 与 NAND 现货价走势和 1 日 / 1 周 / 1 月涨跌，跟踪存储行业的价格周期。', icon: icon(Cpu), render: () => <MemoryPricePanel /> },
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
