import React from 'react'
import { Sparkles, Target, Clock, Shield, BarChart2, Star } from 'lucide-react'

/** 体系评估与优化建议 */
export function ChapterOptimization(): JSX.Element {
  return (
  <section id="optimization" style={{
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
      体系评估与优化建议
    </h2>

    <div style={{ marginBottom: '24px' }}>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <Sparkles size={20} /> 体系亮点（已具备的核心优势）
      </h3>
      <div style={{
        background: 'var(--system-green-light)',
        padding: '20px',
        borderRadius: '12px',
        borderLeft: '4px solid var(--down)'
      }}>
        <div style={{ display: 'grid', gap: '12px' }}>
          {[
            {
              title: '系统性思维',
              desc: '从"道"（投资哲学）到"术"（技术指标）再到"执行"（纪律与仓位），逻辑连贯，层次清晰。'
            },
            {
              title: '客观化决策',
              desc: '强调"不预测，只跟随"，通过OBV、量价、情绪周期等客观信号过滤主观情绪。'
            },
            {
              title: '风险意识强',
              desc: '设有红线纪律、三层止损、仓位分级，体现了"生存第一"的交易观。'
            },
            {
              title: '反人性设计',
              desc: '"在没人要时买入，人人抢时卖出""97%时间空仓"等理念，直击散户痛点。'
            }
          ].map((item, index) => (
            <div
              key={index}
              style={{
                background: 'var(--bg-card)',
                padding: '12px',
                borderRadius: '8px',
                border: '1px solid var(--system-green-light)'
              }}
            >
              <div style={{ fontWeight: '600', color: 'var(--down-ink)', marginBottom: '4px' }}>
                {index + 1}. {item.title}
              </div>
              <div style={{ color: 'var(--down-ink)', fontSize: '0.9rem', lineHeight: '1.6' }}>
                {item.desc}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>

    <div>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <Target size={20} /> 🎯 优化后体系框架（汇总版）
      </h3>
      <div style={{
        background: 'var(--accent-soft)',
        padding: '20px',
        borderRadius: '12px',
        borderLeft: '4px solid var(--accent)'
      }}>
        <div style={{ marginBottom: '16px' }}>
          <div style={{ fontWeight: '700', color: 'var(--accent-ink)', marginBottom: '8px', fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Star size={18} /> 核心理念
          </div>
          <div style={{ color: 'var(--text-primary)', fontSize: '0.95rem', lineHeight: '1.8' }}>
            "等资金留下证据，等情绪给出窗口，等策略匹配行情"
          </div>
        </div>
        <div style={{ marginBottom: '16px' }}>
          <div style={{ fontWeight: '700', color: 'var(--accent-ink)', marginBottom: '8px', fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <BarChart2 size={18} /> 核心武器
          </div>
          <div style={{ color: 'var(--text-primary)', fontSize: '0.9rem', lineHeight: '1.8' }}>
            <div>• <strong>主要指标：</strong>OBV + 量价 + 板块热度</div>
            <div>• <strong>辅助验证：</strong>筹码峰 + 大单资金流 + 情绪指数</div>
            <div>• <strong>周期判断：</strong>连板率 + 涨跌家数比 + 昨日涨停表现</div>
          </div>
        </div>
        <div style={{ marginBottom: '16px' }}>
          <div style={{ fontWeight: '700', color: 'var(--accent-ink)', marginBottom: '8px', fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Clock size={18} /> 每日执行流程
          </div>
          <div style={{ color: 'var(--text-primary)', fontSize: '0.9rem', lineHeight: '1.8' }}>
            <div><strong>盘前（5分钟）：</strong>计算情绪指数，判断周期，选择今日适用策略</div>
            <div><strong>盘中（关键时段9:30-10:30, 14:00-15:00）：</strong>只观察策略内的标的，信号符合则按计划买入</div>
            <div><strong>盘后（15分钟）：</strong>复盘交易执行情况，更新观察池，标注明日关键点位</div>
          </div>
        </div>
        <div>
          <div style={{ fontWeight: '700', color: 'var(--accent-ink)', marginBottom: '8px', fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Shield size={18} /> 风控铁律
          </div>
          <div style={{ color: 'var(--text-primary)', fontSize: '0.9rem', lineHeight: '1.8' }}>
            <div>1. 单笔亏损 ≤ 5%（无条件止损）</div>
            <div>2. 总仓位 ≤ 80%（永留20%现金）</div>
            <div>3. 不符合策略 → 空仓</div>
            <div>4. 情绪过热（连板率{'>'}45%）→ 只卖不买</div>
          </div>
        </div>
      </div>
    </div>
  </section>
  )
}
