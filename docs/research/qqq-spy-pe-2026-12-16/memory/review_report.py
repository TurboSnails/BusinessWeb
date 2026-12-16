"""Build a standalone review from independently verified snapshots, for this run only."""
from audit import *
def table(headers,lines):
    return '<table><tr>'+''.join('<th>'+x+'</th>' for x in headers)+'</tr>'+''.join('<tr>'+''.join('<td>'+str(c)+'</td>' for c in r)+'</tr>' for r in lines)+'</table>'
def summary(lag):
    lines=[]
    for L,name in [(0,'持有 SPY'),(3,'3 个月'),(6,'6 个月'),(12,'12 个月'),(None,'仅均线')]:
        f=flags(lag,L)
        w=[1-.5*x for x in f]
        c,dd,_,_=portfolio(w)
        fixed=portfolio([statistics.mean(w)]*240)[0]
        lines.append([name,len(list(spans(f))),sum(f),f'{c:.2%}',f'{dd:.2%}',f'{fixed:.2%}'])
    return table(['预警期','段数','减仓月','年化','回撤','固定仓位年化'],lines)
def events(lag):
    f=flags(lag,6)
    c,dd,t,net=portfolio([1-.5*x for x in f])
    lines=[]
    for i,j in spans(f):
        rel=math.prod(net[i:j+2])/ret[j+1][0]-math.prod(r[0] for r in ret[i:j+1])
        lines.append([monthly[i]['entry_date'],monthly[j]['end_date'],j-i+1,f'{math.prod(r[0] for r in ret[i:j+1])-1:+.2%}',f'{100*rel:+.2f}'])
    return table(['减仓日','恢复日','月数','同期 SPY','收益差'],lines)
def bars():
    f=flags(0,6)
    out=[]
    for i,on in enumerate(f):
        if not on:continue
        r=ret[i][0]-1
        out.append(f'<div>{monthly[i]["return_month"]}<span><i style="left:{50+min(0,r*350):.2f}%;width:{abs(r*350):.2f}%;background:{"#ad4823" if r<0 else "#19786a"}"></i></span><strong>{r:+.2%}</strong></div>')
    return '<section>'+''.join(out)+'</section>'
(D/'report.html').write_text(f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>三因子预警期审核</title>
<style>body{{max-width:830px;margin:auto;padding:4% 5%;font:16px/1.75 system-ui;color:#19313b;background:#fafaf7}}h1,h2{{line-height:1.35}}h2{{margin-top:1.75em}}aside{{background:#e3f2ec;padding:1em}}header,b,a,summary{{color:#12685e}}table{{width:100%;border-collapse:collapse}}td,th{{padding:.45em;text-align:right;border-bottom:1px solid #cadad3}}td:first-child,th:first-child{{text-align:left}}summary{{cursor:pointer}}small,footer{{color:#52636b}}section,table{{font-variant-numeric:tabular-nums}}section div{{display:grid;grid-template-columns:5em 1fr 5em;gap:1em;align-items:center}}span{{position:relative;height:16px;background:linear-gradient(90deg,transparent 49.8%,#a4b6b3 50%,transparent 50.2%)}}i{{display:block;height:100%;position:absolute}}strong{{text-align:right}}@media(max-width:580px){{table{{font-size:12px}}body{{padding:3%}}td,th{{padding:.35em .16em}}}}</style>
<header>Claude 回测 · Codex 审核　/　2006.12 — 2026.11</header>
<h1>6 个月预警触发 5 次，只有 1 次跑赢持有</h1>
<aside>240 个月中持有半仓 11 个月。扣费年化 9.86%，低于持有 SPY 的 10.61%，两者月末最大回撤均为 50.78%。首次双高出现在 2018 年，未覆盖金融危机。</aside>
<h2>先预警，再等趋势确认</h2>
<p>SPY 的 PE 和 QQQ 减 SPY 的 PE 差同时达到此前 120 个月的第 80 百分位时预警。后续双高刷新期限。随后第 1 至第 6 个月末，如 SPY 收盘低于含当日在内的 200 个交易日简单均线，在下个月末把一半 SPY 换为短债。触发后预警用完，即使已过期也维持半仓，直到月末价格回到均线或以上，再于下个月末恢复满仓。按月再平衡，买卖每边计 0.1%，含初始建仓。</p>
{summary(0)}
<small>回撤均按月末净值计算。最后一列按各行全期平均股票权重固定配置，只用于收益归因。6 个月策略对应 97.71% SPY，余下为短债。</small>
<h2>减仓期间的 SPY 月度含分红回报</h2>
{bars()}
<p>2020 年 2 月末确认跌破，3 月末才减仓。3 月的下跌已计入满仓收益，随后 4 至 6 月的反弹只参与了一半。</p>
{events(0)}
<small>收益差为策略收益减去同期持有 SPY 的收益，单位为百分点，含恢复成本。正数代表减仓有利。</small>
<h2>趋势改用成交前一交易日</h2>
<p>估值仍来自此前月末。按成交月距预警月计算期限，最近一次可用的估值按 1 个月计。纯均线对照采用相同观察时间。</p>
{summary(1)}
<details><summary>查看提前更新趋势后 6 个月策略的 5 次交易</summary>{events(1)}</details>
<p>两种观察时间下，3、6、12 个月策略均未超过持有 SPY 或各自同仓位的固定组合。预警期高度重叠，不能把不同期限当作独立证据。前几轮已使用同一组数据，本轮属于历史复盘。2017 年起，主规则 6 个月预警年化 12.90%，最大回撤 −20.43%。同期纯均线年化 13.12%，最大回撤 −19.45%。</p>
<p>估值来自 World PE Ratio 的 <a href="https://worldperatio.com/index/nasdaq-100/">QQQ</a> 与 <a href="https://worldperatio.com/index/sp-500/">SPY</a> 页面，无法核实逐期披露时间和历史修订。沿用 Yahoo Finance 复权收益、Kenneth French RF 及末月 BIL 代理。<a href="../REPRODUCE.md">数据来源说明</a></p>
<footer>2026-12-16　·　本分析由 AI 基于公开信息整理生成，仅供参考，不构成任何投资建议或个股推荐。</footer></html>""")
