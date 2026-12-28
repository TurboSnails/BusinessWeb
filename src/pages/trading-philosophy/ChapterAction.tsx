import React from 'react'
import { Clock, CheckCircle2 } from 'lucide-react'

/** 八、立即行动清单 */
export function ChapterAction({ checkedItems, setCheckedItems }: {
  checkedItems: Set<string>
  setCheckedItems: (next: Set<string>) => void
}): JSX.Element {
  return (
  <section id="action" style={{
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
      八、立即行动清单
    </h2>

    <div style={{ marginBottom: '24px' }}>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <CheckCircle2 size={18} /> 今晚必做(2小时)
      </h3>
      <div style={{
        background: 'var(--system-green-light)',
        padding: '16px',
        borderRadius: '8px',
        borderLeft: '4px solid var(--down)'
      }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {[
            { id: 'action-1', text: '打印"三问买入法"贴在显示器上' }
          ].map((item) => (
            <label
              key={item.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                cursor: 'pointer',
                padding: '8px',
                borderRadius: '6px',
                transition: 'background 0.2s',
                textDecoration: checkedItems.has(item.id) ? 'line-through' : 'none',
                opacity: checkedItems.has(item.id) ? 0.6 : 1
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'color-mix(in srgb, var(--bg-card) 50%, transparent)'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent'
              }}
            >
              <input
                type="checkbox"
                checked={checkedItems.has(item.id)}
                onChange={(e) => {
                  const newSet = new Set(checkedItems)
                  if (e.target.checked) {
                    newSet.add(item.id)
                  } else {
                    newSet.delete(item.id)
                  }
                  setCheckedItems(newSet)
                }}
                style={{
                  width: '20px',
                  height: '20px',
                  cursor: 'pointer',
                  accentColor: 'var(--down)'
                }}
              />
              <span style={{ color: 'var(--down-ink)', lineHeight: '1.6' }}>{item.text}</span>
            </label>
          ))}
        </div>
      </div>
    </div>

    <div style={{ marginBottom: '24px' }}>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <Clock size={18} /> 本周必做(每天1小时)
      </h3>
      <div style={{
        background: 'var(--accent-soft)',
        padding: '16px',
        borderRadius: '8px',
        borderLeft: '4px solid var(--accent)'
      }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {[
            { id: 'action-4', text: '复盘当日涨停板,标注符合哪个策略' },
            { id: 'action-5', text: '找出1个OBV底背离+1个顶背离实例' },
            { id: 'action-6', text: '模拟盘用100股验证一次买入信号' }
          ].map((item) => (
            <label
              key={item.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                cursor: 'pointer',
                padding: '8px',
                borderRadius: '6px',
                transition: 'background 0.2s',
                textDecoration: checkedItems.has(item.id) ? 'line-through' : 'none',
                opacity: checkedItems.has(item.id) ? 0.6 : 1
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'color-mix(in srgb, var(--bg-card) 50%, transparent)'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent'
              }}
            >
              <input
                type="checkbox"
                checked={checkedItems.has(item.id)}
                onChange={(e) => {
                  const newSet = new Set(checkedItems)
                  if (e.target.checked) {
                    newSet.add(item.id)
                  } else {
                    newSet.delete(item.id)
                  }
                  setCheckedItems(newSet)
                }}
                style={{
                  width: '20px',
                  height: '20px',
                  cursor: 'pointer',
                  accentColor: 'var(--accent)'
                }}
              />
              <span style={{ color: 'var(--accent-ink)', lineHeight: '1.6' }}>{item.text}</span>
            </label>
          ))}
        </div>
      </div>
    </div>

    <div>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <CheckCircle2 size={18} /> 本月必做
      </h3>
      <div style={{
        background: 'var(--accent-warm-soft)',
        padding: '16px',
        borderRadius: '8px',
        borderLeft: '4px solid var(--accent-warm)'
      }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {[
            { id: 'action-7', text: '完成20笔小仓位实盘交易(盈亏不重要)' },
            { id: 'action-8', text: '建立交易日志,每笔打分(策略执行vs最终盈亏)' },
            { id: 'action-9', text: '统计自己最擅长哪个策略,最容易在哪里犯错' }
          ].map((item) => (
            <label
              key={item.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                cursor: 'pointer',
                padding: '8px',
                borderRadius: '6px',
                transition: 'background 0.2s',
                textDecoration: checkedItems.has(item.id) ? 'line-through' : 'none',
                opacity: checkedItems.has(item.id) ? 0.6 : 1
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'color-mix(in srgb, var(--bg-card) 50%, transparent)'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent'
              }}
            >
              <input
                type="checkbox"
                checked={checkedItems.has(item.id)}
                onChange={(e) => {
                  const newSet = new Set(checkedItems)
                  if (e.target.checked) {
                    newSet.add(item.id)
                  } else {
                    newSet.delete(item.id)
                  }
                  setCheckedItems(newSet)
                }}
                style={{
                  width: '20px',
                  height: '20px',
                  cursor: 'pointer',
                  accentColor: 'var(--accent-warm)'
                }}
              />
              <span style={{ color: 'var(--warm-ink)', lineHeight: '1.6' }}>{item.text}</span>
            </label>
          ))}
        </div>
      </div>
    </div>
  </section>
  )
}
