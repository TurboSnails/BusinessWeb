"""Render the audited frozen run, with native SVG for offline reading."""
from audit import *
def pct(x):return f'{x:.2%}'.replace('-','−')
def table(columns,lines):
    return '<div class="scroll"><table><thead><tr>'+''.join(f'<th>{k}</th>' for k in columns)+'</tr></thead><tbody>'+''.join('<tr>'+''.join(f'<td>{x}</td>' for x in row)+'</tr>' for row in lines)+'</tbody></table></div>'
def path(w):
    peak=nav=1
    vals=[0]
    for r in simulate(w)[-1]:
        nav*=1+r
        peak=max(peak,nav)
        vals.append(nav/peak-1)
    return vals
def chart():
    out=['<svg viewBox="0 0 900 270" role="img" aria-label="月末回撤对比。互联网泡沫和金融危机期间均线策略明显减轻回撤。">']
    for y in [0,20,40,60]:
        z=12+3.65*y
        out.append(f'<path d="M48 {z}H885" stroke="#d7dfda"/><text x="2" y="{z+5}">{-y}%</text>')
    for i in range(0,394,48):
        out.append(f'<text x="{48+i*2.12}" y="257" text-anchor="middle">{d[e[i]][:4]}</text>')
    for w,color in [(hold,'#aa5633'),(W,'#00756a')]:
        points=' '.join(f'{48+i*2.12:.1f},{12-v*365:.2f}' for i,v in enumerate(path(w)))
        out.append(f'<polyline points="{points}" stroke="{color}" stroke-width="2.2" fill="none" />')
    return ''.join(out)+'</svg>'
def stats(name,w):
    c,dd,vol,t,_=simulate(w)
    return [name,pct(statistics.mean(w)),pct(c),pct(dd),pct(vol)]
def periods():
    for lo,hi in [(0,153),(153,274),(274,393),(153,393)]:
        a,b=(simulate(w,lo,hi) for w in (W,hold))
        yield [months[lo]+' 至 '+months[hi-1],pct(a[0]),pct(b[0]),pct(a[1]),pct(b[1])]
def tests():
    for days in (100,150,200,250):
        line=[str(days)+' 日']
        for cut in (.25,.5,.75,1):
            c,dd,*_=simulate(weights(days,cut))
            line.append(pct(c)+' / '+pct(dd))
        yield line
def variant(label,w,cost=.001):
    c,dd,*_=simulate(w,cost=cost)
    return [label,pct(c),pct(dd)]
