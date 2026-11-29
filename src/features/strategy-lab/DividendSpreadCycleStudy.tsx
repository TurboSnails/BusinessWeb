import React from 'react'
import { TableWrap } from '../../components/ui'
import { fmtNum, fmtPct } from './LabTable'
import data from './data/dividend-spread-cycle.json'

const names = { cycle: '股息差大周期 + 高位防守', hold: '一直持有沪深 300', timing: '全程择时 + 只认金叉', macd: '全程纯 MACD' } as const
const variantNames: Record<string, string> = {
  levelOnly: '只看高位，不看 12 月趋势',
  lookback48: '估值窗口 48 个月',
  lookback72: '估值窗口 72 个月',
  trend6: '趋势窗口 6 个月',
  trend18: '趋势窗口 18 个月',
  quantile20: '高位分位 20%',
  quantile40: '高位分位 40%',
  earningsSpread: '改用盈利收益率息差',
  cost03: '单边成本升至 0.3%',
  csiAllShare: '交易标的换成中证全指',
  min12: '早期只预热 12 个月（只报告）',
}

function pair(row: { annual: number; mdd: number }): string {
  return `${fmtPct(row.annual)} / ${fmtPct(row.mdd)}`
}

export default function DividendSpreadCycleStudy(): JSX.Element {
  const full = data.long.strategies
  const cycle = full.cycle.full
  const hold = full.hold.full
  const crash2008 = data.long.crashes['2008']
  const latestTrade = data.latest.recentTrades.at(-1)!
  const mainRows = [
    ...Object.entries(names).map(([key, label]) => ({ label, row: full[key as keyof typeof names].full })),
    { label: '同平均仓位静态对照', row: cycle.static },
  ]
  return (
    <article className="ss-section lab-study" id="lab-dividend-spread-cycle" aria-labelledby="lab-dividend-spread-cycle-title" data-testid="lab-dividend-spread-cycle">
      <p className="lab-status">2026-11-29 · 探索 · L-064 · 不改变现行仓位</p>
      <h2 id="lab-dividend-spread-cycle-title">股息差大周期 + 高位「择时 + 只认金叉」防守</h2>
      <div className="ss-cover lab-answer">
        <p className="ss-cover__summary" data-testid="lab-dividend-spread-cycle-scope">这是在看过的数据上的策略探索，不是样本外确认，不能据此采用。</p>
        <p className="ss-p" data-testid="lab-dividend-spread-cycle-answer">
          拉长到 {data.long.start} 至 {data.data.last} 后，主策略年化 {fmtPct(cycle.annual)}、最大回撤 {fmtPct(cycle.mdd)}；一直持有为 {fmtPct(hold.annual)} / {fmtPct(hold.mdd)}。但 2008 压力段仍回撤 {fmtPct(crash2008.cycle.mdd)}，没有达到事先规定的防守门槛，<strong>不晋级，继续留在研究中</strong>。
        </p>
      </div>

      <h3 className="ss-h3">策略怎么做</h3>
      <ol className="ss-list" data-testid="lab-dividend-spread-cycle-rules">
        <li><strong>股息差：</strong>用沪深 300 全收益与价格指数还原过去 252 个交易日的股息率，再减 10 年期国债收益率。这里不是盈利收益率（1 ÷ PE）减国债。</li>
        <li><strong>高位且趋势弱才防守：</strong>月末股息差同时低于过去 60 个月的 30% 分位和过去 12 个月均值，下一交易日进入防守；否则正常持有。</li>
        <li><strong>防守时只认新金叉：</strong>沪深 300 ÷ 中证红利高于 20 日均线时，MACD(12,26,9) 金叉次日收盘买；熊市不开新仓，死叉当日收盘卖。进入防守不立即卖已有仓位，退出防守则恢复持有，不等待金叉。</li>
        <li><strong>费用与成交：</strong>单边成本 0.1%，持仓年费 0.20%，空仓现金年化 1.5%。指数只有收盘价，未模拟整手、涨跌停与冲击成本。</li>
      </ol>

      <h3 className="ss-h3">长历史结果：{data.long.start} 至 {data.data.last}</h3>
      <p className="ss-p">为覆盖 2008 年，60 月分位在早期至少用 24 个月计算，随后扩张至 60 个月；其他规则不变。2010-12 以后信号与原策略逐月相同，2011 年后的逐日持仓也没有改变。</p>
      <TableWrap label="主策略与对照的全期绩效" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-dividend-spread-cycle-main">
          <thead><tr><th scope="col" className="lab-sticky">策略</th><th scope="col" className="num">累计</th><th scope="col" className="num">年化</th><th scope="col" className="num">最大回撤</th><th scope="col" className="num">年化波动</th><th scope="col" className="num">夏普</th><th scope="col" className="num">平均仓位</th><th scope="col" className="num">买卖次数</th></tr></thead>
          <tbody>
            {mainRows.map(({ label, row }) => <tr key={label}><th scope="row" className="lab-sticky">{label}</th><td className="num">{fmtPct(row.total)}</td><td className="num">{fmtPct(row.annual)}</td><td className="num">{fmtPct(row.mdd)}</td><td className="num">{fmtPct(row.vol)}</td><td className="num">{fmtNum(row.sharpe, 3)}</td><td className="num">{fmtPct(row.avgPosition, 0)}</td><td className="num">{row.trades}</td></tr>)}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">同平均仓位静态对照的年化为 {fmtPct(cycle.static.annual)}、最大回撤 {fmtPct(cycle.static.mdd)}。主策略不仅平均仓位少约 {fmtNum((1 - cycle.avgPosition) * 100, 1)} 个百分点；相对同仓位对照，年化高 {fmtNum((cycle.annual - cycle.static.annual) * 100, 2)} 个百分点、回撤浅 {fmtNum(cycle.mddVsStaticPp, 2)} 个百分点。</p>

      <h3 className="ss-h3">分时段：年化 / 最大回撤</h3>
      <TableWrap label="分时段年化收益与最大回撤" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-dividend-spread-cycle-windows">
          <thead><tr><th scope="col" className="lab-sticky">时期</th><th scope="col" className="num">主策略</th><th scope="col" className="num">一直持有</th><th scope="col" className="num">全程择时 + 金叉</th></tr></thead>
          <tbody>
            {Object.entries(data.long.windows).map(([key, dates]) => <tr key={key}><th scope="row" className="lab-sticky">{key}<span className="lab-th-sub">{dates.join(' 至 ')}</span></th><td className="num">{pair(full.cycle[key as keyof typeof full.cycle])}</td><td className="num">{pair(full.hold[key as keyof typeof full.hold])}</td><td className="num">{pair(full.timing[key as keyof typeof full.timing])}</td></tr>)}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">原窗口的高位防守共 {data.data.highMonths} 个月，集中在 {data.data.highEpisodes.map(x => `${x.first}～${x.last}`).join('、')}。扩展到 2008 年后仍未避开当年的主要下跌；2022–2026 年主策略交易次数为 {full.cycle['2022–2026'].trades}，与一直持有完全相同。</p>

      <h3 className="ss-h3">三次大跌：段内累计收益 / 最大回撤</h3>
      <TableWrap label="三次大跌的策略表现" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-dividend-spread-cycle-crashes">
          <thead><tr><th scope="col" className="lab-sticky">大跌段</th><th scope="col" className="num">主策略</th><th scope="col" className="num">一直持有</th><th scope="col" className="num">全程择时 + 金叉</th></tr></thead>
          <tbody>
            {Object.entries(data.long.crashes).map(([label, rows]) => <tr key={label}><th scope="row" className="lab-sticky">{label}{label === '2008' ? <span className="lab-th-sub">{data.long.start} 至 2008-11-04</span> : null}</th><td className="num">{pair(rows.cycle)}</td><td className="num">{pair(rows.hold)}</td><td className="num">{pair(rows.timing)}</td></tr>)}
          </tbody>
        </table>
      </TableWrap>

      <h3 className="ss-h3">参数与标的变化</h3>
      <TableWrap label="敏感性结果" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-dividend-spread-cycle-variants">
          <thead><tr><th scope="col" className="lab-sticky">写法</th><th scope="col" className="num">年化 / 最大回撤</th><th scope="col" className="num">平均仓位</th><th scope="col" className="num">买卖次数</th></tr></thead>
          <tbody>
            <tr><th scope="row" className="lab-sticky">主规则</th><td className="num">{pair(cycle)}</td><td className="num">{fmtPct(cycle.avgPosition, 0)}</td><td className="num">{cycle.trades}</td></tr>
            {Object.entries(data.long.variants).map(([key, value]) => <tr key={key}><th scope="row" className="lab-sticky">{variantNames[key]}{key === 'csiAllShare' && value.hold ? <span className="lab-th-sub">一直持有中证全指：{pair(value.hold)}</span> : null}{key === 'min12' && value.crash2007to2008 && value.holdCrash2007to2008 ? <span className="lab-th-sub">完整 2007–2008 下跌：{fmtPct(value.crash2007to2008.mdd)} 对持有 {fmtPct(value.holdCrash2007to2008.mdd)}</span> : null}</th><td className="num">{pair(value.full)}</td><td className="num">{fmtPct(value.full.avgPosition, 0)}</td><td className="num">{value.full.trades}</td></tr>)}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>原 2011 年窗口中，去掉 12 月趋势条件后结果完全一样，说明趋势条件没有提供额外贡献；20% 分位与 72 个月窗口当时都失去全期回撤改善。</li>
        <li>长窗口的单边成本 0.3% 版年化降至 {fmtPct(data.long.variants.cost03.full.annual)}。提前到只预热 12 个月仍未能守住完整 2007–2008 下跌，不能用提前起点掩盖失败。</li>
        <li>换用盈利收益率息差或中证全指不是独立验证，只是同一套已见数据上的口径检查。</li>
      </ul>

      <h3 className="ss-h3">是否晋级：七项门槛</h3>
      <TableWrap label="长历史晋级门槛" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-dividend-spread-cycle-gates">
          <thead><tr><th scope="col" className="lab-sticky">条件</th><th scope="col" className="num">实际</th><th scope="col" className="num">结果</th></tr></thead>
          <tbody>
            <tr><th scope="row" className="lab-sticky">G1 长窗口年化不低于持有</th><td className="num">{fmtPct(cycle.annual)} 对 {fmtPct(hold.annual)}</td><td className="num">{data.long.gates.G1 ? '通过' : '不通过'}</td></tr>
            <tr><th scope="row" className="lab-sticky">G2 全期回撤浅至少 5 个百分点</th><td className="num">浅 {fmtNum((cycle.mdd - hold.mdd) * 100, 2)}</td><td className="num">{data.long.gates.G2 ? '通过' : '不通过'}</td></tr>
            <tr><th scope="row" className="lab-sticky">G3 2008 回撤不超过持有 70%</th><td className="num">{fmtPct(crash2008.cycle.mdd)} 对 {fmtPct(crash2008.hold.mdd)}，比值 {fmtNum(Math.abs(crash2008.cycle.mdd / crash2008.hold.mdd), 3)}</td><td className="num"><strong>{data.long.gates.G3 ? '通过' : '不通过'}</strong></td></tr>
            <tr><th scope="row" className="lab-sticky">G4 同平均仓位收益不低且回撤不深</th><td className="num">年化 {fmtPct(cycle.static.annual)}，回撤 {fmtPct(cycle.static.mdd)}</td><td className="num">{data.long.gates.G4 ? '通过' : '不通过'}</td></tr>
            <tr><th scope="row" className="lab-sticky">G5 四个分时段收益与回撤</th><td className="num">最大年度收益落后 {fmtNum(Math.min(...Object.keys(data.long.windows).filter(key => key !== 'full').map(key => (full.cycle[key as keyof typeof full.cycle].annual - full.hold[key as keyof typeof full.hold].annual) * 100)), 2)} 个百分点</td><td className="num">{data.long.gates.G5 ? '通过' : '不通过'}</td></tr>
            <tr><th scope="row" className="lab-sticky">G6 参数扰动与成本</th><td className="num">5 种写法满足收益 / 回撤底线，至少 3 种仍明显改善回撤</td><td className="num">{data.long.gates.G6 ? '通过' : '不通过'}</td></tr>
            <tr><th scope="row" className="lab-sticky">G7 中证全指口径</th><td className="num">{data.long.variants.csiAllShare.hold ? pair(data.long.variants.csiAllShare.full) + '；持有 ' + pair(data.long.variants.csiAllShare.hold) : '—'}</td><td className="num">{data.long.gates.G7 ? '通过' : '不通过'}</td></tr>
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p"><strong>决定：不晋级。</strong>G3 是事先写死的必要条件，其他六项通过不能抵消 2008 年防守失败；策略继续留在研究中，不进入「已通过」，不改变仓位。</p>

      <h3 className="ss-h3">最新规则读数（历史快照，不是操作指令）</h3>
      <p className="ss-p" data-testid="lab-dividend-spread-cycle-latest">
        {data.latest.signalMonth} 月末：还原股息率 {fmtNum(data.latest.dividendYield, 2)}%，10 年国债 {fmtNum(data.latest.bondYield, 2)}%，股息差 {fmtNum(data.latest.spread, 2)} 个百分点；60 月 30% 分位 {fmtNum(data.latest.q30, 2)}，12 月均值 {fmtNum(data.latest.ma12, 2)}。下一交易日规则状态为<strong>{data.latest.nextRegime}</strong>，快照末日持仓状态为 {data.latest.positionAtClose ? '持有' : '空仓'}；最近一笔是 {latestTrade.date}「{latestTrade.reason}」。
      </p>

      <h3 className="ss-h3">数据与结论限制</h3>
      <ul className="ss-list" data-testid="lab-dividend-spread-cycle-limits">
        <li><strong>股息率是还原值：</strong>与中证官网最近 {data.dividendCheck.days} 个共同交易日相比，平均绝对差 {fmtNum(data.dividendCheck.maePp, 2)} 个百分点；{data.dividendCheck.latestDate} 为 {fmtNum(data.dividendCheck.latestRestored, 2)}% 对官方 {fmtNum(data.dividendCheck.latestOfficial, 2)}%。共同期很短，不能据此证明几十年还原都准确。</li>
        <li><strong>高位样本少：</strong>只有 {data.data.highEpisodes.length} 段，2011 年以后才覆盖，2007–2008 年不在本策略回测内；2022 年后的下跌没有触发。</li>
        <li><strong>历史已用：</strong>价格、MACD 与风格择时都参加过此前研究。本页只是冻结一个可前推的规则，不把 4.6% 年化或回撤改善当未来保证。</li>
        <li><strong>计算已交叉核对：</strong>原窗口 {data.crosscheck.checkedDays} 日、长窗口 {data.crosscheck.long.checkedDays} 日的风格状态与原策略持仓均零差异，长窗口 2011 年后持仓也逐项相同；净值最大相对误差小于 1e-11。这只证明实现一致，不证明策略可靠。</li>
      </ul>
    </article>
  )
}
