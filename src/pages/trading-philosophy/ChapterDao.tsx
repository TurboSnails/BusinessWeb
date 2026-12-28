import React from 'react'
import { Target, Thermometer, Coins } from 'lucide-react'
import { TableWrap } from '../../components/ui'

/** 一、投资之"道" */
export function ChapterDao(): JSX.Element {
  return (
  <section id="dao" className="card" style={{
    padding: '32px',
    marginBottom: '24px',
    border: '1px solid var(--glass-border)'
  }}>
    <h2 style={{
      fontSize: '1.75rem',
      fontWeight: '700',
      color: 'var(--text-primary)',
      margin: '0 0 24px 0',
      paddingBottom: '16px',
      borderBottom: '1px solid var(--system-gray5)'
    }}>
      一、投资之"道"(核心哲学)
    </h2>

    <div style={{ marginBottom: '24px' }}>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px' }}>
        1. 三大确定性原则
      </h3>
      <TableWrap label="三大确定性原则" className="tp-table">
        <table style={{
          width: '100%',
          borderCollapse: 'separate',
          borderSpacing: '0',
          fontSize: '1rem',
          background: 'color-mix(in srgb, var(--bg-card) 50%, transparent)',
          borderRadius: 'var(--radius-md)',
          overflow: 'hidden',
          border: '1px solid var(--system-gray5)'
        }}>
          <thead>
            <tr style={{
              background: 'var(--bg-secondary)',
              borderBottom: '2px solid var(--border-subtle)'
            }}>
              <th style={{
                padding: '14px 16px',
                textAlign: 'left',
                fontWeight: '700',
                color: 'var(--text-primary)',
                fontSize: '0.9rem'
              }}>
                原则
              </th>
              <th style={{
                padding: '14px 16px',
                textAlign: 'left',
                fontWeight: '700',
                color: 'var(--text-primary)',
                fontSize: '0.9rem'
              }}>
                核心方法
              </th>
            </tr>
          </thead>
          <tbody>
            {[
              { principle: '节奏确定性', method: '大盘+板块轮动(题材新)', icon: <Target size={18} /> },
              { principle: '情绪确定性', method: '板块持续时间+空间(持续性)', icon: <Thermometer size={18} /> },
              { principle: '资金确定性', method: 'OBV识别真金白银流向（筹码干净+强势）', icon: <Coins size={18} /> }
            ].map((row, index) => (
              <tr
                key={index}
                style={{
                  borderBottom: index < 2 ? '1px solid var(--border-subtle)' : 'none',
                  background: index % 2 === 0 ? 'var(--bg-card)' : 'var(--bg-secondary)',
                  transition: 'background 0.2s'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--bg-secondary)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = index % 2 === 0 ? 'var(--bg-card)' : 'var(--bg-secondary)'
                }}
              >
                <td style={{
                  padding: '16px',
                  fontWeight: '700',
                  color: 'var(--text-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px'
                }}>
                  <span style={{ color: 'var(--system-blue)', display: 'flex' }}>{row.icon}</span>
                  {row.principle}
                </td>
                <td style={{
                  padding: '14px 16px',
                  color: 'var(--text-secondary)',
                  lineHeight: '1.5'
                }}>
                  {row.method}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <div style={{ paddingLeft: '16px', borderLeft: '4px solid var(--accent)' }}>
        <p style={{ margin: '8px 0', color: 'var(--text-secondary)', lineHeight: '1.8' }}>
          <strong>核心理念:</strong>
        </p>
        <ul style={{ margin: '8px 0', paddingLeft: '20px', color: 'var(--text-secondary)', lineHeight: '1.8' }}>
          <li><strong>不预测,只跟随</strong> - 等资金留下证据再出手</li>
          <li><strong>不对赌,只确认</strong> - 三个维度同时验证才动手</li>
          <li><strong>不常做,只精做</strong> - 策略与行情完美匹配时才重仓</li>
        </ul>
      </div>
    </div>

    <div>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px' }}>
        2. 交易的本质转变
      </h3>
      <TableWrap label="交易的本质转变" className="tp-table">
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
            <tr style={{
              background: 'var(--bg-secondary)',
              borderBottom: '2px solid var(--border-subtle)'
            }}>
              <th style={{
                padding: '12px 16px',
                textAlign: 'left',
                fontWeight: '700',
                color: 'var(--text-primary)',
                fontSize: '0.85rem',
                width: '45%'
              }}>
                从（旧思维）
              </th>
              <th style={{
                padding: '12px 16px',
                textAlign: 'center',
                fontWeight: '700',
                color: 'var(--text-primary)',
                fontSize: '0.85rem',
                width: '10%'
              }}>
                →
              </th>
              <th style={{
                padding: '12px 16px',
                textAlign: 'left',
                fontWeight: '700',
                color: 'var(--text-primary)',
                fontSize: '0.85rem',
                width: '45%'
              }}>
                到（新思维）
              </th>
            </tr>
          </thead>
          <tbody>
            {[
              { from: '"我今天要赚多少钱?"', to: '"当前行情最适合哪个策略?"' },
              { from: '"这只股票会涨吗?"', to: '"资金证据是否充分?"' },
              { from: '"为什么又亏了?"', to: '"策略执行是否完美?"' }
            ].map((row, index) => (
              <tr
                key={index}
                style={{
                  borderBottom: index < 2 ? '1px solid var(--border-subtle)' : 'none',
                  background: index % 2 === 0 ? 'var(--bg-card)' : 'var(--bg-secondary)',
                  transition: 'background 0.2s'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--bg-secondary)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = index % 2 === 0 ? 'var(--bg-card)' : 'var(--bg-secondary)'
                }}
              >
                <td style={{
                  padding: '12px 16px',
                  color: 'var(--up-ink)',
                  fontWeight: '500',
                  lineHeight: '1.5'
                }}>
                  {row.from}
                </td>
                <td style={{
                  padding: '12px 16px',
                  textAlign: 'center',
                  color: 'var(--accent)',
                  fontSize: '1.1rem',
                  fontWeight: '600'
                }}>
                  →
                </td>
                <td style={{
                  padding: '12px 16px',
                  color: 'var(--down-ink)',
                  fontWeight: '500',
                  lineHeight: '1.5'
                }}>
                  {row.to}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </div>
  </section>
  )
}
