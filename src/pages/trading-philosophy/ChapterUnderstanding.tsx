import React from 'react'
import { Brain, Target, Lightbulb } from 'lucide-react'

/** 七、深度理解 */
export function ChapterUnderstanding(): JSX.Element {
  return (
  <section id="understanding" style={{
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
      七、我的深度理解
    </h2>

    <div style={{ marginBottom: '24px' }}>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <Brain size={18} /> 这套体系的本质是什么?
      </h3>
      <p style={{ color: 'var(--text-secondary)', lineHeight: '1.8', marginBottom: '16px' }}>
        经过对多份文档的研究,我认为这套体系的真正价值不在于具体的技术指标,而在于它构建了一个<strong>完整的认知框架</strong>:
      </p>

      <div style={{ marginBottom: '20px' }}>
        <div style={{
          background: 'var(--accent-soft)',
          padding: '16px',
          borderRadius: '8px',
          marginBottom: '12px',
          borderLeft: '4px solid var(--accent)'
        }}>
          <div style={{ fontWeight: '700', color: 'var(--accent-ink)', marginBottom: '8px' }}>
            1️⃣ 从"赌"到"算"的进化
          </div>
          <div style={{ color: 'var(--text-primary)', lineHeight: '1.8' }}>
            <div style={{ marginBottom: '8px' }}>
              <span style={{ color: 'var(--text-secondary)' }}>普通散户:</span> "我觉得这只股票会涨"(基于感觉)
            </div>
            <div>
              <span style={{ color: 'var(--text-secondary)' }}>这套体系:</span> "我等到了地量+OBV翘头+30%冰点"(基于证据)
            </div>
            <div style={{ marginTop: '8px', fontWeight: '600', color: 'var(--accent-ink)' }}>
              这是从赌博思维到概率思维的跨越。
            </div>
          </div>
        </div>

        <div style={{
          background: 'var(--system-green-light)',
          padding: '16px',
          borderRadius: '8px',
          marginBottom: '12px',
          borderLeft: '4px solid var(--down)'
        }}>
          <div style={{ fontWeight: '700', color: 'var(--down-ink)', marginBottom: '8px' }}>
            2️⃣ 从"追"到"等"的心态转变
          </div>
          <div style={{ color: 'var(--text-primary)', lineHeight: '1.8' }}>
            <div style={{ marginBottom: '8px' }}>
              普通散户追涨杀跌,永远慢一拍
            </div>
            <div>
              这套体系: 在"没人要"时买入,在"人人抢"时卖出
            </div>
            <div style={{ marginTop: '8px', fontWeight: '600', color: 'var(--down-ink)' }}>
              这是利用群体恐慌和贪婪的反人性操作。
            </div>
          </div>
        </div>

        <div style={{
          background: 'var(--accent-warm-soft)',
          padding: '16px',
          borderRadius: '8px',
          borderLeft: '4px solid var(--accent-warm)'
        }}>
          <div style={{ fontWeight: '700', color: 'var(--warm-ink)', marginBottom: '8px' }}>
            3️⃣ 从"术"到"道"的升华
          </div>
          <div style={{ color: 'var(--text-primary)', lineHeight: '1.8' }}>
            <div style={{ marginBottom: '8px' }}>
              <span style={{ color: 'var(--text-secondary)' }}>术层面:</span> OBV、量价、ROE都是工具
            </div>
            <div>
              <span style={{ color: 'var(--text-secondary)' }}>道层面:</span> 真正理解"钱往哪里去"这个永恒真理
            </div>
            <div style={{ marginTop: '8px', fontWeight: '600', color: 'var(--warm-ink)' }}>
              当你不再盯着指标,而是盯着资金的脚印时,你就进入了职业选手的视角。
            </div>
          </div>
        </div>
      </div>
    </div>

    <div style={{ marginBottom: '24px' }}>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <Lightbulb size={18} /> 关键洞察:空仓是最高级的策略
      </h3>
      <div style={{
        background: 'var(--system-red-light)',
        padding: '20px',
        borderRadius: '12px',
        borderLeft: '4px solid var(--up)'
      }}>
        <p style={{ color: 'var(--up-ink)', lineHeight: '1.8', marginBottom: '12px' }}>
          这套体系最反直觉的地方是:<strong>它教你大部分时间什么都不做</strong>。
        </p>
        <div style={{
          background: 'var(--bg-card)',
          padding: '16px',
          borderRadius: '8px',
          fontFamily: 'monospace',
          fontSize: '0.85rem',
          color: 'var(--up-ink)',
          lineHeight: '1.8'
        }}>
          <div>市场有行情的时间: 30%</div>
          <div>符合你策略的机会: 10%</div>
          <div>真正值得重仓的信号: 3%</div>
          <div style={{ marginTop: '8px', fontWeight: '700' }}>
            → 这意味着97%的时间你应该空仓或轻仓观望!
          </div>
        </div>
        <p style={{ color: 'var(--up-ink)', lineHeight: '1.8', marginTop: '12px', fontWeight: '600' }}>
          能做到这一点的人,已经战胜了90%的交易者。
        </p>
      </div>
    </div>

    <div>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <Target size={18} /> 执行力才是最大瓶颈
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
          <div style={{ fontWeight: '600', color: 'var(--up-ink)', marginBottom: '8px' }}>
            散户困境:
          </div>
          <div style={{ paddingLeft: '20px', color: 'var(--text-secondary)' }}>
            知道 → 做不到 → 后悔 → 继续知道 → 继续做不到
          </div>
        </div>
        <div>
          <div style={{ fontWeight: '600', color: 'var(--down-ink)', marginBottom: '8px' }}>
            职业选手路径:
          </div>
          <div style={{ paddingLeft: '20px', color: 'var(--text-secondary)' }}>
            知道 → 小仓练习 → 形成肌肉记忆 → 机械执行 → 复盘优化
          </div>
        </div>
        <div style={{ marginTop: '16px', padding: '12px', background: 'var(--accent-warm-soft)', borderRadius: '8px', fontWeight: '600', color: 'var(--warm-ink)' }}>
          这套体系已经给出了"地图",现在的任务是成为那个"老木匠"。
        </div>
      </div>
    </div>
  </section>
  )
}
