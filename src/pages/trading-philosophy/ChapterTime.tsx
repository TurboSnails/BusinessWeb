import React from 'react'

/** 四、时间分配 */
export function ChapterTime(): JSX.Element {
  return (
  <section id="time" style={{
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
      四、时间分配(1万小时计划)
    </h2>

    <div>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px' }}>
        📊 2:4:4黄金比例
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
        <div style={{ marginBottom: '12px', fontWeight: '600', color: 'var(--text-primary)' }}>
          20%时间 - 技术熟练(肌肉记忆)
        </div>
        <div style={{ paddingLeft: '20px', marginBottom: '8px', color: 'var(--text-secondary)' }}>
          ├─ 每日复盘: 涨停板+跌停板分析
        </div>
        <div style={{ paddingLeft: '20px', marginBottom: '8px', color: 'var(--text-secondary)' }}>
          ├─ OBV背离: 找出5个底背离+5个顶背离案例
        </div>
        <div style={{ paddingLeft: '20px', marginBottom: '8px', color: 'var(--text-secondary)' }}>
          ├─ 小仓试错: 100股实盘验证信号准确性
        </div>
        <div style={{ paddingLeft: '20px', marginBottom: '16px', color: 'var(--text-secondary)' }}>
          └─ 目标: 看一眼K线就知道当前处于哪个阶段
        </div>

        <div style={{ marginBottom: '12px', fontWeight: '600', color: 'var(--text-primary)' }}>
          40%时间 - 心态建设(知行合一)
        </div>
        <div style={{ paddingLeft: '20px', marginBottom: '8px', color: 'var(--text-secondary)' }}>
          ├─ 忍受孤独: 不符合策略时空仓30天
        </div>
        <div style={{ paddingLeft: '20px', marginBottom: '8px', color: 'var(--text-secondary)' }}>
          ├─ 接受亏损: 触发止损线机械执行
        </div>
        <div style={{ paddingLeft: '20px', marginBottom: '8px', color: 'var(--text-secondary)' }}>
          ├─ 情绪隔离: 盈亏不影响下一单决策
        </div>
        <div style={{ paddingLeft: '20px', marginBottom: '16px', color: 'var(--text-secondary)' }}>
          └─ 目标: 情绪不随股价波动
        </div>

        <div style={{ marginBottom: '12px', fontWeight: '600', color: 'var(--text-primary)' }}>
          40%时间 - 仓位管理(职业秘密)
        </div>
        <div style={{ paddingLeft: '20px', marginBottom: '8px', color: 'var(--text-secondary)' }}>
          ├─ 分级建仓: 五星5成/三星2成/其他0成
        </div>
        <div style={{ paddingLeft: '20px', marginBottom: '8px', color: 'var(--text-secondary)' }}>
          ├─ 滚动操作: 利用缩量回踩做T降成本
        </div>
        <div style={{ paddingLeft: '20px', marginBottom: '8px', color: 'var(--text-secondary)' }}>
          ├─ 记录复盘: 每笔交易打分(执行vs盈亏)
        </div>
        <div style={{ paddingLeft: '20px', color: 'var(--text-secondary)' }}>
          └─ 目标: 资金利用效率最大化
        </div>
      </div>
    </div>
  </section>
  )
}
