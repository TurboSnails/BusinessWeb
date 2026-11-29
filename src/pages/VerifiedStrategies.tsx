import React from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { LeadText, Page } from '../components/ui'
import { PageTabs } from '../components/ui/PageTabs'
import TrioNav from '../features/combined-strategy/TrioNav'
import DailyRecheck from '../features/strategy-lab/DailyRecheck'
import DefensiveTiltStudy from '../features/strategy-lab/DefensiveTiltStudy'
import SectorRotationStudy from '../features/strategy-lab/SectorRotationStudy'
import StyleRotationStudy from '../features/strategy-lab/StyleRotationStudy'
import ManagedFuturesStudy from '../features/strategy-lab/ManagedFuturesStudy'
import StrategyOptimizeR2Study from '../features/strategy-lab/StrategyOptimizeR2Study'
import '../styles/combined-strategy.css'
import '../styles/strategy-spec.css'
import '../styles/strategy-lab.css'
import '../styles/strategy-lab-tabs.css'

export const VERIFIED_LEAD =
  '预注册检验通过的策略放在这里。通过检验不等于写进仓位规则：下面每一项都没有加入综合策略，理由逐条写在各页签开头；前三项在做影子记录，期满后再决定。文中「L-0xx」是本站研究登记簿的编号，同一编号在说明书、研究中、通过检验三页指同一次检验。'

export type VerifiedTab = 'sector' | 'tilt' | 'style' | 'mf' | 'refill'

interface VerifiedItem {
  id: VerifiedTab
  label: string
  /** 研究页原来的锚点，用于旧链接跳转 */
  anchor: string
  Component: () => JSX.Element
  reasons: string[]
  shadow: string
}

export const VERIFIED: VerifiedItem[] = [
  {
    id: 'sector',
    label: '板块轮动',
    anchor: 'lab-sector-rotation',
    Component: SectorRotationStudy,
    reasons: [
      '2011 年以后按夏普已经跑不赢大盘：年化只多约 0.8 个百分点，但波动更大；用真实板块 ETF，同期比 SPY 年化还少约 1 个百分点。',
      '证据不独立：板块数据和以前的 49 行业动量研究（L-012）是同一批股票，2000 年以后的结果当时已经看过，真正没见过的只有接下来的影子记录。',
      '成本敏感、国内难以照做：每年换手约 2.7–3 倍，交易成本提到 0.3% 时 2000 年以后的超额归零；QDII 能买到的美股板块产品不全，申赎费、溢价和额度会吃掉大部分超额。',
      '综合策略只决定美股放多少，板块轮动是决定买什么；要加进去，得先另行预注册它和宏观攻守叠加后的效果，再由你决定。',
    ],
    shadow: '2026-12 至 2027-11，9 只板块 SPDR 每月记录入选与收益，2027-12 复盘。',
  },
  {
    id: 'tilt',
    label: '防守倾斜',
    anchor: 'lab-defensive-tilt',
    Component: DefensiveTiltStudy,
    reasons: [
      '同等波动下大跌时并没有少跌（合并跌幅比约 1.00），好处只是效率：波动低一点、夏普高一点，更像「更聪明地把上限调低一点」。',
      '2012 年以后优势基本消失；1997–2000 年曾连续三年落后大盘约 15%，坚持起来很难。',
      '研究用的是行业组合，还没验证可交易 ETF 能不能跟上研究口径，所以先做 ETF 影子记录。',
    ],
    shadow: '2026-12 至 2027-11，XLP、XLV、XLU 等权与 USMV 各占股票部分 30%，只看执行与研究口径是否一致，2027-12 复盘。',
  },
  {
    id: 'style',
    label: '风格轮动',
    anchor: 'lab-style-rotation',
    Component: StyleRotationStudy,
    reasons: [
      '轮动本身没有多赚：看完结果后补算「一直持有价值、动量、高盈利、保守投资、小盘」，夏普和 R1 打平、比 R2 高，每年换手约 0.12 倍，R1 约 3.9 倍。好处主要来自风格溢价，不是按过去 12 个月挑。',
      '锁箱里的新数据（2023-11 至 2026-09）结论分裂：R2 达到确认门槛、R1 幅度不足；除美国发达市场和新兴市场轮动都比一直持有好，美国却明显更差。35 个月抽样误差很大，还不足以说明轮动比一直持有更好。',
      '2009–2019 年基本没有优势；风格溢价在文献发表后普遍打折。',
      '综合策略只决定美股放多少，风格轮动是决定买什么；国内能买到的海外风格 ETF 很少，QDII 的费用和溢价会吃掉大部分差别。',
    ],
    shadow: '2026-12 至 2027-11，美国（IVE、IVW、MTUM、QUAL、IJR、IVV）与海外（EFV、EFG、IMTM、IQLT、SCZ、EFA）两组 ETF 每月记录 R1、R2、一直持有正向腿与大盘，2027-12 复盘；当月读数同时显示在市场雷达的「风格雷达」。',
  },
  {
    id: 'mf',
    label: '管理期货卫星',
    anchor: 'lab-managed-futures',
    Component: ManagedFuturesStudy,
    reasons: [
      '你决定默认不借钱（2026-11-29）：C1 建立在「× 1.3」之上，偏进攻、中性档的卫星要借钱买，照做需要融资；不借钱的版本（E1：现行 v2.2 + 卫星）只是报告项，结论「部分成立」（3% 费率或晚一个月执行时年化低于大盘）。',
      '增量主要在原论文的样本期：1987–2009 年每年多 1.68 个百分点，2010 年以后只多 0.34 个百分点，而且 2010–2026 年 C1 年化（13.95%）仍低于一直持有大盘（14.39%）。',
      '最大回撤比 M13 深 0.54 个百分点（1987 年股灾时卫星也亏了一点），在事先写定的 1 个百分点容差内；如果要求「一点都不能更深」，结论只是「未证实」。',
      '它建立在「按收益目标 × 1.3」之上，而那套配置本身就是在同一批反复用过的数据上描述出来的，不是独立检验；这里只是历史通过，不是确认。',
      '真实产品差别很大：DBMF、KMLM、CTA 等实盘期间增量 +0.7 至 +1.2 个百分点，WTMF 约为 0；基金内部用期货，名义杠杆高于 1 倍，需要能融资的账户才能照做。',
    ],
    shadow: '不建（按「证据不够强不建前推」的规则：2010 年以后增量只有约 0.34 个百分点）；要用的话，先另写 DBMF / KMLM 各半的前推预注册。',
  },
  {
    id: 'refill',
    label: '谷底回补 + 管理期货',
    anchor: 'lab-strategy-optimize-r2',
    Component: StrategyOptimizeR2Study,
    reasons: [
      '关键的一条规则是事后加的：「回补期间跌回十个月均线下就停止」是知道 2002 年假底之后才设计的；没有它，回撤会到 −33%（照字面回补满 6 个月）。历史上只有 2002 年这一次能检验它，下一次假底未必第一个月就跌回均线下。',
      '2010 年以后仍跑不赢一直持有标普：2010-01 至 2026-05 年化 12.80% 对 14.39%，全期「年化高于大盘」主要靠 1987–2009 年。',
      '余量小：最大回撤只比现行深 0.49 个百分点，离 1 个百分点的容差也只有约 0.5；晚一个月、成本翻倍时同样只有约 0.5。回补对「现行 + 管理期货」的增量前半段只有 0.22 个百分点。',
      '管理期货是模拟收益，证据不是新的：AQR 因子按规则缩放、扣 1.5%/年，证据来自 L-055（2010 年后增量约 0.34 个百分点）。实盘要用 DBMF、KMLM 等，费率和跟踪误差不同，基金内部有期货杠杆。',
      '数据都已看过：美国 1973–2026、恐慌消退信号（L-074）和管理期货都已反复使用，只能判「历史未证伪」，不是确认；1987、2020 年这类急跌仍然全吃。',
    ],
    shadow: '暂不建，等你决定。草案：2026-12 至 2027-11 每月记录 v2.2 档位、回补信号四项读数与是否处于回补，管理期货用 DBMF / KMLM 各半的实际月收益，对比现行与持有 SPY，2027-12 复盘；期内很可能一次回补都不触发，这时只能检验管理期货部分，判定条件要在第一个月之前写定。',
  },
]