top=table(['策略','平均股票仓位','年化收益','最大回撤','年化波动'],[stats('200 日线减半',W),stats('持有 SPY',hold),stats('固定同仓位',fixed),stats('固定八成股票',[.8]*393)])
segments=table(['收益期','均线年化','持有年化','均线回撤','持有回撤'],periods())
grid=table(['均线 / 减仓幅度','减 25%','减 50%','减 75%','全部卖出'],tests())
sensitivity=table(['仅改变一项条件','年化收益','最大回撤'],[variant('基准规则',W),variant('连续两次确认后恢复',weights(exit_rule=1)),variant('升至均线 101% 后恢复',weights(exit_rule=2)),variant('复权价计算均线',weights(px=adj)),variant('交易成本为零',W,0),variant('单边成本 0.3%',W,.003)])
(D/'report.html').write_text(f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SPY 200 日均线风控审核</title>
<style>body{{background:#f8f8f3;color:#172f3a;font:16px/1.75 system-ui;max-width:920px;margin:auto;padding:3% 5%}}header,b,a,summary{{color:#006e64}}header{{letter-spacing:.05em;font-size:14px}}h1,h2{{line-height:1.4}}h2{{margin-top:1.7em}}aside{{padding:16px 20px;background:#e2f1e9;border-left:4px solid #00756a}}table{{width:100%;border-collapse:collapse;white-space:nowrap;font-variant-numeric:tabular-nums}}td,th{{padding:.52em;text-align:right;border-bottom:1px solid #cbd7d3}}td:first-child,th:first-child{{text-align:left}}th{{color:#46616c;font-size:.9em}}.scroll{{overflow:auto}}summary{{cursor:pointer;font-weight:600}}details{{margin:1em 0}}svg{{display:block;margin-top:1em;fill:#59717b;font-size:14px}}small,footer{{color:#53686e}}@media(max-width:650px){{body{{padding:3%}}table{{font-size:13px}}h1{{font-size:1.6em}}}}</style>
<header>SPY　/　1994.03 — 2026.11　/　393 个月　·　Claude 回测，Codex 审核</header>
<h1>跌破 200 日均线后减半，最大回撤缩小约 21 个百分点</h1>
<aside>全期年化收益 10.66%，持有 SPY 为 10.69%。2017 年起，均线策略年化落后 1.56 个百分点。长期回撤改善较为一致，收益取决于市场阶段和交易成本。</aside>
<h2>回撤何时改善？</h2>
<b>━ 200 日线减半</b>　<span style="color:#aa5633">━ 持有 SPY</span>　<small>每月末净值相对历史峰值</small>
{chart()}
{top}
<p>同仓位对照使用全期平均股票权重，每月再平衡，只用于事后归因。按每日收盘价复核，最大回撤约为 −33.48% 和 −55.19%，峰谷为 2007-10-09 至 2009-03-09。短债月收益按交易日等比摊分，日度值为估算，未覆盖盘中低点。</p>
<h2>三段历史与最近 20 年复核</h2>
{segments}
<small>前三行互不重叠，末行与后两段重叠。每段保留历史信号，独立计建仓费。2000–2002 年区间内最大回撤从 44.73% 降至 26.87%，2020 年从 19.45% 降至 13.73%，2022 年从 23.93% 降至 18.66%。</small>
<h2>23 段减仓中，3 段跑赢持有</h2>
<p>以减仓日至恢复满仓日为一段，计入进出成本。最重要的两段均持续超过一年。在短期跌破后迅速反弹的行情里，减仓往往拖累收益。</p>
<table><tr><th>跑赢持有的区间</th><th>月数</th><th>策略累计</th><th>SPY 累计</th></tr>
<tr><td>2000.10 至 2003.04</td><td>30</td><td>−14.74%</td><td>−33.38%</td></tr>
<tr><td>2007.11 至 2009.06</td><td>19</td><td>−18.09%</td><td>−35.50%</td></tr>
<tr><td>2022.04 至 2023.01</td><td>9</td><td>+1.16%</td><td>−0.05%</td></tr></table>
<p><a href="main_events.csv">查看全部 23 段交易</a></p>
<h2>均线长度与减仓幅度</h2>
<p>四种均线、四档减仓幅度和三种恢复规则共 48 组。全期 48 组均缩小回撤，5 组年化收益超过持有。2017 年起，48 组年化收益均落后持有。<a href="sensitivity.csv">全部参数与分段结果</a></p>
<p>每格为年化收益 / 月末最大回撤。这里均在首次月度观察回到均线或以上时恢复全仓。各行使用相同交易日期，未按结果选择主参数。</p>
{grid}
<details open><summary>恢复条件、趋势价格与成本敏感性</summary>{sensitivity}</details>
<h2>执行与证据边界</h2>
<p>每月最后交易日收盘时交易，使用前一个交易日的 SPY 收盘价与含该日在内的 200 日简单均线比较。低于时持有 50% SPY 和 50% 短债，否则全仓 SPY。按月再平衡，含初始建仓，买卖每边按 0.1% 计费，未计税。用拆股调整收盘价生成信号，含分红复权价计算收益。</p>
<p>日线来自 Yahoo Finance，短债使用 <a href="https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/Data_Library/f-f_factors.html">Kenneth French RF</a>，最后一个月以 BIL 复权收益代替。样本从 1993 年开始预热，所有均线共用同一回测区间。最近 20 年已用于前轮研究，历史复盘无法替代独立的未来验证。不同参数共享行情，不能当作独立样本。</p>
<footer>2026-12-16　·　本分析由 AI 基于公开信息整理生成，仅供参考，不构成任何投资建议或个股推荐。</footer></html>""")
