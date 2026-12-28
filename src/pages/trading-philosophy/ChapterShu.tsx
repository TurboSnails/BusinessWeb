import React from 'react'
import { BarChart2, AlertTriangle, XCircle, Star } from 'lucide-react'
import { TableWrap } from '../../components/ui'

/** 二、投资之"术" */
export function ChapterShu({ expandedTables, setExpandedTables }: {
  expandedTables: Set<string>
  setExpandedTables: (next: Set<string>) => void
}): JSX.Element {
  return (
  <section id="shu" style={{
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
      二、投资之"术"(操作系统)
    </h2>

    <div style={{ marginBottom: '32px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
        <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
          <BarChart2 size={20} /> 量价OBV三位一体口诀(核心技术)
        </h3>
        <button
          onClick={() => {
            const newSet = new Set(expandedTables)
            if (newSet.has('obv-table')) {
              newSet.delete('obv-table')
            } else {
              newSet.add('obv-table')
            }
            setExpandedTables(newSet)
          }}
          style={{
            padding: '4px 12px',
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '6px',
            cursor: 'pointer',
            fontSize: '0.8rem',
            color: 'var(--text-secondary)',
            fontWeight: '500'
          }}
        >
          {expandedTables.has('obv-table') ? '收起表格' : '展开表格'}
        </button>
      </div>
      <p style={{
        fontSize: '0.9rem',
        color: 'var(--text-secondary)',
        marginBottom: '12px',
        lineHeight: '1.6',
        padding: '12px',
        background: 'var(--bg-secondary)',
        borderRadius: '8px',
        borderLeft: '3px solid var(--accent)'
      }}>
        <strong>核心要点：</strong>通过价格、成交量、OBV三个维度识别资金流向，在"没人要"时买入，"人人抢"时卖出。
      </p>
      {expandedTables.has('obv-table') && (
        <TableWrap label="OBV 量价分析" className="tp-table">
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
            <thead>
              <tr style={{ background: 'var(--bg-secondary)', borderBottom: '2px solid var(--border-subtle)' }}>
                <th style={{ padding: '12px', textAlign: 'left', fontWeight: '700', color: 'var(--text-primary)' }}>阶段</th>
                <th style={{ padding: '12px', textAlign: 'center', fontWeight: '700', color: 'var(--text-primary)' }}>价格</th>
                <th style={{ padding: '12px', textAlign: 'center', fontWeight: '700', color: 'var(--text-primary)' }}>成交量</th>
                <th style={{ padding: '12px', textAlign: 'center', fontWeight: '700', color: 'var(--text-primary)' }}>OBV</th>
                <th style={{ padding: '12px', textAlign: 'left', fontWeight: '700', color: 'var(--text-primary)' }}>资金真相</th>
                <th style={{ padding: '12px', textAlign: 'center', fontWeight: '700', color: 'var(--text-primary)' }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {[
                { stage: '建仓启动', price: '横盘/微跌', volume: '缩量', obv: '稳步上升', truth: '主力偷偷吸筹', action: <div style={{ display: 'flex', gap: '2px', alignItems: 'center' }}><Star size={12} fill="var(--accent-warm)" color="var(--accent-warm)" /><Star size={12} fill="var(--accent-warm)" color="var(--accent-warm)" /><Star size={12} fill="var(--accent-warm)" color="var(--accent-warm)" /><Star size={12} fill="var(--accent-warm)" color="var(--accent-warm)" /><Star size={12} fill="var(--accent-warm)" color="var(--accent-warm)" /> <span style={{ marginLeft: '4px' }}>潜伏</span></div> },
                { stage: '突破确认', price: '放量突破', volume: '放大', obv: '同步新高', truth: '主力志在必得', action: <div style={{ display: 'flex', gap: '2px', alignItems: 'center' }}><Star size={12} fill="var(--accent-warm)" color="var(--accent-warm)" /><Star size={12} fill="var(--accent-warm)" color="var(--accent-warm)" /><Star size={12} fill="var(--accent-warm)" color="var(--accent-warm)" /><Star size={12} fill="var(--accent-warm)" color="var(--accent-warm)" /><Star size={12} fill="var(--accent-warm)" color="var(--accent-warm)" /> <span style={{ marginLeft: '4px' }}>买入</span></div> },
                { stage: '稳健上涨', price: '缩量上涨', volume: '缩小', obv: '持续上行', truth: '筹码锁死', action: <div style={{ display: 'flex', gap: '2px', alignItems: 'center' }}><Star size={12} fill="var(--accent-warm)" color="var(--accent-warm)" /><Star size={12} fill="var(--accent-warm)" color="var(--accent-warm)" /><Star size={12} fill="var(--accent-warm)" color="var(--accent-warm)" /><Star size={12} fill="var(--accent-warm)" color="var(--accent-warm)" /><Star size={12} fill="var(--accent-warm)" color="var(--accent-warm)" /> <span style={{ marginLeft: '4px' }}>持股</span></div> },
                { stage: '顶背离预警', price: '缩量上涨', volume: '缩小', obv: '拐头向下', truth: '买家枯竭', action: <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}><AlertTriangle size={14} color="var(--up)" /> <span>第一天卖出</span></div> },
                { stage: '派发阶段', price: '放量不涨', volume: '放大', obv: '走平', truth: '主力换手跑路', action: <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}><AlertTriangle size={14} color="var(--up)" /> <span>立即清仓</span></div> },
                { stage: '杀跌阶段', price: '放量下跌', volume: '放大', obv: '飞流直下', truth: '资金仓皇出逃', action: <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}><XCircle size={14} color="var(--up)" /> <span>不接飞刀</span></div> },
                { stage: '底背离', price: '创新低', volume: '缩量', obv: '拒绝新低', truth: '主力提前抄底', action: <div style={{ display: 'flex', gap: '2px', alignItems: 'center' }}><Star size={12} fill="var(--accent-warm)" color="var(--accent-warm)" /><Star size={12} fill="var(--accent-warm)" color="var(--accent-warm)" /><Star size={12} fill="var(--accent-warm)" color="var(--accent-warm)" /><Star size={12} fill="var(--accent-warm)" color="var(--accent-warm)" /><Star size={12} fill="var(--accent-warm)" color="var(--accent-warm)" /> <span style={{ marginLeft: '4px' }}>第三天买回</span></div> }
              ].map((row, index) => (
                <tr
                  key={index}
                  style={{
                    borderBottom: '1px solid var(--border-subtle)',
                    background: index % 2 === 0 ? 'var(--bg-card)' : 'var(--bg-secondary)'
                  }}
                >
                  <td style={{ padding: '12px', fontWeight: '600', color: 'var(--text-primary)' }}>{row.stage}</td>
                  <td style={{ padding: '12px', textAlign: 'center', color: 'var(--text-secondary)' }}>{row.price}</td>
                  <td style={{ padding: '12px', textAlign: 'center', color: 'var(--text-secondary)' }}>{row.volume}</td>
                  <td style={{ padding: '12px', textAlign: 'center', color: 'var(--text-secondary)' }}>{row.obv}</td>
                  <td style={{ padding: '12px', color: 'var(--text-secondary)' }}>{row.truth}</td>
                  <td style={{ padding: '12px', textAlign: 'center', fontWeight: '600', color: 'var(--text-primary)' }}>{row.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      <div style={{
        background: 'var(--accent-warm-soft)',
        padding: '16px',
        borderRadius: '8px',
        marginTop: '16px',
        borderLeft: '4px solid var(--accent-warm)'
      }}>
        <p style={{ margin: 0, fontWeight: '600', color: 'var(--warm-ink)', fontSize: '0.9rem' }}>
          <strong>记忆口诀:</strong>
        </p>
        <div style={{ marginTop: '8px', color: 'var(--warm-ink)', lineHeight: '1.8', fontSize: '0.9rem' }}>
          <div>股价横着走,OBV往上翘 - 专家在吸筹</div>
          <div>小阳排成队,量能稳步高 - 主力在建仓</div>
          <div>偶尔拉一勾,试盘看抛压 - 测试上方压力</div>
          <div>缩量再回头,专家要发力 - 即将启动</div>
        </div>
      </div>
    </div>

    {/* OBV局限性及补充验证 */}
    <div style={{ marginBottom: '32px' }}>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <AlertTriangle size={20} /> OBV局限性及补充验证
      </h3>
      <div style={{
        background: 'var(--system-red-light)',
        padding: '16px',
        borderRadius: '8px',
        marginBottom: '16px',
        borderLeft: '4px solid var(--up)'
      }}>
        <p style={{ margin: '0 0 12px', fontWeight: '600', color: 'var(--up-ink)', fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <AlertTriangle size={16} /> OBV在震荡市或庄股中对倒交易容易失真，必须多重验证：
        </p>
        <ul style={{ margin: 0, paddingLeft: '20px', color: 'var(--up-ink)', lineHeight: '1.8', fontSize: '0.9rem' }}>
          <li>增加<strong>资金流强度指标</strong>（如大单净量、主力资金连续流入天数）</li>
          <li>配合<strong>筹码峰</strong>观察关键价位筹码锁定情况</li>
          <li>结合<strong>板块OBV</strong>，避免个股被板块带动而误判</li>
        </ul>
      </div>
      <div style={{
        background: 'var(--accent-soft)',
        padding: '20px',
        borderRadius: '12px',
        borderLeft: '4px solid var(--accent)',
        marginBottom: '16px'
      }}>
        <p style={{ margin: '0 0 12px', fontWeight: '600', color: 'var(--accent-ink)', fontSize: '0.95rem' }}>
          三重验证体系：
        </p>
        <TableWrap label="三重验证体系" className="tp-table">
          <table style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: '0.85rem',
            background: 'var(--bg-card)',
            borderRadius: '8px',
            overflow: 'hidden'
          }}>
            <thead>
              <tr style={{ background: 'var(--bg-secondary)', borderBottom: '2px solid var(--border-subtle)' }}>
                <th style={{ padding: '10px 12px', textAlign: 'left', fontWeight: '700', color: 'var(--text-primary)' }}>验证维度</th>
                <th style={{ padding: '10px 12px', textAlign: 'left', fontWeight: '700', color: 'var(--text-primary)' }}>具体指标</th>
                <th style={{ padding: '10px 12px', textAlign: 'left', fontWeight: '700', color: 'var(--text-primary)' }}>有效标准</th>
              </tr>
            </thead>
            <tbody>
              {[
                { dim: 'OBV趋势', indicator: 'OBV翘头', standard: '幅度 > 3日均量的1.5倍' },
                { dim: '主力资金', indicator: '大单净量/Level2资金流', standard: '连续3日净流入' },
                { dim: '筹码结构', indicator: '筹码峰集中度', standard: '90%成本集中度 < 20%' },
                { dim: '板块验证', indicator: '板块OBV同步', standard: '个股OBV与板块OBV同向' }
              ].map((row, index) => (
                <tr key={index} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                  <td style={{ padding: '10px 12px', fontWeight: '600', color: 'var(--text-primary)' }}>{row.dim}</td>
                  <td style={{ padding: '10px 12px', color: 'var(--text-secondary)' }}>{row.indicator}</td>
                  <td style={{ padding: '10px 12px', color: 'var(--down-ink)', fontWeight: '500' }}>{row.standard}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <div style={{
          marginTop: '12px',
          padding: '10px',
          background: 'color-mix(in srgb, var(--bg-card) 60%, transparent)',
          borderRadius: '6px',
          fontSize: '0.85rem',
          color: 'var(--accent-ink)'
        }}>
          <strong>⏰ 时段过滤：</strong>只在 <strong>9:30-10:30</strong>、<strong>14:00-15:00</strong> 关键时段观察OBV信号，避免盘中噪音干扰。
        </div>
      </div>
    </div>

    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
        <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', margin: 0 }}>
          🎯 三类策略体系（精简优化版）
        </h3>
        <button
          onClick={() => {
            const newSet = new Set(expandedTables)
            if (newSet.has('strategy-table')) {
              newSet.delete('strategy-table')
            } else {
              newSet.add('strategy-table')
            }
            setExpandedTables(newSet)
          }}
          style={{
            padding: '4px 12px',
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '6px',
            cursor: 'pointer',
            fontSize: '0.8rem',
            color: 'var(--text-secondary)',
            fontWeight: '500'
          }}
        >
          {expandedTables.has('strategy-table') ? '收起表格' : '展开表格'}
        </button>
      </div>
      <div style={{
        background: 'var(--accent-soft)',
        padding: '16px',
        borderRadius: '8px',
        marginBottom: '16px',
        borderLeft: '4px solid var(--accent)'
      }}>
        <p style={{ margin: '0 0 12px', fontWeight: '600', color: 'var(--accent-ink)', fontSize: '0.95rem' }}>
          💡 精简逻辑：基于"行情温度"和"资金姿态"两个维度，将原五大策略重组为三类，决策更清晰，执行更果断。
        </p>
        <div style={{ color: 'var(--text-primary)', lineHeight: '1.8', fontSize: '0.9rem' }}>
          <div style={{ marginBottom: '8px' }}>
            <strong>主攻型：</strong>在"悲观/犹豫"期主动布局，买在启动前（融合冰点破冰+龙头回踩）
          </div>
          <div style={{ marginBottom: '8px' }}>
            <strong>跟随型：</strong>在"已热"期确认跟随，买在强度上（融合短线中军+弱转强）
          </div>
          <div>
            <strong>防守型：</strong>在"过度高潮/退潮"期战略放弃，空仓即赢
          </div>
        </div>
      </div>
      {expandedTables.has('strategy-table') && (
        <TableWrap label="策略体系总表" className="tp-table">
          <table style={{
            width: '100%',
            borderCollapse: 'separate',
            borderSpacing: 0,
            fontSize: '0.95rem',
            background: 'var(--bg-card)',
            borderRadius: '12px',
            overflow: 'hidden'
          }}>
            <thead>
              <tr style={{
                background: 'var(--accent)',
                color: 'var(--on-accent)'
              }}>
                <th style={{
                  padding: '18px 16px',
                  textAlign: 'left',
                  fontWeight: '700',
                  color: 'var(--on-accent)',
                  fontSize: '1rem',
                  letterSpacing: '0.3px',
                  textShadow: '0 1px 2px rgb(var(--shade) / 10%)'
                }}>
                  策略类型
                </th>
                <th style={{
                  padding: '18px 16px',
                  textAlign: 'left',
                  fontWeight: '700',
                  color: 'var(--on-accent)',
                  fontSize: '1rem',
                  letterSpacing: '0.3px',
                  textShadow: '0 1px 2px rgb(var(--shade) / 10%)'
                }}>
                  适用周期
                </th>
                <th style={{
                  padding: '18px 16px',
                  textAlign: 'left',
                  fontWeight: '700',
                  color: 'var(--on-accent)',
                  fontSize: '1rem',
                  letterSpacing: '0.3px',
                  textShadow: '0 1px 2px rgb(var(--shade) / 10%)'
                }}>
                  核心信号
                </th>
                <th style={{
                  padding: '18px 16px',
                  textAlign: 'center',
                  fontWeight: '700',
                  color: 'var(--on-accent)',
                  fontSize: '1rem',
                  letterSpacing: '0.3px',
                  textShadow: '0 1px 2px rgb(var(--shade) / 10%)'
                }}>
                  仓位
                </th>
              </tr>
            </thead>
            <tbody>
              {[
                {
                  type: '主攻型',
                  icon: '⚔️',
                  cycle: '切新热点 / 老龙修复(需预埋)',
                  signal: '新题材首板+OBV底背离 / 老龙头回踩+OBV支撑',
                  position: '30%-50%',
                  rowBg: 'var(--system-green-light)',
                  borderColor: 'var(--down)',
                  textColor: 'var(--down-ink)',
                  typeColor: 'var(--down-ink)'
                },
                {
                  type: '跟随型',
                  icon: '🎯',
                  cycle: '主升/分歧',
                  signal: '板块强势+缩量回踩+OBV支撑 / 弱转强确认',
                  position: '10%-20%',
                  rowBg: 'var(--accent-soft)',
                  borderColor: 'var(--accent)',
                  textColor: 'var(--accent-ink)',
                  typeColor: 'var(--accent-ink)'
                },
                {
                  type: '防守型',
                  icon: '🛡️',
                  cycle: '高潮/退潮',
                  signal: '情绪过热(连板率{' > '}45%)或系统性风险',
                  position: '0%-10%',
                  rowBg: 'var(--system-red-light)',
                  borderColor: 'var(--up)',
                  textColor: 'var(--up-ink)',
                  typeColor: 'var(--up-ink)'
                }
              ].map((row, index) => (
                <tr
                  key={index}
                  style={{
                    background: row.rowBg,
                    borderLeft: `4px solid ${row.borderColor}`,
                    transition: 'all 0.2s ease'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = 'var(--bg-card)'
                    e.currentTarget.style.boxShadow = `0 4px 12px color-mix(in srgb, ${row.borderColor} 25%, transparent)`
                    e.currentTarget.style.transform = 'scale(1.01)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = row.rowBg
                    e.currentTarget.style.boxShadow = 'none'
                    e.currentTarget.style.transform = 'scale(1)'
                  }}
                >
                  <td style={{
                    padding: '18px 16px',
                    fontWeight: '700',
                    color: row.typeColor,
                    fontSize: '1.05rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px'
                  }}>
                    <span style={{ fontSize: '1.3rem' }}>{row.icon}</span>
                    {row.type}
                  </td>
                  <td style={{
                    padding: '18px 16px',
                    color: 'var(--text-primary)',
                    lineHeight: '1.6',
                    fontWeight: '500'
                  }}>
                    {row.cycle}
                  </td>
                  <td style={{
                    padding: '18px 16px',
                    color: 'var(--text-secondary)',
                    lineHeight: '1.7',
                    maxWidth: '500px'
                  }}>
                    {row.signal}
                  </td>
                  <td style={{
                    padding: '18px 16px',
                    textAlign: 'center',
                    fontWeight: '700',
                    color: row.typeColor,
                    fontSize: '1.1rem'
                  }}>
                    <span style={{
                      background: 'var(--bg-card)',
                      padding: '6px 14px',
                      borderRadius: '8px',
                      display: 'inline-block',
                      boxShadow: '0 2px 4px rgb(var(--shade) / 10%)',
                      border: `2px solid ${row.borderColor}`
                    }}>
                      {row.position}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </div>

    <div style={{ marginTop: '32px' }}>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px' }}>
        ⚠️ OBV"虚假洗盘"识别
      </h3>
      <div style={{
        background: 'var(--system-red-light)',
        padding: '20px',
        borderRadius: '12px',
        marginBottom: '20px',
        borderLeft: '4px solid var(--up)'
      }}>
        <p style={{ margin: '0 0 16px', color: 'var(--up-ink)', lineHeight: '1.8', fontWeight: '600' }}>
          "虚假洗盘"，需要盯住以下四个反直觉的细节：
        </p>
      </div>

      <div style={{ marginBottom: '24px' }}>
        <div style={{
          background: 'var(--bg-card)',
          border: '2px solid var(--border-subtle)',
          borderRadius: '12px',
          padding: '20px',
          marginBottom: '16px'
        }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            marginBottom: '12px',
            paddingBottom: '12px',
            borderBottom: '2px solid var(--bg-secondary)'
          }}>
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '32px',
              height: '32px',
              background: 'var(--up)',
              color: 'var(--on-accent)',
              borderRadius: '8px',
              fontWeight: '700',
              fontSize: '1rem'
            }}>
              1
            </span>
            <h4 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '700', color: 'var(--text-primary)' }}>
              "缩量下跌"产生的虚假负值
            </h4>
          </div>
          <div style={{ color: 'var(--text-secondary)', lineHeight: '1.8', marginBottom: '12px' }}>
            <p style={{ margin: '0 0 8px' }}>
              <strong>OBV 的一个缺陷是：</strong>不管跌多少，只要收盘价低一分钱，当天的成交量就会全部计为负数。
            </p>
            <div style={{
              background: 'var(--bg-secondary)',
              padding: '12px',
              borderRadius: '8px',
              marginTop: '12px',
              borderLeft: '3px solid var(--up)'
            }}>
              <div style={{ marginBottom: '8px', fontWeight: '600', color: 'var(--up-ink)' }}>庄家套路：</div>
              <div style={{ color: 'var(--up-ink)' }}>股价小幅阴跌，每天只跌 0.5%，但持续一周。</div>
              <div style={{ marginTop: '12px', marginBottom: '8px', fontWeight: '600', color: 'var(--up-ink)' }}>OBV 表现：</div>
              <div style={{ color: 'var(--up-ink)' }}>OBV 线会连跌 5 天，看起来很吓人。</div>
              <div style={{ marginTop: '12px', marginBottom: '8px', fontWeight: '600', color: 'var(--down-ink)' }}>识别真相：</div>
              <div style={{ color: 'var(--down-ink)' }}>看成交量柱状图（VOL）。如果这 5 天的成交量都非常萎缩（地量），说明只有少量恐慌盘被吓出来，主力的大资金根本没动。这种 OBV 的下降是"虚胖"，一旦洗盘结束，股价会迅速收复失地。</div>
            </div>
          </div>
        </div>

        <div style={{
          background: 'var(--bg-card)',
          border: '2px solid var(--border-subtle)',
          borderRadius: '12px',
          padding: '20px',
          marginBottom: '16px'
        }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            marginBottom: '12px',
            paddingBottom: '12px',
            borderBottom: '2px solid var(--bg-secondary)'
          }}>
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '32px',
              height: '32px',
              background: 'var(--up)',
              color: 'var(--on-accent)',
              borderRadius: '8px',
              fontWeight: '700',
              fontSize: '1rem'
            }}>
              2
            </span>
            <h4 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '700', color: 'var(--text-primary)' }}>
              "急跌洗盘"与"OBV 支撑点"
            </h4>
          </div>
          <div style={{ color: 'var(--text-secondary)', lineHeight: '1.8', marginBottom: '12px' }}>
            <div style={{
              background: 'var(--bg-secondary)',
              padding: '12px',
              borderRadius: '8px',
              marginTop: '12px',
              borderLeft: '3px solid var(--up)'
            }}>
              <div style={{ marginBottom: '8px', fontWeight: '600', color: 'var(--up-ink)' }}>现象：</div>
              <div style={{ color: 'var(--up-ink)' }}>庄家突然制造一根大阴线砸盘，OBV 瞬间出现一个巨大的负值断层。</div>
              <div style={{ marginTop: '12px', marginBottom: '8px', fontWeight: '600', color: 'var(--down-ink)' }}>识别真相：</div>
              <div style={{ color: 'var(--down-ink)' }}>看 OBV 是否跌破了前期的重要起爆点（低点）。</div>
              <div style={{ marginTop: '8px', padding: '8px', background: 'var(--system-green-light)', borderRadius: '6px', color: 'var(--down-ink)' }}>
                如果股价跌得很惨，但 OBV 指标依然稳在前期平台之上，这叫"量在价先"的逆向运用。说明早期的买入力量（正量能）太强，这一根阴线（负量能）根本无法撼动基本盘。这通常是"挖坑"动作。
              </div>
            </div>
          </div>
        </div>

        <div style={{
          background: 'var(--bg-card)',
          border: '2px solid var(--border-subtle)',
          borderRadius: '12px',
          padding: '20px',
          marginBottom: '16px'
        }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            marginBottom: '12px',
            paddingBottom: '12px',
            borderBottom: '2px solid var(--bg-secondary)'
          }}>
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '32px',
              height: '32px',
              background: 'var(--up)',
              color: 'var(--on-accent)',
              borderRadius: '8px',
              fontWeight: '700',
              fontSize: '1rem'
            }}>
              3
            </span>
            <h4 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '700', color: 'var(--text-primary)' }}>
              "长上影线"的试盘
            </h4>
          </div>
          <div style={{ color: 'var(--text-secondary)', lineHeight: '1.8', marginBottom: '12px' }}>
            <div style={{
              background: 'var(--bg-secondary)',
              padding: '12px',
              borderRadius: '8px',
              marginTop: '12px',
              borderLeft: '3px solid var(--up)'
            }}>
              <div style={{ marginBottom: '8px', fontWeight: '600', color: 'var(--up-ink)' }}>现象：</div>
              <div style={{ color: 'var(--up-ink)' }}>有时候股价盘中冲高回落，收盘微跌。</div>
              <div style={{ marginTop: '12px', marginBottom: '8px', fontWeight: '600', color: 'var(--up-ink)' }}>OBV 表现：</div>
              <div style={{ color: 'var(--up-ink)' }}>记为负值。</div>
              <div style={{ marginTop: '12px', marginBottom: '8px', fontWeight: '600', color: 'var(--down-ink)' }}>识别真相：</div>
              <div style={{ color: 'var(--down-ink)' }}>
                这种带有长上影线的微跌，如果伴随较大的成交量，其实是庄家在向上试盘（看上面的抛压大不大）。虽然 OBV 记了负数，但本质上是多头在探测高位，为后面的真突破做准备。
              </div>
            </div>
          </div>
        </div>

        <div style={{
          background: 'var(--bg-card)',
          border: '2px solid var(--border-subtle)',
          borderRadius: '12px',
          padding: '20px'
        }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            marginBottom: '12px',
            paddingBottom: '12px',
            borderBottom: '2px solid var(--bg-secondary)'
          }}>
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '32px',
              height: '32px',
              background: 'var(--up)',
              color: 'var(--on-accent)',
              borderRadius: '8px',
              fontWeight: '700',
              fontSize: '1rem'
            }}>
              4
            </span>
            <h4 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '700', color: 'var(--text-primary)' }}>
              "涨停开盘、随即炸板"的试盘
            </h4>
          </div>
          <div style={{ color: 'var(--text-secondary)', lineHeight: '1.8' }}>
            <p style={{ margin: '0 0 16px' }}>
              这种<strong>"涨停开盘、随即炸板"</strong>的操作，是短线实战中最经典、也最凶狠的试盘手段之一。配合 OBV 指标去观察，能让你瞬间看清这是"庄家撤退"还是"暴力洗盘"。
            </p>

            <div style={{ marginBottom: '20px' }}>
              <div style={{ fontWeight: '600', color: 'var(--text-primary)', marginBottom: '12px', fontSize: '1rem' }}>
                1. 这种试盘的本质：测试"天花板"有多硬
              </div>
              <div style={{
                background: 'var(--bg-secondary)',
                padding: '16px',
                borderRadius: '8px',
                borderLeft: '3px solid var(--accent)'
              }}>
                <p style={{ margin: '0 0 12px', color: 'var(--text-primary)' }}>
                  庄家之所以敢拉到涨停再打开，主要有三个目的：
                </p>
                <ul style={{ margin: 0, paddingLeft: '20px', color: 'var(--text-secondary)', lineHeight: '1.8' }}>
                  <li><strong>测压力：</strong>看在涨停板那个位置，到底有多少"潜伏盘"和"套牢盘"想逃跑。如果炸板后抛压如潮，庄家就会顺势下砸继续洗盘。</li>
                  <li><strong>引跟风：</strong>看市场上的短线资金对这只票的"兴奋度"够不够。</li>
                  <li><strong>换手：</strong>在高位把一些不坚定的散户筹码"洗"给另一批看好的散户，提高市场的平均持仓成本。</li>
                </ul>
              </div>
            </div>

            <div style={{ marginBottom: '20px' }}>
              <div style={{ fontWeight: '600', color: 'var(--text-primary)', marginBottom: '12px', fontSize: '1rem' }}>
                2. 实战中的量价组合：真试盘 vs 真出货
              </div>
              <p style={{ margin: '0 0 12px', color: 'var(--text-secondary)' }}>
                遇到"炸板"，你要立刻看当天的量价表现：
              </p>
              <TableWrap label="量价组合信号" className="tp-table">
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
                  <thead>
                    <tr style={{ background: 'var(--bg-secondary)', borderBottom: '2px solid var(--border-subtle)' }}>
                      <th style={{ padding: '12px', textAlign: 'left', fontWeight: '700', color: 'var(--text-primary)' }}>现象</th>
                      <th style={{ padding: '12px', textAlign: 'left', fontWeight: '700', color: 'var(--text-primary)' }}>OBV 表现</th>
                      <th style={{ padding: '12px', textAlign: 'left', fontWeight: '700', color: 'var(--text-primary)' }}>真实意图</th>
                      <th style={{ padding: '12px', textAlign: 'left', fontWeight: '700', color: 'var(--text-primary)' }}>结论</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      {
                        phenomenon: '炸板后高位横盘',
                        obv: 'OBV 持续走高',
                        intent: '说明炸板释放的筹码很快被新资金接走了',
                        conclusion: '真试盘，后市大涨'
                      },
                      {
                        phenomenon: '炸板后一路走低',
                        obv: 'OBV 掉头向下',
                        intent: '庄家利用涨停吸引散户入场，然后自己大肆派发',
                        conclusion: '真出货，快跑'
                      },
                      {
                        phenomenon: '炸板后缩量震荡',
                        obv: 'OBV 平稳',
                        intent: '庄家在观察市场反应，既不抢筹也不砸盘',
                        conclusion: '继续观察'
                      }
                    ].map((row, index) => (
                      <tr
                        key={index}
                        style={{
                          borderBottom: '1px solid var(--border-subtle)',
                          background: index % 2 === 0 ? 'var(--bg-card)' : 'var(--bg-secondary)'
                        }}
                      >
                        <td style={{ padding: '12px', color: 'var(--text-secondary)' }}>{row.phenomenon}</td>
                        <td style={{ padding: '12px', color: 'var(--text-secondary)' }}>{row.obv}</td>
                        <td style={{ padding: '12px', color: 'var(--text-secondary)' }}>{row.intent}</td>
                        <td style={{
                          padding: '12px',
                          fontWeight: '600',
                          color: row.conclusion.includes('大涨') ? 'var(--down-ink)' : row.conclusion.includes('快跑') ? 'var(--up-ink)' : 'var(--warm-ink)'
                        }}>
                          {row.conclusion}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            </div>

            <div>
              <div style={{ fontWeight: '600', color: 'var(--text-primary)', marginBottom: '12px', fontSize: '1rem' }}>
                3. 如何利用 OBV 破解"炸板"骗局？
              </div>
              <p style={{ margin: '0 0 12px', color: 'var(--text-secondary)', fontWeight: '600' }}>
                这是最关键的技巧：看"炸板"当天的 OBV 增量与之后几天的回撤比例。
              </p>

              <div style={{
                background: 'var(--system-green-light)',
                padding: '16px',
                borderRadius: '8px',
                marginBottom: '16px',
                borderLeft: '4px solid var(--down)'
              }}>
                <div style={{ fontWeight: '700', color: 'var(--down-ink)', marginBottom: '8px' }}>
                  强势洗盘逻辑：
                </div>
                <div style={{ color: 'var(--down-ink)', lineHeight: '1.8', marginBottom: '12px' }}>
                  如果炸板当天放出了近期"天量"，OBV 瞬间跳升一个大台阶。接下来的 2-3 天，股价虽然在回调，但 OBV 指标仅仅是小幅回落，依然停留在那个高台阶上。
                </div>
                <div style={{
                  background: 'var(--bg-card)',
                  padding: '12px',
                  borderRadius: '6px',
                  color: 'var(--down-ink)',
                  fontWeight: '600'
                }}>
                  含义：这意味着炸板那天"进去的钱"远多于后来"出来的钱"。那天的巨量是庄家在接货，而不是出货。
                </div>
              </div>

              <div style={{
                background: 'var(--system-red-light)',
                padding: '16px',
                borderRadius: '8px',
                borderLeft: '4px solid var(--up)'
              }}>
                <div style={{ fontWeight: '700', color: 'var(--up-ink)', marginBottom: '8px' }}>
                  弱势出货逻辑：
                </div>
                <div style={{ color: 'var(--up-ink)', lineHeight: '1.8' }}>
                  如果炸板后，接下来的几天 OBV 迅速跌回到了起涨点。
                </div>
                <div style={{
                  background: 'var(--bg-card)',
                  padding: '12px',
                  borderRadius: '6px',
                  color: 'var(--up-ink)',
                  fontWeight: '600',
                  marginTop: '12px'
                }}>
                  含义：说明那天冲进去的全是散户，庄家已经把货全部甩给你们了。
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
  )
}