const isTab = (v: string | null): v is VerifiedTab => VERIFIED.some(x => x.id === v)

export default function VerifiedStrategies(): JSX.Element {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const paramTab = params.get('tab')
  const tab: VerifiedTab = isTab(paramTab) ? paramTab : 'sector'
  const item = VERIFIED.find(x => x.id === tab) ?? VERIFIED[0]

  // 切页签新增历史条目（返回键回到上一个页签），并回到页首；挂载与返回时的滚动交给 ScrollManager
  const selectTab = (next: VerifiedTab): void => {
    if (next === tab) return
    navigate({ search: next === 'sector' ? '' : `?tab=${next}` })
    window.scrollTo?.({ top: 0 })
  }

  return (
    <Page className="cs-page ss-page lab-page">
      <header className="page-head cs-head">
        <h1>通过检验</h1>
        <LeadText className="cs-head__lead" data-testid="verified-lead">{VERIFIED_LEAD}</LeadText>
        <TrioNav />
      </header>

      <PageTabs<VerifiedTab>
        label="通过检验的策略"
        value={tab}
        onChange={selectTab}
        items={VERIFIED.map(x => ({ id: x.id, label: x.label }))}
      />

      <div className="ss-body lab-panel" role="tabpanel" aria-label={item.label} data-testid={`verified-panel-${tab}`}>
        <section className="ss-section lab-study" aria-labelledby="verified-why-title" data-testid="verified-why">
          <h2 id="verified-why-title">为什么没有加入综合策略</h2>
          <ul className="ss-list">
            {item.reasons.map(r => <li key={r}>{r}</li>)}
          </ul>
          <p className="ss-p"><strong>影子记录：</strong>{item.shadow}现行仓位仍只按宏观攻守的档位定，股票部分仍买宽基。</p>
        </section>
        {(item.id === 'sector' || item.id === 'tilt') && <DailyRecheck tab={item.id} />}
        <item.Component />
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
