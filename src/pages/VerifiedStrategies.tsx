import React, { useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { LeadText, Page, TableWrap } from '../components/ui'
import { PageTabs } from '../components/ui/PageTabs'
import TrioNav from '../features/combined-strategy/TrioNav'
import DailyRecheck from '../features/strategy-lab/DailyRecheck'
import DefensiveTiltStudy from '../features/strategy-lab/DefensiveTiltStudy'
import SectorRotationStudy from '../features/strategy-lab/SectorRotationStudy'
import StyleRotationStudy from '../features/strategy-lab/StyleRotationStudy'
import ManagedFuturesStudy from '../features/strategy-lab/ManagedFuturesStudy'
import StrategyOptimizeR2Study from '../features/strategy-lab/StrategyOptimizeR2Study'
import EtfRotationCnStudy from '../features/strategy-lab/EtfRotationCnStudy'
import CalendarCnStudy from '../features/strategy-lab/CalendarCnStudy'
import HkDividendStudy from '../features/strategy-lab/HkDividendStudy'
import ThreeMarketSizingStudy from '../features/strategy-lab/ThreeMarketSizingStudy'
import RefillShadowRecord from '../features/strategy-lab/RefillShadowRecord'
import { VERIFIED_OVERVIEW } from '../features/strategy-lab/verified-overview'
import '../styles/combined-strategy.css'
import '../styles/strategy-spec.css'
import '../styles/strategy-lab.css'
import '../styles/strategy-lab-tabs.css'
import '../styles/verified.css'

export const VERIFIED_LEAD =
  '预注册检验通过的策略放在这里。通过检验不等于写进仓位规则：下面每一项都没有加入综合策略。每个页签依次是：这是什么、优点与缺点（缺点就是没加入的理由）、建议、回测总览，最后是可展开的完整研究。文中「L-0xx」是本站研究登记簿的编号，同一编号在说明书、研究中、通过检验三页指同一次检验。'

export type VerifiedTab = 'sector' | 'tilt' | 'style' | 'mf' | 'refill' | 'etf-rotation' | 'calendar-cn' | 'hk-dividend' | 'three-market'

interface VerifiedItem {
  id: VerifiedTab
  label: string
  /** 研究页原来的锚点，用于旧链接跳转 */
  anchor: string
  Component: () => JSX.Element
  ledger: string
  /** 它解决什么（一览表用） */
  role: string
  /** 一、这是什么：给普通读者的做法说明 */
  explain: string
  /** 二、优点 */
  pros: string[]
  /** 二、缺点，也就是没有加入综合策略的理由 */
  reasons: string[]
  /** 三、建议 */
  adviceTag: string
  advice: string
  shadow: string
}

export const VERIFIED: VerifiedItem[] = [
  {
    id: 'sector',
    label: '板块轮动',
    anchor: 'lab-sector-rotation',
    Component: SectorRotationStudy,
    ledger: 'L-037',
    role: '股票部分买哪些板块',
    explain: '美股的股票部分不买大盘，而是每月持有过去一年涨得最好的 3 个板块（一共 11 个板块），月底重新排。它只决定「买什么」，不决定「买多少」：买多少仍按宏观攻守的档位。',
    pros: [
      '长历史有效：1927–2026 年扣成本后夏普 0.573，11 个板块等权 0.480，大盘 0.446；年化约高 2.7 个百分点。',
      '事先写定的六道门槛全过：随机挑时机对比显著、前后两半都更好、晚一个月执行也更好、用真实板块 ETF（2000–2026）也更好。',
      '按日线逐日重算原门槛，结论维持（L-040）。',
    ],
    reasons: [
      '2011 年以后按夏普已经跑不赢大盘：年化只多约 0.8 个百分点，但波动更大；用真实板块 ETF，同期比 SPY 年化还少约 1 个百分点。',
      '证据不独立：板块数据和以前的 49 行业动量研究（L-012）是同一批股票，2000 年以后的结果当时已经看过，真正没见过的只有接下来的影子记录。',
      '成本敏感、国内难以照做：每年换手约 2.7–3 倍，交易成本提到 0.3% 时 2000 年以后的超额归零；QDII 能买到的美股板块产品不全，申赎费、溢价和额度会吃掉大部分超额。',
      '综合策略只决定美股放多少，板块轮动是决定买什么；要加进去，得先另行预注册它和宏观攻守叠加后的效果，再由你决定。',
    ],
    adviceTag: '观察中',
    advice: '先看影子记录，不建议现在照做。2011 年以后的劣势和国内买不到的问题解决之前，股票部分继续买宽基；2027-12 用 9 只板块 SPDR 一年的读数复盘。',
    shadow: '2026-12 至 2027-11，9 只板块 SPDR 每月记录入选与收益，2027-12 复盘。',
  },
  {
    id: 'tilt',
    label: '防守倾斜',
    anchor: 'lab-defensive-tilt',
    Component: DefensiveTiltStudy,
    ledger: 'L-026',
    role: '让股票部分波动低一点',
    explain: '股票部分固定拿出 30% 放在波动最低的 10 个行业（如必需消费、医疗、公用事业），其余 70% 仍买大盘。不择时、不看行情，只是让股票部分的波动稍低一点。',
    pros: [
      '在规则没见过的 1934–1972 年检验通过（校正后 p 0.01）：夏普 0.684，同等波动的大盘 0.637。',
      '年化没有变低（11.67% 对大盘 11.45%），波动从 15.8% 降到 14.8%。',
      '换手很低，每年约 0.5 倍；规则简单，容易坚持。',
    ],
    reasons: [
      '同等波动下大跌时并没有少跌（合并跌幅比约 1.00），好处只是效率：波动低一点、夏普高一点，更像「更聪明地把上限调低一点」。',
      '2012 年以后优势基本消失；1997–2000 年曾连续三年落后大盘约 15%，坚持起来很难。',
      '研究用的是行业组合，还没验证可交易 ETF 能不能跟上研究口径，所以先做 ETF 影子记录。',
    ],
    adviceTag: '观察中',
    advice: '不必专门去做：好处只是效率略高，大跌时不会少跌。想用的话，等 2027-12 的 ETF 影子记录确认可交易产品跟得上研究口径再说。',
    shadow: '2026-12 至 2027-11，XLP、XLV、XLU 等权与 USMV 各占股票部分 30%，只看执行与研究口径是否一致，2027-12 复盘。',
  },
  {
    id: 'style',
    label: '风格轮动',
    anchor: 'lab-style-rotation',
    Component: StyleRotationStudy,
    ledger: 'L-042',
    role: '按风格（价值、动量等）挑强的',
    explain: '在价值、成长、动量、高盈利、保守投资、小盘等 10 条只做多的风格之间，每月按过去 12 个月的表现挑强的持有。R1 挑最强的 3 条；R2 每个因子在两条腿里挑强的一边。',
    pros: [
      '三个市场都更好：除美国外发达市场（主检验，以前从没用过的数据）R1 夏普 0.340，10 条等权 0.245；新兴市场、美国也为正。',
      '打开锁箱看 2023-11 至 2026-09 的新数据，R2 达到事先写定的确认门槛。',
      '回撤也略浅：海外 R1 最大回撤 −52.6%，大盘 −55.9%。',
    ],
    reasons: [
      '轮动本身没有多赚：看完结果后补算「一直持有价值、动量、高盈利、保守投资、小盘」，夏普和 R1 打平、比 R2 高，每年换手约 0.12 倍，R1 约 3.9 倍。好处主要来自风格溢价，不是按过去 12 个月挑。',
      '锁箱里的新数据（2023-11 至 2026-09）结论分裂：R2 达到确认门槛、R1 幅度不足；除美国发达市场和新兴市场轮动都比一直持有好，美国却明显更差。35 个月抽样误差很大，还不足以说明轮动比一直持有更好。',
      '2009–2019 年基本没有优势；风格溢价在文献发表后普遍打折。',
      '综合策略只决定美股放多少，风格轮动是决定买什么；国内能买到的海外风格 ETF 很少，QDII 的费用和溢价会吃掉大部分差别。',
    ],
    adviceTag: '观察中',
    advice: '如果想要这份风格溢价，「一直持有价值、动量、高盈利、保守投资、小盘」和轮动差不多好，换手只有约 1/30（这是事后补算，没有单独检验）。轮动本身等 2027-12 影子记录复盘；美国在锁箱期反而更差，暂不用于美股。',
    shadow: '2026-12 至 2027-11，美国（IVE、IVW、MTUM、QUAL、IJR、IVV）与海外（EFV、EFG、IMTM、IQLT、SCZ、EFA）两组 ETF 每月记录 R1、R2、一直持有正向腿与大盘，2027-12 复盘；当月读数同时显示在市场雷达的「风格雷达」。',
  },
  {
    id: 'mf',
    label: '管理期货卫星',
    anchor: 'lab-managed-futures',
    Component: ManagedFuturesStudy,
    ledger: 'L-055',
    role: '给加杠杆的配置加一份不相关收益',
    explain: '在「宏观攻守档位 × 1.3」的配置里，用剩下的额度放最多 15% 的管理期货（按趋势做多做空股、债、商品、外汇期货的基金），进攻档不放。目的是股票不好时多一个不相关的收益来源。',
    pros: [
      '1987–2026 年化 13.37%，「× 1.3」配置 12.24%，大盘 11.41%；每年多 1.12 个百分点（单侧 p < 0.001）。',
      '费率提到 3%/年、晚一个月执行、1929–1972 年粗代理，增量都仍为正。',
      '最大回撤只深 0.54 个百分点，在事先写定的 1 个百分点容差内。',
    ],
    reasons: [
      '你决定默认不借钱（2026-11-29）：C1 建立在「× 1.3」之上，偏进攻、中性档的卫星要借钱买，照做需要融资；不借钱的版本（E1：现行 v2.2 + 卫星）只是报告项，结论「部分成立」（3% 费率或晚一个月执行时年化低于大盘）。',
      '增量主要在原论文的样本期：1987–2009 年每年多 1.68 个百分点，2010 年以后只多 0.34 个百分点，而且 2010–2026 年 C1 年化（13.95%）仍低于一直持有大盘（14.39%）。',
      '最大回撤比 M13 深 0.54 个百分点（1987 年股灾时卫星也亏了一点），在事先写定的 1 个百分点容差内；如果要求「一点都不能更深」，结论只是「未证实」。',
      '它建立在「按收益目标 × 1.3」之上，而那套配置本身就是在同一批反复用过的数据上描述出来的，不是独立检验；这里只是历史通过，不是确认。',
      '真实产品差别很大：DBMF、KMLM、CTA 等实盘期间增量 +0.7 至 +1.2 个百分点，WTMF 约为 0；基金内部用期货，名义杠杆高于 1 倍，需要能融资的账户才能照做。',
    ],
    adviceTag: '不适用（要借钱）',
    advice: '按你「默认不借钱」的决定，这一项照原样用不上。不借钱的写法见「谷底回补 + 管理期货」页签：那里的管理期货只用现金部分。',
    shadow: '不建（按「证据不够强不建前推」的规则：2010 年以后增量只有约 0.34 个百分点）；要用的话，先另写 DBMF / KMLM 各半的前推预注册。',
  },
  {
    id: 'refill',
    label: '谷底回补 + 管理期货',
    anchor: 'lab-strategy-optimize-r2',
    Component: StrategyOptimizeR2Study,
    ledger: 'L-078',
    role: '补上谷底后第一年 + 现金放管理期货',
    explain: '宏观攻守档位不变，加两条：① 大跌后恐慌消退、指数重新站上十个月均线时，接下来 6 个月把现金补满到 100% 股票（期间跌回均线下就停）；② 平时的现金部分放最多 15% 管理期货。全程不借钱。',
    pros: [
      '1987–2026 年化 12.40%，现行 10.26%，一直持有标普 11.41%；最大回撤 −20.55%，和现行的 −20.06% 几乎一样，远浅于持有的 −50.31%。',
      '预注册的 8 道门槛全过：两半、晚一个月、成本翻倍、去掉最好一年 / 一段、随机时机对比（p 0.002），对「现行 + 管理期货」仍多 0.92 个百分点。',
      '补上了现行最弱的一段——谷底后第一年：2020 年现行 +31.2%，R2 +48.0%；2009 年现行 +22.5%，只做回补 +31.9%。',
    ],
    reasons: [
      '关键的一条规则是事后加的：「回补期间跌回十个月均线下就停止」是知道 2002 年假底之后才设计的；没有它，回撤会到 −33%（照字面回补满 6 个月）。历史上只有 2002 年这一次能检验它，下一次假底未必第一个月就跌回均线下。',
      '2010 年以后仍跑不赢一直持有标普：2010-01 至 2026-05 年化 12.80% 对 14.39%，全期「年化高于大盘」主要靠 1987–2009 年。',
      '余量小：最大回撤只比现行深 0.49 个百分点，离 1 个百分点的容差也只有约 0.5；晚一个月、成本翻倍时同样只有约 0.5。回补对「现行 + 管理期货」的增量前半段只有 0.22 个百分点。',
      '管理期货是模拟收益，证据不是新的：AQR 因子按规则缩放、扣 1.5%/年，证据来自 L-055（2010 年后增量约 0.34 个百分点）。实盘要用 DBMF、KMLM 等，费率和跟踪误差不同，基金内部有期货杠杆。',
      '数据都已看过：美国 1973–2026、恐慌消退信号（L-074）和管理期货都已反复使用，只能判「历史未证伪」，不是确认；1987、2020 年这类急跌仍然全吃。',
    ],
    adviceTag: '影子记录中',
    advice: '本页最值得跟踪的一项，2026-12 起已建前推影子记录（L-086），用 DBMF / KMLM 的实际收益代替模拟的管理期货。现在不改仓位，综合策略照旧；管理期货部分 2029-11 满 36 个月时判定，回补部分要等新的谷底触发满 3 段。',
    shadow: '2026-12 起每月初结算上个月：股票比例用上月末宏观攻守实际公布的档位，回补信号按研究原规则读标普日收盘，股票与持有用 SPY、管理期货用 DBMF / KMLM 各半、现金用 BIL，对比 R2、现行、现行 + 管理期货（不回补）与持有 SPY。判定事先写定（L-086 SPEC）：管理期货部分满 36 个月（2026-12 至 2029-11）时，「现行 + 管理期货」年化高于现行、回撤不深超过 1 个百分点、夏普不低于现行才算前推确认；回补部分满 3 段才判，任何一段 R2 比不回补少赚 5% 以上立即判不成立，不满 3 段最迟 2036-11-30 描述一次。2027-12、2028-12 只描述不判定。期内很可能一次回补都不触发，那时只能检验管理期货部分。',
  },
  {
    id: 'etf-rotation',
    label: 'A 股 ETF 动量轮动',
    anchor: 'lab-etf-rotation-cn',
    Component: EtfRotationCnStudy,
    ledger: 'L-092',
    role: '人民币资金在 A 股、纳指、黄金、国债之间挑最强',
    explain: '国内社区最流行的写法：在沪深 300、创业板、纳指、黄金四只 ETF 里，每天收盘看过去 25 个交易日谁涨得最稳最快（走势斜率 × 拟合度），第二天收盘全仓换到最强的那一只；四只都在走弱就换成国债。一次只持一只，平均每年换 17 次。',
    pros: [
      '2006–2026 年化 25.70%、最大回撤 −38.34%，持有沪深 300 只有 9.03% / −72.04%，五只等权 11.12% / −44.84%；事先写定的进攻型门槛与稳健性全部通过。',
      '不是偶然：再晚一天换仓 21.82%、成本翻倍 21.47%，随机挪动换仓时点 p 0.0002；去掉纳指或黄金、只在两只 A 股指数间轮动仍远高于持有（但那仍是在同一个事后挑过的池子里删资产；换成事先写定的池子就不成立，见 L-099）。',
      '近期仍有效：2015 年起 24.12% 对持有 3.49%，2020 年起 21.29% 对 2.32%；换成真实 ETF 价格（2013-09 起）25.16% / −28.16%。',
    ],
    reasons: [
      '资产池是社区事后挑的：大家选这四只，正是因为它们过去轮流走出过大行情；数据也都被站内其他研究看过，只能判「历史未证伪」，不是样本外确认。',
      '换池复核没通过（L-099）：同一规则一个参数不改，换到美国 SPY / QQQ / EFA / GLD 上年化 7.70%，不如一直持有 SPY 的 10.72%；换到按「每类上市最早」机械选出的 A 股池（上证 50 / 恒生 / 黄金）上 9.71%，只比持有沪深 300 多 0.7 个百分点，2015 年起反而落后。把 21 只人民币资产的全部 5,985 种 4 只组合都跑一遍，这四只排第 1；2015 年起多数组合连自己池子的等权都跑不赢。也就是说，25.7% 主要来自池子挑得好，不是规则本身在别处也灵。',
      '和综合策略不是一回事：综合策略只决定美股放多少，这是人民币资金的跨资产轮动，口径不同，不能直接拼进去。',
      '很激进，也不是年年赢：单只全仓、年化波动约 24%，最大回撤 −38% 比综合策略深得多；2009 年只涨 14.6%（沪深 300 涨 98.6%），2024 年只涨 1.6%（持有 18.2%），2026 年至今 −11.5%。',
      '纳指 ETF 溢价是真实风险：513100 在 2025 年几乎全年、2026 年大部分时间暂停申购，2026 年平均溢价 9.4%、最高 25%；回测里真实 ETF 版本有一部分收益来自溢价扩大，以后可能亏回去。',
      '优势在缩小：2023 年起对五只等权只领先约 4 个百分点；文献更看好的 12 个月动量版本时点检验不显著，与「A 股短期反转」的学术结论相反，原因还说不清。',
    ],
    adviceTag: '换池不成立，预期大幅打折',
    advice: 'L-099 发现换成事先写定的资产池后这条规则不再成立，原池在所有 5,985 种组合里排第一，属于典型的事后挑选；我收回「建前推记录」的建议，不建议照做。它的历史判定（预注册门槛全过）不改，留在本页供参考；若仍想试，只拿很小一部分 A 股仓位，并避开纳指 ETF 溢价高的时候。',
    shadow: '不建（换池复核不成立，见研究中「ETF 动量轮动换一组资产还灵吗」L-099）。',
  },
  {
    id: 'calendar-cn',
    label: 'A 股五月卖出',
    anchor: 'lab-calendar-cn',
    Component: CalendarCnStudy,
    ledger: 'L-096',
    role: '每年夏半年 A 股只拿一半',
    explain: '每年 5 月第一个交易日把沪深 300 减到一半，11 月第一个交易日补回满仓，其余时间不动。来自「五月卖出、万圣节买入」的季节性文献（Bouman & Jacobsen 2002 等），月份是事先按文献定的，不是看了 A 股各月收益再挑的。',
    pros: [
      '2005–2026 最大回撤从持有的 −72.04% 降到 −55.24%，年化反而略高（9.76% 对 8.62%），也胜过同平均仓位一直拿 75%（7.78%）；事先写定的防守型门槛与 R1–R6 全部通过。',
      '换到中证 500、中证 1000 上也全部通过（只报告）；1991–2004 年的上证综指上同样回撤更浅（−60.3% 对 −78.3%）。',
      '规则最简单：一年只动两次，几乎没有成本。',
      '跨市场旁证（L-104）：同一写法在 20 个本站没用过的市场（2001–2026，全部在原论文发表之后）里 19 个成立，随便换 6 个月平均只有 2 个市场做到——「夏半年股票几乎不赚钱」不是 A 股独有的巧合；但各市场同样主要靠 2008 年这类全球夏季下跌，2020 年起也在变弱。',
    ],
    reasons: [
      '证据偏弱：好处主要来自 2008 年下半年和 2015 年股灾恰好落在夏天；冬夏平均收益差的 t 值只有 1.46，2015 年起只有 0.70。',
      '随机性检验刚好过线：924 种「任选 6 个月半仓」里排第 73，p 0.079（门槛 0.10）。',
      '近期收益已不占优：2020 年起年化 1.97% 对持有 2.31%，只剩回撤浅（−33.0% 对 −41.6%）。',
      '和综合策略不是一回事：综合策略只管美股；美国同类规则（L-079）叠加到现行档位上不通过。',
      '数据都被看过，只能判「历史未证伪」；季节性在文献发表后普遍减弱。',
    ],
    adviceTag: '证据偏弱，只观察',
    advice: '不建议专门照做。若你本来就持有 A 股宽基、又想少受夏季大跌的罪，可以把它当作一个低成本的减仓日历参考；是否建前推记录由你决定，我倾向于先不建（一年只有一次夏季，前推要十年以上才有说服力）。',
    shadow: '不建（证据偏弱、一年只有一个样本）；要建需另写前推预注册。',
  },
  {
    id: 'hk-dividend',
    label: '港股高股息',
    anchor: 'lab-hk-dividend',
    Component: HkDividendStudy,
    ledger: 'L-098',
    role: '港股部分买高股息指数而不是恒指',
    explain: '港股部分不买恒生指数，改为一直持有高股息指数（中证港股通高股息，或能直接买到的 3110 恒生高股息率 ETF），分红再投入。不择时、不换仓，只换「买什么」。',
    pros: [
      '中证港股通高股息（含息、每年扣 0.60%）2014-12 至 2026-10 年化 11.23%、回撤 −39.62%，恒指含息 3.12% / −47.46%；事先写定的进攻型门槛与 R1–R6 全部通过（自助法校正后 p 0.009）。',
      '能直接买到的 3110 实盘也成立：2014-05 至 2026-10 年化 8.50%、回撤 −33.05%，盈富 2800 3.94% / −47.12%；这段全部在指数发布之后，是真实的样本外。',
      '近期仍有效：2015 年起每年多 7.73（指数）/ 4.71（ETF）个百分点；2020–2022 恒指跌 22.9% 时高股息只跌 7%。',
    ],
    reasons: [
      '超额很集中：主要来自 2021–2023 年恒指里科技、内房暴跌那几年；3110 在 2014–2020 年只比盈富多 0.09 个百分点，几乎打平。',
      '不是防守资产：2008 年高股息（价格口径）也跌了五成；2020、2025 年科技领涨时明显跑输恒指。',
      '方向是公开常识：「港股高股息」近几年人人都在说，冻结预注册前也看过指数的起止点位，只能判「历史未证伪」。',
      '集中在银行、能源、电信等少数行业，政策和利率变化会让它整体失效。',
      '综合策略只管美股，港股不在综合策略里；这是「港股部分买什么」的选择，不改任何仓位规则。',
    ],
    adviceTag: '观察中',
    advice: '如果你本来就配港股，长期持有高股息 ETF 代替恒指 ETF 是证据较好的选择，但别指望它防跌；超额主要来自过去三年，未来不一定重复。是否建前推记录由你决定；它是一直持有、不择时，直接看 3110 对 2800 的实盘走势就够，我倾向于不另建。',
    shadow: '不建（一直持有、不择时，实盘 ETF 走势本身就是前推）；2027-12 复盘时看 3110 对 2800 的差。',
  },
  {
    id: 'three-market',
    label: '三地分仓位',
    anchor: 'lab-three-market-sizing',
    Component: ThreeMarketSizingStudy,
    ledger: 'L-117',
    role: 'A 股、港股各拿几成',
    explain: '组合里美股、A 股、港股按 43 / 36 / 21 分。每月末给 A 股、港股各数四张票：PE 在近 10 年里是否偏贵（分位 80% 以上）、价格是否跌破 10 个月均线、短端利率 3 个月是否急升 1 个百分点以上、美国宏观攻守是否偏防守。有利几张就拿几成（0 到 100%，每档 25%），其余放人民币现金；美股部分不受影响。',
    pros: [
      '2007-04 至 2026-10 三地组合年化 6.81%、最大回撤 −45.25%，固定比例 6.64% / −58.20%；事先写定的防守型门槛与 R1–R6 全部通过，时点打乱后明显变差（校正后 p 0.056）。',
      '和现行美股宏观攻守合在一起（最接近实际做法）：组合回撤 −30.4% 对 −48.2%，年化 6.59% 对 6.50%。',
      '股票只占 35%、其余国债时，回撤 −13.3% 对 −20.3%。',
    ],
    reasons: [
      '余量很薄：只比「一直只拿平均仓位（约八成）」多赚 0.14 个百分点；好处大半来自 2008 年三地同步暴跌，去掉那一段只少亏约 3 个百分点。',
      '近期是少亏也少赚：2020 年起年化少 0.68、2023 年起少 1.57 个百分点；A 股、港股反弹时常只拿五到七成。',
      '四张票里真正起作用的是趋势和美国宏观，估值、资金面单独几乎没用（事后看到，不能据此改规则）；港股单用趋势此前已检验不胜固定仓位（L-083）。',
      '综合策略只管美股；这是「A 股、港股拿几成」的新规则，数据都被看过，只能判「历史未证伪」。',
      '多重检验：12 月若还有别的跨市场确认检验，合并校正可能让时点检验不过。',
    ],
    adviceTag: '观察中',
    advice: '可以把它当作 A 股、港股仓位的参考读数（例如四张票里三张以上不利时少拿一些），但不要指望它多赚。月度前推已建；满 36 个月再看组合回撤与年化，前推期间不换写法。',
    shadow: '2026-12 起每月末冻结 A 股、港股四张票与比例及下一收益月目标权重（public/data/three-market-votes.json）；36 个信号月（至 2029-11）对应收益到 2029-12，最早 2030-01 判定（不确定则满 60 个月约 2031-12 终判）：三地组合回撤是否浅于固定 43/36/21、年化差 ≥ −1 个百分点；收益按 SPEC §2 引擎。前推期间不换写法。最新读数见策略监控「三地分仓位前推」。',
  },
]

const isTab = (v: string | null): v is VerifiedTab => VERIFIED.some(x => x.id === v)

function Overview({ item }: { item: VerifiedItem }): JSX.Element {
  const o = VERIFIED_OVERVIEW[item.id]()
  return (
    <section className="ss-section vf-step" aria-labelledby="verified-overview-title" data-testid="verified-overview">
      <h2 id="verified-overview-title"><span className="vf-step__no">4</span>回测总览</h2>
      <p className="vf-muted">{o.window}</p>
      <TableWrap label={`${item.label}回测总览`}>
        <table className="cs-table vf-table">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
            </tr>
          </thead>
          <tbody>
            {o.rows.map(r => (
              <tr key={r.label} className={r.self ? 'vf-self' : undefined}>
                <th scope="row">{r.label}</th>
                <td className="num">{r.cagr}</td>
                <td className="num">{r.mdd}</td>
                <td className="num">{r.sharpe}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">{o.note}</p>
    </section>
  )
}

export default function VerifiedStrategies(): JSX.Element {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const paramTab = params.get('tab')
  const tab: VerifiedTab = isTab(paramTab) ? paramTab : 'sector'
  const item = VERIFIED.find(x => x.id === tab) ?? VERIFIED[0]
  // 详情默认收起；带锚点进来（页内链接）时展开，方便定位
  const [openTab, setOpenTab] = useState<VerifiedTab | null>(location.hash ? tab : null)
  const detailsOpen = openTab === tab

  // 切页签新增历史条目（返回键回到上一个页签），并回到页首；挂载与返回时的滚动交给 ScrollManager
  const selectTab = (next: VerifiedTab): void => {
    if (next === tab) return
    navigate({ search: next === 'sector' ? '' : `?tab=${next}` })
    window.scrollTo?.({ top: 0 })
  }

  return (
    <Page className="cs-page ss-page lab-page vf-page">
      <header className="page-head cs-head">
        <h1>通过检验</h1>
        <LeadText className="cs-head__lead" data-testid="verified-lead">{VERIFIED_LEAD}</LeadText>
        <TrioNav />
      </header>

      <section className="vf-glance" aria-labelledby="verified-glance-title" data-testid="verified-glance">
        <h2 id="verified-glance-title" className="vf-glance__title">{VERIFIED.length} 项一览</h2>
        <TableWrap label="通过检验的策略一览">
          <table className="cs-table vf-table">
            <thead>
              <tr><th scope="col">策略</th><th scope="col">解决什么</th><th scope="col">建议</th></tr>
            </thead>
            <tbody>
              {VERIFIED.map(x => (
                <tr key={x.id} className={x.id === tab ? 'vf-self' : undefined}>
                  <th scope="row">
                    <button type="button" className="vf-link" aria-current={x.id === tab ? 'true' : undefined} onClick={() => selectTab(x.id)}>{x.label}</button>
                    <span className="vf-muted"> {x.ledger}</span>
                  </th>
                  <td>{x.role}</td>
                  <td><span className={`vf-tag vf-tag--${x.id === 'refill' ? 'go' : x.id === 'mf' || x.id === 'etf-rotation' ? 'no' : 'wait'}`}>{x.adviceTag}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </section>

      <PageTabs<VerifiedTab>
        label="通过检验的策略"
        value={tab}
        onChange={selectTab}
        items={VERIFIED.map(x => ({ id: x.id, label: x.label }))}
      />

      <div className="ss-body lab-panel" role="tabpanel" aria-label={item.label} data-testid={`verified-panel-${tab}`}>
        <section className="ss-section vf-step" aria-labelledby="verified-explain-title" data-testid="verified-explain">
          <h2 id="verified-explain-title"><span className="vf-step__no">1</span>这是什么</h2>
          <p className="ss-p">{item.explain}</p>
          <p className="vf-muted">登记编号 {item.ledger} · 解决：{item.role}</p>
        </section>

        <section className="ss-section vf-step" aria-labelledby="verified-pc-title">
          <h2 id="verified-pc-title"><span className="vf-step__no">2</span>优点与缺点</h2>
          <div className="vf-pc">
            <div className="vf-pc__col vf-pc__col--pro" data-testid="verified-pros">
              <h3>优点</h3>
              <ul className="ss-list">{item.pros.map(r => <li key={r}>{r}</li>)}</ul>
            </div>
            <div className="vf-pc__col vf-pc__col--con" data-testid="verified-why">
              <h3>缺点，也是没有加入综合策略的原因</h3>
              <ul className="ss-list">{item.reasons.map(r => <li key={r}>{r}</li>)}</ul>
            </div>
          </div>
        </section>

        <section className="ss-section vf-step" aria-labelledby="verified-advice-title" data-testid="verified-advice">
          <h2 id="verified-advice-title"><span className="vf-step__no">3</span>建议</h2>
          <div className="vf-advice">
            <p className="vf-advice__head"><span className={`vf-tag vf-tag--${item.id === 'refill' ? 'go' : item.id === 'mf' || item.id === 'etf-rotation' ? 'no' : 'wait'}`}>{item.adviceTag}</span></p>
            <p className="ss-p">{item.advice}</p>
            <p className="ss-p"><strong>影子记录：</strong>{item.shadow}</p>
            {item.id === 'refill' && <RefillShadowRecord />}
            <p className="vf-muted">现行仓位仍只按宏观攻守的档位定，股票部分仍买宽基。</p>
          </div>
        </section>

        <Overview item={item} />

        <details className="vf-details" open={detailsOpen} data-testid="verified-details"
          onToggle={e => { const open = (e.currentTarget as HTMLDetailsElement).open; setOpenTab(open ? tab : null) }}>
          <summary>
            <span className="vf-step__no">5</span>
            <span className="vf-details__title">完整研究与各项检验</span>
            <span className="vf-muted">{detailsOpen ? '收起' : '展开：每道门槛、分段、危机表与原始说明'}</span>
          </summary>
          <div className="vf-details__body">
            {(item.id === 'sector' || item.id === 'tilt') && <DailyRecheck tab={item.id} />}
            <item.Component />
          </div>
        </details>
      </div>

      <footer className="cs-footer" role="note">
        <p>
          每项都先写预注册、再计算，并有独立第二实现核对；没通过或结论不确定的研究见 <Link to="/invest/strategy-lab">研究中</Link>，现行规则见 <Link to="/invest/strategy/spec">策略说明书</Link>；多市场因子挖掘见 <Link to="/invest/factor-lab">因子实验室</Link>。
        </p>
        <p>历史统计，不构成买卖建议。</p>
      </footer>
    </Page>
  )
}
