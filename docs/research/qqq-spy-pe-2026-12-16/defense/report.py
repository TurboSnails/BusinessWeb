"""Build the reviewed offline report from the independent replay."""
from audit import *
names=['持有 QQQ','A · 50% QQQ','B · 25% QQQ','C · 全部短债','D · 50% SPY','E · 50% GLD']
def p(x):return f'{x:.2%}'.replace('-','−')
def panel(first,last,n):
    codes='HABCD' if first<'2004-12' else 'HABCDE'
    chart=[]
    rows=[]
    for i,k in enumerate(codes):
        x=run(k,first,last,n)
        fx=run(k,first,last,n,fixed=True)
        rows.append('<tr>'+''.join(f'<td>{v}</td>' for v in [names[i],p(x['cagr']),p(x['mdd'][0]),p(x['ddd'][0]),p(x['vol']),p(fx['cagr']),p(fx['ddd'][0])])+'</tr>')
        chart.append(f"""<div class="row"><div>{names[i]}</div><div class="axis"><div class="bar" style="width:{-x['ddd'][0]*100:.3f}%"></div></div><strong>{p(x['ddd'][0])}</strong></div>""")
    return f"""<p><b>{first} 至 {last}　·　{n} 日均线</b>　{len(x['months'])} 个收益月</p>
<section>{''.join(chart)}</section>
<small>横条为每日收盘最大回撤的幅度，竖线标记 30%。</small>
<div class="scroll"><table><tr><th>跌破后配置</th><th>年化</th><th>月末回撤</th><th>日收盘回撤</th><th>年化波动</th><th>固定年化</th><th>固定日回撤</th></tr>{''.join(rows)}</table></div>
<small>各方案剩余仓位持有短债。最后两列为按该期平均目标权重月度再平衡的固定组合，仅用于事后归因。</small>"""
periods=[('含互联网泡沫','2000-04','2026-11'),('含黄金共同期','2004-12','2026-11'),('近年对照','2013-07','2026-11'),('早期','2000-04','2009-12'),('2010 年代','2010-01','2019-12'),('2020 年起','2020-01','2026-11')]
options=''.join(f'<option value="{i}">{label} · {a} 至 {b}</option>' for i,(label,a,b) in enumerate(periods))
panels=''.join(f'<article id="p{i}_{n}"'+(' hidden' if i or n!=200 else '')+'>'+panel(a,b,n)+'</article>' for i,(_,a,b) in enumerate(periods) for n in (200,250))
(D/'report.html').write_text("""<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QQQ 长期风险管理审核</title>
<style>body{max-width:940px;background:#fafaf7;color:#19313b;margin:auto;padding:3% 5%;font:16px/1.72 system-ui}h1,h2{line-height:1.4}h2{margin-top:1.8em}header,b,a{color:#006e64}aside{padding:1em;background:#e4f2eb;border-left:4px solid #00756a}select{color:#19313b;font:inherit;background:white;padding:.45em;border:1px solid #95b3ab;max-width:100%;margin:.5em .7em .5em 0}small,footer{color:#556b75}section{margin:1em 0}.row{display:grid;grid-template-columns:9em 1fr 5em;gap:1em;align-items:center;font-variant-numeric:tabular-nums}.axis{position:relative;background:#e4ebe9}.axis:after{content:'';position:absolute;left:30%;top:-6px;bottom:-6px;border-left:2px dashed #af5023}.bar{height:16px;background:#12796f}.row:first-child .bar{background:#657b89}strong{text-align:right}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;white-space:nowrap}th,td{padding:.45em;text-align:right;border-bottom:1px solid #cadad3}th:first-child,td:first-child{text-align:left}.scroll{overflow:auto;margin-top:1em}th{font-size:.9em}footer{margin-top:2em}@media(max-width:650px){body{padding:3%}table,.row{font-size:12px}.row{gap:.35em}h1{font-size:1.6em}}</style>
<header>QQQ　/　长期风险管理　·　Claude 回测，Codex 独立审核</header>
<h1>200 日线下全部转短债，最大日收盘回撤仍达 39.03%</h1>
<aside>2000 年 4 月至 2026 年 11 月，QQQ 持有者经历了 81.70% 的最大日收盘回撤。四种有完整历史的防守方案都减轻了损失，但都超过 30%。250 日线全部转短债的月末回撤为 25.64%，日收盘回撤为 31.75%。</aside>
<h2>切换时期与均线</h2><label>比较区间 <select id="period">"""+options+"""</select></label><label>均线 <select id="line"><option>200</option><option>250</option></select></label>
<div aria-live="polite">"""+panels+"""</div>
<script>const period=document.querySelector('#period'),line=document.querySelector('#line');function show(){for(const el of document.querySelectorAll('article'))el.hidden=el.id!=='p'+period.value+'_'+line.value}period.onchange=line.onchange=show;show()</script>
<h2>为什么 2008 年没有避开大跌？</h2>
<p>2008 年 8 月 28 日，QQQ 收盘仅比 200 日均线高 0.57%。按规则，8 月末重新满仓。9 月策略 C 净亏 15.74%，到 9 月末才再次转入短债。从 2007 年 10 月 31 日的高点算起，策略 C 在 2008 年 9 月 29 日触底，直到 2013 年 9 月 18 日才恢复到前高。</p>
<h2>起点改变了收益排名</h2>
<p>全期从互联网泡沫高位附近开始，A 至 D 的年化收益均超过持有。换到 2004 年 12 月开始的共同期，五种防守方案都落后持有。<a href="https://www.ssga.com/us/en/individual/etfs/spdr-gold-shares-gld">GLD</a> 在 2004 年 11 月上市，未用其他黄金资产回填。黄金方案缺少互联网泡沫时期的实证。</p>
<h2>执行与限制</h2><p>在每月最后交易日收盘调仓。若前一交易日 QQQ 收盘低于含该日的简单均线，按表中比例防守，否则全仓 QQQ。收益使用含分红复权价，交易额每美元扣 0.001 美元，建仓计费，未计税。短债以 <a href="https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/Data_Library/f-f_factors.html">Kenneth French 月度 RF</a> 为代理，最后一个月使用 BIL。短债月收益按交易日几何均摊，日收盘回撤为估计值，未包含盘中极值。各段独立建仓，历史窗口互有重叠。</p>
<p><a href="REVIEW.md">审核记录</a>　·　<a href="README.md">复现说明</a></p>
<footer>2026-12-16　·　本分析由 AI 基于公开信息整理生成，仅供参考，不构成任何投资建议或个股推荐。</footer></html>""")
