import React from 'react'
import { Link } from 'react-router-dom'

export default function EffectiveStrategies(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-v01" aria-labelledby="lab-v01-title" data-testid="lab-v01">
      <p className="lab-status">历史存档 · <time dateTime="2026-11-26">2026-11-26</time> · 当时汇总 31 项检验</p>
      <h2 id="lab-v01-title">低频方案（2026-11-26 版）：一条按月、一条按日</h2>
      <p className="ss-note" role="note" data-testid="lab-v01-archived">
        本页存档供历史对照。现行仓位和规则见<Link to="/invest/strategy">综合策略</Link>和<Link to="/invest/strategy/spec">策略说明书</Link>。
        A 股「择时 + 只认金叉」后来在<Link to="/invest/strategy-lab#lab-etf-timing-confirm">2005–2010 年确认检验（L-056）</Link>中被归为「不通过」，保留影子记录用于研究。
      </p>
      <p className="ss-p">
        当时用 31 项预注册检验整理了这份方案。估值择时、雷达定仓、牛市加码、高位刹车、按日执行、波动率目标、股债金配比、牛市后期预警、期权保护、防守部分放趋势债券都没有通过，见各项研究和策略说明书第十四章。
      </p>
      <ol className="ss-list" data-testid="lab-v01-plan">
        <li><strong>美股上限</strong>：当时方案以拟投入美股资金的 80% 为上限，其余放现金或 1 年以内的短期国债，每月按总值重算。在当时检验的各段历史中，降低上限都减少了波动；期权保护的成本并未低于直接降仓。</li>
        <li><strong>月度仓位规则</strong>：宏观攻守 v2.2 用于防范大熊市。算上试过的 86 种写法后，优势统计上不能确认；当时按同等波动夏普约 0.56 预期，并记录了可能连续多年落后固定仓位的风险。</li>
        <li><strong>美股标的</strong>：当时方案只持有宽基指数。跨国轮动（L-034）和固定比例打平，2014 年后更差。防守或低波动行业倾斜列入影子观察，原定跟踪到 2027-12。板块轮动（L-037）当时通过检验，2011 年后跑不赢大盘，原定只做影子记录到 2027-11。</li>
        <li><strong>当时预设的放弃条件</strong>：下一次标普跌 25% 以上时，若规则在谷底前未降到 50% 或以下，原定退回「只保留上限」。十个月均线在 14 国检验里作用很小，当时未作为单独规则保留。</li>
      </ol>

      <div className="lab-v01-grid">
        <section className="ss-cover lab-v01-card" aria-labelledby="lab-v01-us">
          <p className="ss-cover__kicker">美股仓位 · 历史月度规则</p>
          <h3 id="lab-v01-us" className="lab-v01-card__title">宏观攻守 v2.2</h3>
          <ul className="ss-list">
            <li>规则：增长与就业、信用、货币与流动性、通胀四根支柱打分，经熔断、十个月均线修正和修复确认定五档，仓位为股票上限的 100% / 85% / 70% / 50% / 30%。</li>
            <li>节奏：月末最后一个交易日定档，次月第 3 个交易日前调到位。月中日度档位只用于观察。</li>
            <li>证据：按真实成交价回测，夏普 0.59（恒定七成 0.46），按日最大回撤 −33%（恒定七成 −41%）；1,000 组相邻参数全部优于恒定七成，整类宏观写法校正挑选后仍有显著好于恒定仓位的。</li>
            <li>短板：对偏热高位开始的急跌基本无效；1959–1972 年输给恒定七成；算上 86 次挑选后优势不显著，当时的参数过拟合风险高；其中的十个月均线在 14 国只少跌约 3.5%。</li>
            <li>上限（2026-11-25 决定）：按拟投入美股资金的 80% 回测，波动约 11% → 9%，按日最大回撤约 −33% → −27%，年化少约 1 个百分点，夏普不变。波动率目标当时只列入影子记录。</li>
          </ul>
          <p className="lab-v01-card__links">
            <Link to="/invest/strategy-lab#lab-overfit-audit">过拟合审计</Link> · <Link to="/invest/strategy-lab#lab-vol-confirm">降波动确认检验</Link> · <Link to="/invest/strategy-lab#lab-vol-target">波动率目标检验</Link>
          </p>
        </section>

        <section className="ss-cover lab-v01-card" aria-labelledby="lab-v01-cn">
          <p className="ss-cover__kicker">A 股 ETF · 历史日度实验 · 后续确认检验不通过</p>
          <h3 id="lab-v01-cn" className="lab-v01-card__title">择时 + 只认金叉</h3>
          <ul className="ss-list">
            <li>当时的市场划分：沪深300÷中证红利的收盘比值在自己的 20 日均线上方为牛市，下方为熊市。</li>
            <li>当时的交易假设：牛市里 MACD（12, 26, 9）金叉计为次日开盘买入（指数长历史回测按次日收盘），熊市不开新仓；MACD 死叉计为当日收盘卖出。单边成本按 0.1% 计。</li>
            <li>当时的样本差异：中证500、中证1000、材料、工业、信息等中小盘和周期成长类的历史结果较好，2011–2018 年检验方向相同；沪深300、上证50、红利、医药、金融地产等大盘与防御类的代价大于收益。</li>
            <li>当时记录的证据：76 只 ETF 的样本外检验（L-003）记录的年化比一直持有高 1.7–3.9 个百分点，最大回撤约减半；15 个指数的长历史检验（L-004）中，2011 年以来大跌回撤 14/15 达标，年化 9/15 达标。</li>
            <li>复核：2026-11-13 启动影子记录。加入成交量的三种写法都没通过。后续确认检验（L-056）的预注册等级为「部分确认」，页面归类为「不通过」。</li>
          </ul>
          <p className="lab-v01-card__links">
            <Link to="/invest/strategy-lab#lab-etf-timing-periods">分时段回测</Link> · <Link to="/invest/strategy-lab#lab-etf-adjust-audit">ETF 复权口径审计（L-095）</Link> · <Link to="/invest/strategy-lab#lab-etf-volume">成交量检验</Link>
          </p>
        </section>
      </div>

      <p className="ss-note" role="note">
        当时分别检验了美股仓位规则和 A 股单只 ETF 规则，未做合并检验。
        十个月均线在美国 1872–1934 年和 14 个国家 1975–2025 年的检验方向一致，但作用很小，对执行延迟敏感，当时只用于复核。
      </p>
    </article>
  )
}
