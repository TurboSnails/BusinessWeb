import React from 'react'
import { TableWrap } from '../../components/ui'

/** 三、实战执行方案 */
export function ChapterExecution(): JSX.Element {
  return (
  <section id="execution" style={{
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
      三、实战执行方案
    </h2>

    <div style={{ marginBottom: '24px' }}>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px' }}>
        📋 每日开盘前30秒检查清单
      </h3>
      <div style={{
        background: 'var(--bg-secondary)',
        padding: '20px',
        borderRadius: '12px',
        border: '2px solid var(--border-subtle)',
        fontFamily: 'monospace',
        fontSize: '0.85rem',
        lineHeight: '1.8',
        overflowX: 'auto'
      }}>
        <div style={{ color: 'var(--accent)', marginBottom: '8px' }}># 伪代码逻辑</div>
        <div style={{ color: 'var(--text-secondary)', marginBottom: '8px' }}>def 今日策略():</div>
        <div style={{ paddingLeft: '20px', marginBottom: '8px' }}>
          <span style={{ color: 'var(--text-tertiary)' }}>连板率</span> = <span style={{ color: 'var(--down-ink)' }}>统计连板率()</span>
        </div>
        <div style={{ paddingLeft: '20px', marginBottom: '8px' }}>
          <span style={{ color: 'var(--text-secondary)' }}>if</span> <span style={{ color: 'var(--text-tertiary)' }}>连板率</span> {'<'} <span style={{ color: 'var(--warm-ink)' }}>25</span>:  <span style={{ color: 'var(--text-secondary)' }}># 市场冰点</span>
        </div>
        <div style={{ paddingLeft: '40px', marginBottom: '8px', color: 'var(--down-ink)' }}>
          return "冰点破冰模式 - 新题材首板+机构加持"
        </div>
        <div style={{ paddingLeft: '20px', marginBottom: '8px' }}>
          <span style={{ color: 'var(--text-secondary)' }}>elif</span> <span style={{ color: 'var(--warm-ink)' }}>25</span> {'<='} <span style={{ color: 'var(--text-tertiary)' }}>连板率</span> {'<='} <span style={{ color: 'var(--warm-ink)' }}>45</span>:  <span style={{ color: 'var(--text-secondary)' }}># 市场回暖</span>
        </div>
        <div style={{ paddingLeft: '40px', marginBottom: '8px', color: 'var(--down-ink)' }}>
          return "龙头+OBV模式 - 龙头股回踩支撑"
        </div>
        <div style={{ paddingLeft: '20px', marginBottom: '8px' }}>
          <span style={{ color: 'var(--text-secondary)' }}>elif</span> <span style={{ color: 'var(--text-tertiary)' }}>连板率</span> {'>'} <span style={{ color: 'var(--warm-ink)' }}>45</span>:  <span style={{ color: 'var(--text-secondary)' }}># 市场高潮</span>
        </div>
        <div style={{ paddingLeft: '40px', marginBottom: '8px', color: 'var(--up-ink)' }}>
          return "防守模式 - 空仓或只做龙头低吸"
        </div>
        <div style={{ paddingLeft: '20px' }}>
          <span style={{ color: 'var(--text-secondary)' }}>else</span>:
        </div>
        <div style={{ paddingLeft: '40px', color: 'var(--text-tertiary)' }}>
          return "观望模式 - 等待明确信号"
        </div>
      </div>
    </div>

    {/* 选股池初步筛选 */}
    <div style={{ marginBottom: '24px' }}>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px' }}>
        📋 选股池初步筛选（盘后必做）
      </h3>
      <div style={{
        background: 'var(--system-green-light)',
        padding: '16px',
        borderRadius: '8px',
        marginBottom: '16px',
        borderLeft: '4px solid var(--down)'
      }}>
        <p style={{ margin: '0 0 12px', fontWeight: '600', color: 'var(--down-ink)', fontSize: '0.95rem' }}>
          体系未提及如何从全市场选出观察标的，建议建立"策略观察池"：
        </p>
        <div style={{ color: 'var(--down-ink)', lineHeight: '1.8', fontSize: '0.9rem' }}>
          <div style={{ marginBottom: '8px' }}>
            <strong>每日收盘后条件选股：</strong>
          </div>
          <ul style={{ margin: 0, paddingLeft: '20px' }}>
            <li>OBV创20日新高 + 成交量缩至1/3 + 板块热度前5</li>
            <li>建立"策略观察池"，避免盘中临时选股</li>
            <li>池内标的按"主攻型/跟随型/防守型"分类标记</li>
          </ul>
        </div>
      </div>
    </div>

    <div style={{ marginBottom: '24px' }}>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px' }}>
        🎯 三问买入法(优化优先级版)
      </h3>

      {/* 前提条件：情绪周期 */}
      <div style={{
        background: 'var(--accent-warm-soft)',
        padding: '16px',
        borderRadius: '8px',
        marginBottom: '16px',
        borderLeft: '4px solid var(--accent-warm)'
      }}>
        <p style={{ margin: '0 0 12px', fontWeight: '700', color: 'var(--warm-ink)' }}>
          ⚡ 前提条件：先判断情绪周期（精细化量化）
        </p>
        <div style={{
          background: 'color-mix(in srgb, var(--bg-card) 60%, transparent)',
          padding: '12px',
          borderRadius: '6px',
          marginBottom: '12px',
          fontSize: '0.85rem',
          color: 'var(--warm-ink)'
        }}>
          <strong>💡 优化建议：</strong>加入更多维度（涨跌家数比、昨日涨停表现、炸板率、封板成功率），形成<strong>情绪指数</strong>，提高周期判断的稳定性。
        </div>
        <TableWrap label="情绪周期指标" className="tp-table">
          <table style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: '0.85rem',
            background: 'var(--bg-card)',
            borderRadius: '6px',
            overflow: 'hidden'
          }}>
            <thead>
              <tr style={{ background: 'var(--accent-warm-soft)', borderBottom: '2px solid var(--accent-warm-soft)' }}>
                <th style={{ padding: '10px', textAlign: 'left', fontWeight: '700', color: 'var(--warm-ink)' }}>周期</th>
                <th style={{ padding: '10px', textAlign: 'left', fontWeight: '700', color: 'var(--warm-ink)' }}>量化指标</th>
                <th style={{ padding: '10px', textAlign: 'left', fontWeight: '700', color: 'var(--warm-ink)' }}>三问适用性</th>
              </tr>
            </thead>
            <tbody>
              {[
                {
                  cycle: '🧊 冰点期',
                  feature: '连板率<25% / 涨跌家数比<0.5 / 昨日涨停表现<0%',
                  apply: '✅ 最佳，三问筛选新题材首板'
                },
                {
                  cycle: '🌱 回暖期',
                  feature: '25%<连板率<45% / 涨跌家数比0.5-1.0 / 封板成功率>70%',
                  apply: '✅ 适用，三问筛选龙头回踩'
                },
                {
                  cycle: '🔥 主升期',
                  feature: '龙头连板 / 板块轮动 / 昨日涨停表现>5%',
                  apply: '⚠️ 谨慎，只做强势股低吸'
                },
                {
                  cycle: '⚡ 分歧期',
                  feature: '龙头断板 / 炸板率>30% / 情绪分歧',
                  apply: '✅ 适用，老龙头修复策略'
                },
                {
                  cycle: '❄️ 退潮期',
                  feature: '连板率持续下降 / 跌停数>涨停数',
                  apply: '❌ 不适用，空仓观望'
                }
              ].map((row, index) => (
                <tr key={index} style={{ borderBottom: '1px solid var(--accent-warm-soft)' }}>
                  <td style={{ padding: '8px 10px', fontWeight: '600', color: 'var(--warm-ink)' }}>{row.cycle}</td>
                  <td style={{ padding: '8px 10px', color: 'var(--warm-ink)', fontSize: '0.8rem' }}>{row.feature}</td>
                  <td style={{ padding: '8px 10px', color: 'var(--warm-ink)' }}>{row.apply}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <p style={{ margin: '12px 0 0', fontSize: '0.85rem', color: 'var(--warm-ink)' }}>
          <strong>记住：</strong>冰点/回暖/分歧期是进攻窗口，退潮期再好的标的也别碰！
        </p>
      </div>

      <div style={{
        background: 'var(--accent-soft)',
        padding: '20px',
        borderRadius: '12px',
        borderLeft: '4px solid var(--accent)',
        marginBottom: '16px'
      }}>
        <div style={{
          background: 'color-mix(in srgb, var(--bg-card) 60%, transparent)',
          padding: '12px',
          borderRadius: '8px',
          marginBottom: '16px',
          border: '2px solid var(--accent)'
        }}>
          <p style={{ margin: 0, fontWeight: '700', color: 'var(--accent-ink)', fontSize: '0.95rem' }}>
            💡 优化后的优先级：先看板块强度 → 再看个股筹码 → 最后看盘面强度
          </p>
          <p style={{ margin: '8px 0 0', fontSize: '0.85rem', color: 'var(--accent-ink)' }}>
            理由：板块若不持续，个股难独立走强；筹码是持续性基础；强度是启动信号。
          </p>
        </div>
        <p style={{ margin: '0 0 16px', fontWeight: '600', color: 'var(--accent-ink)' }}>
          确认处于进攻窗口期后,按优化后的顺序问自己:
        </p>
        <div style={{ marginBottom: '16px' }}>
          <div style={{ fontWeight: '600', color: 'var(--text-primary)', marginBottom: '8px' }}>
            Q1: 板块强度够不够?（优先判断）
          </div>
          <div style={{ paddingLeft: '20px', color: 'var(--text-secondary)', lineHeight: '1.8' }}>
            <div>├─ 是否属于当前主流热点板块?</div>
            <div>├─ 板块是否有政策/事件催化?</div>
            <div>├─ 板块涨停家数≥3?</div>
            <div>└─ 板块是否具备持续性（持续时间+空间）?</div>
          </div>
        </div>
        <div style={{ marginBottom: '16px' }}>
          <div style={{ fontWeight: '600', color: 'var(--text-primary)', marginBottom: '8px' }}>
            Q2: 个股筹码是否干净?（基础验证）
          </div>
          <div style={{ paddingLeft: '20px', color: 'var(--text-secondary)', lineHeight: '1.8' }}>
            <div>├─ 没人卖了吗? 成交量缩到近期1/3以下?</div>
            <div>├─ 资金回来了吗? OBV是否翘头向上?</div>
            <div>├─ 筹码集中度是否提高? 主力是否在吸筹?</div>
            <div>└─ 是否出现地量(近20日最低)?</div>
          </div>
        </div>
        <div style={{ marginBottom: '16px' }}>
          <div style={{ fontWeight: '600', color: 'var(--text-primary)', marginBottom: '8px' }}>
            Q3: 盘面是否强势?（启动信号）
          </div>
          <div style={{ paddingLeft: '20px', color: 'var(--text-secondary)', lineHeight: '1.8' }}>
            <div>├─ 是否板块内涨幅靠前(前3)?</div>
            <div>├─ 封单是否强劲? 换手是否充分(15-30%)?</div>
            <div>└─ 是否有龙头特征(涨停时间早、身位优势)?</div>
          </div>
        </div>
        <div style={{
          background: 'var(--bg-card)',
          padding: '12px',
          borderRadius: '8px',
          marginTop: '16px',
          border: '2px solid var(--accent)'
        }}>
          <div style={{ fontWeight: '700', color: 'var(--accent-ink)', marginBottom: '4px' }}>
            如果三个问题都是"是" → 符合买入条件
          </div>
          <div style={{ color: 'var(--up-ink)' }}>
            如果任何一个是"否" → 继续等待或放弃
          </div>
        </div>
      </div>
    </div>

    {/* 三问量化验证标准 */}
    <div style={{ marginBottom: '24px' }}>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px' }}>
        📋 三问量化验证标准
      </h3>
      <div style={{
        background: 'var(--system-green-light)',
        padding: '20px',
        borderRadius: '12px',
        borderLeft: '4px solid var(--down)'
      }}>
        <p style={{ margin: '0 0 16px', fontWeight: '600', color: 'var(--down-ink)' }}>
          将三问转化为可量化的具体指标：
        </p>
        <TableWrap label="三问量化指标" className="tp-table">
          <table style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: '0.9rem',
            background: 'var(--bg-card)',
            borderRadius: '8px',
            overflow: 'hidden'
          }}>
            <thead>
              <tr style={{ background: 'var(--system-green-light)', borderBottom: '2px solid var(--system-green-light)' }}>
                <th style={{ padding: '12px', textAlign: 'left', fontWeight: '700', color: 'var(--down-ink)', width: '25%' }}>三问</th>
                <th style={{ padding: '12px', textAlign: 'left', fontWeight: '700', color: 'var(--down-ink)' }}>量化标准</th>
              </tr>
            </thead>
            <tbody>
              {[
                { q: '题材新不新', check: '板块涨停家数≥3 / 有政策事件催化 / 连板率处于回升阶段' },
                { q: '筹码干不干净', check: '成交量<近期均量1/3 + OBV翘头 + 主力资金连续3日净流入' },
                { q: '盘面强不强', check: '板块内涨幅前3 + 封单比>10% + 换手率15-30%' }
              ].map((row, index) => (
                <tr key={index} style={{ borderBottom: '1px solid var(--system-green-light)' }}>
                  <td style={{ padding: '12px', fontWeight: '600', color: 'var(--down-ink)' }}>{row.q}</td>
                  <td style={{ padding: '12px', color: 'var(--down-ink)' }}>{row.check}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <div style={{
          marginTop: '16px',
          padding: '12px',
          background: 'var(--bg-card)',
          borderRadius: '8px',
          border: '2px solid var(--down)'
        }}>
          <div style={{ fontWeight: '700', color: 'var(--down-ink)', marginBottom: '8px' }}>
            💡 核心逻辑：
          </div>
          <div style={{ color: 'var(--down-ink)', fontSize: '0.95rem' }}>
            "看板块定方向，看量价判筹码，看热度定仓位"
          </div>
        </div>
      </div>
    </div>

    {/* 出场策略 */}
    <div style={{ marginBottom: '24px' }}>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px' }}>
        🚪 出场策略（主动止盈+被动止损）
      </h3>
      <div style={{
        background: 'var(--accent-warm-soft)',
        padding: '16px',
        borderRadius: '8px',
        marginBottom: '16px',
        borderLeft: '4px solid var(--accent-warm)'
      }}>
        <p style={{ margin: '0 0 12px', fontWeight: '600', color: 'var(--warm-ink)', fontSize: '0.95rem' }}>
          当前强调"顶背离预警""放量不涨卖出"，建议更明确区分：
        </p>
        <TableWrap label="背离信号识别" className="tp-table">
          <table style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: '0.9rem',
            background: 'var(--bg-card)',
            borderRadius: '8px',
            overflow: 'hidden'
          }}>
            <thead>
              <tr style={{ background: 'var(--accent-warm-soft)', borderBottom: '2px solid var(--accent-warm-soft)' }}>
                <th style={{ padding: '12px', textAlign: 'left', fontWeight: '700', color: 'var(--warm-ink)' }}>出场类型</th>
                <th style={{ padding: '12px', textAlign: 'left', fontWeight: '700', color: 'var(--warm-ink)' }}>触发条件</th>
                <th style={{ padding: '12px', textAlign: 'left', fontWeight: '700', color: 'var(--warm-ink)' }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {[
                {
                  type: '主动止盈',
                  trigger: '3日不创新高 / 板块退潮 / 顶背离预警',
                  action: '减半仓或清仓'
                },
                {
                  type: '移动止盈',
                  trigger: '收盘价跌破5日线 / 跌破10日线',
                  action: '减半仓 / 清仓'
                },
                {
                  type: '被动止损',
                  trigger: '破关键支撑位(20日线) / 单笔亏损≥5%',
                  action: '立即平仓'
                },
                {
                  type: '时间止损',
                  trigger: '买入后3天不涨反跌',
                  action: '无条件止损'
                }
              ].map((row, index) => (
                <tr key={index} style={{ borderBottom: '1px solid var(--accent-warm-soft)' }}>
                  <td style={{ padding: '12px', fontWeight: '600', color: 'var(--warm-ink)' }}>{row.type}</td>
                  <td style={{ padding: '12px', color: 'var(--warm-ink)' }}>{row.trigger}</td>
                  <td style={{ padding: '12px', fontWeight: '600', color: 'var(--up-ink)' }}>{row.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </div>
    </div>

    <div>
      <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '16px' }}>
        💰 仓位管理铁律
      </h3>
      <TableWrap label="仓位管理铁律" className="tp-table">
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
          <thead>
            <tr style={{ background: 'var(--bg-secondary)', borderBottom: '2px solid var(--border-subtle)' }}>
              <th style={{ padding: '12px', textAlign: 'left', fontWeight: '700', color: 'var(--text-primary)' }}>信号强度</th>
              <th style={{ padding: '12px', textAlign: 'left', fontWeight: '700', color: 'var(--text-primary)' }}>条件</th>
              <th style={{ padding: '12px', textAlign: 'center', fontWeight: '700', color: 'var(--text-primary)' }}>最大仓位</th>
              <th style={{ padding: '12px', textAlign: 'left', fontWeight: '700', color: 'var(--text-primary)' }}>分批建仓</th>
            </tr>
          </thead>
          <tbody>
            {[
              { strength: '五星满分', condition: '冰点+地量+OBV底背离+ROE高', position: '50%', method: '3:2分批' },
              { strength: '四星优秀', condition: '老热点+缩量+OBV翘头', position: '30%', method: '2:1分批' },
              { strength: '三星及格', condition: '弱转强或单一信号', position: '10-20%', method: '试探性建仓' },
              { strength: '其他情况', condition: '不符合以上任何条件', position: '0%', method: '空仓是策略' }
            ].map((row, index) => (
              <tr
                key={index}
                style={{
                  borderBottom: '1px solid var(--border-subtle)',
                  background: index % 2 === 0 ? 'var(--bg-card)' : 'var(--bg-secondary)'
                }}
              >
                <td style={{ padding: '12px', fontWeight: '600', color: 'var(--text-primary)' }}>{row.strength}</td>
                <td style={{ padding: '12px', color: 'var(--text-secondary)' }}>{row.condition}</td>
                <td style={{ padding: '12px', textAlign: 'center', color: 'var(--text-secondary)' }}>{row.position}</td>
                <td style={{ padding: '12px', color: 'var(--text-secondary)' }}>{row.method}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <div style={{
        background: 'var(--system-green-light)',
        padding: '16px',
        borderRadius: '8px',
        marginTop: '16px',
        borderLeft: '4px solid var(--down)'
      }}>
        <p style={{ margin: '0 0 8px', fontWeight: '600', color: 'var(--down-ink)' }}>
          <strong>仓位分配细则:</strong>
        </p>
        <div style={{ fontFamily: 'monospace', fontSize: '0.85rem', color: 'var(--down-ink)', lineHeight: '1.8' }}>
          <div>总资金: 100,000 RMB</div>
          <div style={{ marginTop: '8px' }}>底仓(40%): 长期持有ROE{'>'}15%的核心资产</div>
          <div>灵活仓(40%): 根据五大策略信号机动操作</div>
          <div>现金(20%): 永久保留,用于极端机会或止损后修复</div>
        </div>
      </div>

      {/* 简化仓位公式 */}
      <div style={{
        background: 'var(--accent-warm-soft)',
        padding: '16px',
        borderRadius: '8px',
        marginTop: '16px',
        borderLeft: '4px solid var(--accent-warm)'
      }}>
        <p style={{ margin: '0 0 12px', fontWeight: '700', color: 'var(--warm-ink)' }}>
          📋 简化仓位公式（易执行版）
        </p>
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '12px'
        }}>
          {[
            { signal: '五星信号', desc: '冰点+龙头+三重验证', position: '50%', color: 'var(--down-ink)' },
            { signal: '三星信号', desc: '单一验证通过', position: '10%', color: 'var(--warm-ink)' },
            { signal: '其他情况', desc: '不符合条件', position: '0%', color: 'var(--up-ink)' }
          ].map((item, index) => (
            <div
              key={index}
              style={{
                background: 'var(--bg-card)',
                padding: '12px',
                borderRadius: '8px',
                textAlign: 'center',
                border: `2px solid ${item.color}`
              }}
            >
              <div style={{ fontWeight: '700', color: item.color, fontSize: '1.2rem' }}>
                {item.position}
              </div>
              <div style={{ fontWeight: '600', color: 'var(--text-primary)', fontSize: '0.9rem', marginTop: '4px' }}>
                {item.signal}
              </div>
              <div style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', marginTop: '4px' }}>
                {item.desc}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  </section>
  )
}
