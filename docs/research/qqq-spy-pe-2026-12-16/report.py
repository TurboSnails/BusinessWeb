from pathlib import Path
import csv
D=Path(__file__).parent
def rows(name):
    with (D/name).open() as f:return list(csv.DictReader(f))
m=rows('monthly.csv')
a=rows('strategies.csv')
def table(cols,lines):
    return '<table><thead><tr>'+''.join('<th>'+k+'</th>' for k in cols)+'</tr></thead><tbody>'+''.join('<tr>'+''.join('<td>'+str(v)+'</td>' for v in row)+'</tr>' for row in lines)+'</tbody></table>'
events=[]
next_i=0
for i,r in enumerate(m[:229]):
    if i>=next_i and r['gap_state']=='high':
        next_i=i+12
        events.append([r['signal_date'][:7],r['entry_date'],f"{float(r['gap_pct']):.1%}",f"{float(r['spy_fwd_12m_ann']):+.2%}",f"{float(r['qqq_fwd_12m_ann']):+.2%}"])
assert len(events)==7
chart='<svg viewBox="0 0 960 157" role="img" aria-label="高位分位首次出现在2018年"><rect width="960" height="25" fill="#fde7d5"/>'
for i,r in enumerate(m):
    p=float(r['gap_pct'])
    chart+=f'<rect x="{4*i}" y="{125*(1-p)}" width="3.8" height="{125*p}" fill="{("#b64718" if p>=.8 else "#19776e")}"><title>{r["signal_date"][:7]} · {p:.1%}</title></rect>'
    if r['signal_date'][5:7]=='01' and int(r['signal_date'][:4])%2==1:
        chart+=f'<text x="{4*i}" y="148" font-size="15">{r["signal_date"][:4]}</text>'
chart+='</svg>'
names={'spy_hold':'持有 SPY','timing':'高位减半','static_timing':'固定 90.42% SPY，其余短债','rotation':'QQQ / SPY 轮动','balanced':'固定各半','static_rotation':'固定 60% QQQ、40% SPY'}
perf=table(['策略','年化收益','最大回撤'],[[name,f"{float(r['cagr']):.2%}",f"{float(r['mdd']):.2%}"] for k,name in names.items() for r in a if (r['signal'],r['period'],r['strategy'])==('gap','all',k)])
(D/'report.html').write_text(f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QQQ 与 SPY 的估值差</title>
<style>body{{margin:4vw auto;padding:0 5%;max-width:840px;color:#19313b;background:#fafaf7;font:16px/1.75 system-ui}}h1,h2{{line-height:1.4}}h2{{margin-top:2em}}header,b,a{{color:#12685e}}th,td{{text-align:right;padding:7px 4px;border-bottom:1px solid #ccd7d6;font-variant-numeric:tabular-nums}}th:first-child,td:first-child{{text-align:left}}table{{width:100%;border-collapse:collapse}}aside{{background:#e7f2ee;padding:18px}}small,footer{{color:#50616a}}@media(max-width:540px){{table{{font-size:12px}}body{{padding:0 3%}}}}</style>
<header>策略审核　/　2006.12 — 2026.11　/　240 个月</header>
<h1>QQQ 与 SPY 的估值差能预警大盘高估吗？</h1>
<aside><b>未通过择时检验。</b> 高位后一年 SPY 平均上涨 14.39%，其余月份为 11.52%。两组相差 +2.87 个百分点，12 个月区块自助抽样的 95% 区间为 −8.95 至 +15.17 个百分点。亏损频率分别为 19.57% 和 16.39%。收益和亏损频率都没有显示稳定的预测能力。</aside>
<h2>高位信号集中在后半段</h2>
<p>每月用纳斯达克 100 PE 减标普 500 PE，与此前 120 个月比较。橙色表示达到第 80 百分位。图中展示用于交易的信号月，悬停可见读数。</p>{chart}
<p>首次高位出现在 2018 年 1 月。只看 2017 年起的收益，高位后一年回报比其余月份低 2.00 个百分点，方向与全样本相反，95% 区间仍跨零。改用 5 年窗口，高位后一年平均涨 16.44%，其余月份涨 10.41%。用 PE 比值替代差值，分别为 14.17% 和 11.67%。主信号看未来三年，年化均值分别为 13.99% 和 11.95%。</p>
<h2>隔一个月末成交，扣除交易成本</h2>
<p>高位减半策略平时持有 SPY，高位时把一半换成短债。轮动策略在高位全持 SPY，低于或等于第 20 百分位时全持 QQQ，其他月份各半。每月再平衡，买卖每边各计 0.1%，回撤按月末净值计算。</p>{perf}
<p>两种策略均跑输按各自平均仓位构造的固定组合。平均仓位是事后归因基准。2017 年起减半策略将月末最大回撤从 23.93% 降至 16.67%，年化也从 14.45% 降至 11.93%。</p>
<h2>46 个高位月份，去重后只剩 7 次</h2>
<p>从首个高位开始，持有期内跳过新信号，满 12 个月再接受下一次高位。下表是成交后一年含分红收益，不扣策略费用。</p>
{table(['信号月','成交日','分位','SPY','QQQ'],events)}
<h2>数据边界</h2><p>使用 World PE Ratio 的<a href="https://worldperatio.com/index/nasdaq-100/">纳斯达克 100</a>和<a href="https://worldperatio.com/index/sp-500/">标普 500</a>月度估值代理，无法核实逐期披露时间和亏损股处理。2009 年 6 月该来源的标普 PE 约 14 倍，<a href="https://www.multpl.com/s-p-500-pe-ratio/table/by-month">Multpl</a> 为 123.32 倍。不能视为严格的 ETF 历史 TTM 检验。收益使用 Yahoo Finance 复权收盘价和 Kenneth French RF，最后一个月短债采用 BIL。分段属于历史复盘。</p>
<footer>2026-12-16　·　本分析由 AI 基于公开信息整理生成，仅供参考，不构成任何投资建议或个股推荐。</footer></html>""")
