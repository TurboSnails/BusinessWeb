import React from 'react'
import { BarChart2, Lightbulb, Zap } from 'lucide-react'
import { TableWrap } from '../../components/ui'

/** 六、复盘与迭代机制 */
export function ChapterPath(): JSX.Element {
  return (
  <section id="path" style={{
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
      六、复盘与迭代机制
    </h2>

    <div style={{ marginBottom: '24px' }}>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <BarChart2 size={18} /> 复盘体系（从错误中学习）
      </h3>
      <div style={{
        background: 'var(--accent-soft)',
        padding: '20px',
        borderRadius: '12px',
        borderLeft: '4px solid var(--accent)',
        marginBottom: '16px'
      }}>
        <p style={{ margin: '0 0 16px', fontWeight: '600', color: 'var(--accent-ink)', fontSize: '0.95rem' }}>
          体系强调执行，但未明确如何从错误中学习，建议建立复盘机制：
        </p>
        <TableWrap label="复盘机制建议" className="tp-table">
          <table style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: '0.9rem',
            background: 'var(--bg-card)',
            borderRadius: '8px',
            overflow: 'hidden'
          }}>
            <thead>
              <tr style={{ background: 'var(--accent-soft)', borderBottom: '2px solid var(--accent-soft)' }}>
                <th style={{ padding: '12px', textAlign: 'left', fontWeight: '700', color: 'var(--accent-ink)' }}>复盘维度</th>
                <th style={{ padding: '12px', textAlign: 'left', fontWeight: '700', color: 'var(--accent-ink)' }}>记录内容</th>
                <th style={{ padding: '12px', textAlign: 'left', fontWeight: '700', color: 'var(--accent-ink)' }}>分析目标</th>
              </tr>
            </thead>
            <tbody>
              {[
                {
                  dim: '每笔交易记录',
                  content: '执行评分(是否按计划买卖) + 结果评分(盈亏)',
                  target: '识别执行偏差'
                },
                {
                  dim: '每月分析',
                  content: '哪些信号胜率高? 哪些行情下策略失效?',
                  target: '优化策略匹配'
                },
                {
                  dim: '季度迭代',
                  content: '根据个人性格微调仓位比例 / 开发个性化指标组合',
                  target: '形成个人交易系统'
                }
              ].map((row, index) => (
                <tr key={index} style={{ borderBottom: '1px solid var(--accent-soft)' }}>
                  <td style={{ padding: '12px', fontWeight: '600', color: 'var(--accent-ink)' }}>{row.dim}</td>
                  <td style={{ padding: '12px', color: 'var(--text-secondary)' }}>{row.content}</td>
                  <td style={{ padding: '12px', color: 'var(--down-ink)', fontWeight: '500' }}>{row.target}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <div style={{
          marginTop: '16px',
          padding: '12px',
          background: 'color-mix(in srgb, var(--bg-card) 60%, transparent)',
          borderRadius: '8px',
          fontSize: '0.85rem',
          color: 'var(--accent-ink)'
        }}>
          <strong><Lightbulb size={14} style={{ verticalAlign: 'middle', marginRight: '4px' }} /> 核心原则：</strong>交易的最高境界不是抓住所有机会，而是放弃大多数机会，只做那3%的完美匹配。
        </div>
      </div>
    </div>

    <div>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <Zap size={18} /> 进阶修炼路径（三个阶段升级）
      </h3>
      <div style={{
        background: 'var(--bg-secondary)',
        padding: '20px',
        borderRadius: '12px',
        border: '2px solid var(--border-subtle)',
        fontFamily: 'monospace',
        fontSize: '0.9rem',
        lineHeight: '1.8'
      }}>
        <div style={{ marginBottom: '16px' }}>
          <div style={{ fontWeight: '600', color: 'var(--text-primary)', marginBottom: '8px' }}>
            阶段1: 识别阶段(前3个月)
          </div>
          <div style={{ paddingLeft: '20px', color: 'var(--text-secondary)' }}>
            <div>├─ 能看懂K线+量能+OBV的组合含义</div>
            <div>├─ 能识别当前市场处于哪个环境</div>
            <div>└─ 能判断哪个策略最适合当下</div>
          </div>
        </div>
        <div style={{ marginBottom: '16px' }}>
          <div style={{ fontWeight: '600', color: 'var(--text-primary)', marginBottom: '8px' }}>
            阶段2: 执行阶段(3-12个月)
          </div>
          <div style={{ paddingLeft: '20px', color: 'var(--text-secondary)' }}>
            <div>├─ 严格按信号买卖,不带情绪</div>
            <div>├─ 止损果断,不找借口</div>
            <div>└─ 空仓时真能忍住不操作</div>
          </div>
        </div>
        <div>
          <div style={{ fontWeight: '600', color: 'var(--text-primary)', marginBottom: '8px' }}>
            阶段3: 优化阶段(1年后)
          </div>
          <div style={{ paddingLeft: '20px', color: 'var(--text-secondary)' }}>
            <div>├─ 根据个人性格微调仓位比例</div>
            <div>├─ 开发个性化的OBV+MACD组合</div>
            <div>└─ 形成"看一眼就知道"的直觉</div>
          </div>
        </div>
      </div>
    </div>
  </section>
  )
}
