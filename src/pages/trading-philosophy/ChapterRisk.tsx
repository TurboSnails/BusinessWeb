import React from 'react'
import { ArrowDown, AlertTriangle, XCircle, ShieldAlert } from 'lucide-react'
import { TableWrap } from '../../components/ui'

/** 五、风险控制 */
export function ChapterRisk(): JSX.Element {
  return (
  <section id="risk" style={{
    background: 'var(--bg-card)',
    borderRadius: '12px',
    padding: '24px',
    marginBottom: '24px',
    boxShadow: '0 2px 8px rgb(var(--shade) / 8%)'
  }}>
    <h2 style={{
      fontSize: '1.5rem',
      fontWeight: '700',
      color: 'var(--text-primary)',
      margin: '0 0 20px 0',
      paddingBottom: '12px',
      borderBottom: '2px solid var(--border-subtle)'
    }}>
      五、风险控制(生存第一)
    </h2>

    <div style={{ marginBottom: '24px' }}>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px' }}>
        ⚠️ 四条红线(绝不触碰)
      </h3>
      {[
        {
          title: '1. 系统性风险红线（极端行情应对）',
          content: [
            '定义"极端行情"信号:',
            '- 千股跌停 / 流动性枯竭',
            '- 重大政策黑天鹅',
            '- 北向单日净流出>100亿 + 大盘放量下跌',
            '- 政策性利空(如加息、监管)',
            '- 外部冲击(战争、疫情)',
            '',
            '→ 此时无条件清仓，不等待任何技术反弹',
            '→ 所有技术信号失效 → 立即空仓'
          ]
        },
        {
          title: '2. OBV假信号识别',
          content: [
            '警惕两种情况:',
            '- 游资对倒: OBV暴涨但次日衰竭',
            '- 被动流入: 指数/ETF带动,非主动吸筹',
            '',
            '→ 必须配合"慢、稳、提前"三要素'
          ]
        },
        {
          title: '3. 止损纪律红线',
          content: [
            '设置三层止损:',
            '- 技术止损: 破关键支撑位(如20日线)',
            '- 时间止损: 买入后3天不涨反跌',
            '- 幅度止损: 单笔亏损≥5%立即平仓'
          ]
        },
        {
          title: '4. 策略污染红线',
          content: [
            '一天只用一种策略!',
            '',
            '禁止:',
            '上午玩老热点回流',
            '下午看弱转强',
            '尾盘又盯OBV翘头',
            '',
            '→ 导致执行混乱,策略失效'
          ]
        }
      ].map((item, index) => (
        <div
          key={index}
          style={{
            background: index % 2 === 0 ? 'var(--system-red-light)' : 'var(--accent-warm-soft)',
            padding: '16px',
            borderRadius: '8px',
            marginBottom: '16px',
            borderLeft: '4px solid var(--up)'
          }}
        >
          <div style={{ fontWeight: '700', color: 'var(--up-ink)', marginBottom: '8px' }}>
            {item.title}
          </div>
          <div style={{ fontFamily: 'monospace', fontSize: '0.85rem', color: 'var(--up-ink)', lineHeight: '1.8' }}>
            {item.content.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </div>
        </div>
      ))}
    </div>

    {/* 保命三原则 */}
    <div style={{ marginBottom: '24px' }}>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <ShieldAlert size={18} /> 保命三原则（铁律）
      </h3>
      <TableWrap label="保命三原则" className="tp-table">
        <table style={{
          width: '100%',
          borderCollapse: 'collapse',
          fontSize: '0.9rem',
          background: 'var(--bg-card)',
          borderRadius: '8px',
          overflow: 'hidden',
          boxShadow: '0 1px 3px rgb(var(--shade) / 10%)'
        }}>
          <thead>
            <tr style={{ background: 'var(--system-red-light)', borderBottom: '2px solid var(--system-red-light)' }}>
              <th style={{ padding: '12px', textAlign: 'left', fontWeight: '700', color: 'var(--up-ink)' }}>风险类型</th>
              <th style={{ padding: '12px', textAlign: 'left', fontWeight: '700', color: 'var(--up-ink)' }}>触发条件</th>
              <th style={{ padding: '12px', textAlign: 'left', fontWeight: '700', color: 'var(--up-ink)' }}>立即行动</th>
            </tr>
          </thead>
          <tbody>
            {[
              { type: '系统性风险', trigger: '北向单日净流出 >100亿 + 大盘放量下跌', action: <><AlertTriangle size={14} style={{ verticalAlign: 'middle', marginRight: '4px' }} /> 立即空仓</> },
              { type: '个股止损', trigger: '单笔亏损 ≥5% 或 破20日线且3日不收回', action: <><XCircle size={14} style={{ verticalAlign: 'middle', marginRight: '4px' }} /> 无条件止损</> },
              { type: '情绪过热', trigger: '龙头股换手率 >35%', action: <><ArrowDown size={14} style={{ verticalAlign: 'middle', marginRight: '4px' }} /> 强制减仓50%</> }
            ].map((row, index) => (
              <tr key={index} style={{ borderBottom: '1px solid var(--system-red-light)', background: index % 2 === 0 ? 'var(--bg-card)' : 'var(--system-red-light)' }}>
                <td style={{ padding: '12px', fontWeight: '600', color: 'var(--up-ink)' }}>{row.type}</td>
                <td style={{ padding: '12px', color: 'var(--up-ink)' }}>{row.trigger}</td>
                <td style={{ padding: '12px', fontWeight: '600', color: 'var(--up-ink)' }}>{row.action}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </div>
  </section>
  )
}
