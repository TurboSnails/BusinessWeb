"""Offline presentation of the reviewed cross-market run."""
from audit import *
labels=['标普 500','纳斯达克 100','罗素 2000','恒生指数','沪深 300','日经 225']
urls=['https://www.ssga.com/us/en/intermediary/etfs/state-street-spdr-sp-500-etf-trust-spy','https://www.invesco.com/us/en/financial-products/etfs/invesco-qqq-trust-series-1.html','https://www.ishares.com/us/products/239710/ishares-russell-2000-etf','https://www.trahk.com.hk/en-hk/trahk-fund/fund-information/?FundUnit=NA','https://www.sse.com.cn/assortment/fund/list/etfinfo/basic/index.shtml?FUNDID=510300','https://www.jpx.co.jp/equities/products/etfs/issues/01.html']
def pct(v):return f'{v:.2%}'.replace('-','−')
def pp(v):return f'{v*100:+.2f}'.replace('-','−')
def table(cols,rows):
    return '<div class="scroll"><table><tr>'+''.join(f'<th>{s}</th>' for s in cols)+'</tr>'+''.join('<tr>'+''.join(f'<td>{x}</td>' for x in row)+'</tr>' for row in rows)+'</table></div>'
def compare(n=200,cut=.5,**kw):
    for s in symbols:
        r=run(s,n,cut,**kw)
        yield r,run(s,n,0,**kw),run(s,n,cut,fixed=r[3],**kw)
def panel(n=200,cut=.5,**kw):
    out=[]
    for i,(x,h,f) in enumerate(compare(n,cut,**kw)):
        out.append([f'<a href="{urls[i]}">{labels[i]}</a> <small>{symbols[i]}</small>',pct(h[0]),pct(x[0]),pct(h[1]),pct(x[1]),pp(x[1]-h[1])])
    return table(['标的','持有年化','均线年化','持有回撤','均线回撤','改善百分点'],out)
def count(n,cut,**kw):
    result=list(compare(n,cut,**kw))
    return [sum(x[i]>b[j][i] for x,*b in result) for j in [0,1] for i in [0,1]]
def chart():
    lines=[]
    for i,(x,h,f) in enumerate(compare()):
        delta=(x[1]-f[1])*100
        lines.append(f'<div class="line">{labels[i]}<span><i style="left:{50+min(0,delta)*5:.2f}%;width:{abs(delta)*5:.2f}%;background:{"#00756a" if delta>=0 else "#b45126"}"></i></span><b>{pp(x[1]-f[1])}</b></div>')
    return ''.join(lines)
def details():
    variants=[('前半段 · 2013.07 至 2019.12',dict(end='2019-12')),('后半段 · 2020.01 至 2026.11',dict(start='2020-01')),('现金年化改为 2%',dict(cash=.02)),('单边交易成本改为 0.3%',dict(cost=.003)),('用复权价计算趋势',dict(adjusted=True)),('各 ETF 最长可用历史',dict(start=''))]
    return ''.join(f'<details><summary>{title}</summary>{panel(**kw)}</details>' for title,kw in variants)
fixed=table(['市场','股票均仓','固定年化','均线年化','固定回撤','均线回撤'],[[labels[i],pct(x[3]),pct(f[0]),pct(x[0]),pct(f[1]),pct(x[1])] for i,(x,h,f) in enumerate(compare())])
grid=table(['参数','年化胜持有','回撤小于持有','年化胜固定','回撤小于固定'],[[f'{n} 日减 {cut:.0%}']+[str(v)+' / 6' for v in count(n,cut)] for n in (200,250) for cut in (.5,.75)])
(D/'report.html').write_text(f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>六只 ETF 的均线风控审核</title>
<style>body{{font:16px/1.72 system-ui;color:#172f3a;max-width:950px;margin:auto;padding:3% 5%;background:#fafaf7}}h1,h2{{line-height:1.35}}h2{{margin-top:1.7em}}header,a,summary{{color:#006e64}}aside{{background:#e4f2eb;padding:1em;border-left:4px solid #00756a}}table{{border-collapse:collapse;width:100%;white-space:nowrap;font-variant-numeric:tabular-nums}}th,td{{text-align:right;border-bottom:1px solid #cbd7d3;padding:.5em}}td:first-child,th:first-child{{text-align:left}}th{{color:#48606a;font-size:.91em}}.scroll{{overflow:auto}}small,footer{{color:#59717b}}details{{margin:1em 0}}summary{{cursor:pointer;font-weight:600}}.line{{display:grid;grid-template-columns:7.5em 1fr 4.3em;gap:1em;align-items:center;font-variant-numeric:tabular-nums}}.line span{{position:relative;height:17px;background:linear-gradient(90deg,transparent 49.8%,#809794 50%,transparent 50.2%)}}i{{position:absolute;height:100%}}b{{text-align:right}}@media(max-width:650px){{table,.line{{font-size:13px}}body{{padding:4%}}h1{{font-size:1.55em}}}}</style>
<header>Claude 回测 · Codex 审核　/　2013.07 — 2026.11　/　161 个月</header>
<h1>200 日线减半在六只 ETF 上都降低了回撤，收益也都下降</h1>
<aside>与满仓持有相比，最大回撤改善的中位数为 4.00 个百分点，年化收益差的中位数为 −1.67 个百分点。与保持相同平均股票仓位的组合相比，仅标普 500 和纳斯达克 100 的回撤更小。</aside>
<h2>同一段历史，同一套规则</h2>
<p>月末最后交易日收盘调仓。若前一交易日收盘价低于含当日的 200 日简单均线，股票减至 50%，其余放入现金。否则全仓。各市场按本币计算含分红收益，主检验现金收益为零。股票与现金每边计费 0.1%，初始从全现金建仓，期末不清仓。最大回撤按月末计算。</p>
{panel()}
<h2>固定平均仓位后，均线还有多少防守作用？</h2>
<p>比较均线策略与每月再平衡至相同平均股票仓位的固定组合。右侧为回撤改善，左侧为回撤加深，数字为百分点。</p>
{chart()}
<p>固定仓位由各 ETF 全期平均目标权重事后计算，用于区分减持股票和择时的影响。</p>
{fixed}
<h2>四组参数的结果</h2>
<p>表中为满足条件的 ETF 数量。每组参数都与对应的固定仓位对照。六只 ETF 覆盖四个地区，前三只共享美国市场风险，样本间并不独立。</p>
{grid}
{''.join(f'<details><summary>{n} 日均线，减仓 {cut:.0%}</summary>{panel(n,cut)}</details>' for n,cut in [(200,.75),(250,.5),(250,.75)])}
<h2>更换时期、成本及信号价格</h2>
<p>下表均使用 200 日线减半，每次仅改变标题标明的条件。2% 为统一假设。最长历史各自起点不同，不能直接据此比较各市场优劣。</p>
{details()}
<p>最长历史的首个完整收益月为 {'、'.join(s+' '+min(series(s)) for s in symbols)}。共同期未覆盖互联网泡沫和 2008 年金融危机。上一轮 SPY 使用美国短债收益，起始日及建仓费用口径也有差异。</p>
<h2>数据限制</h2>
<p>点击标的名称可查产品说明。日线来自 Yahoo Finance，趋势使用收盘价，收益使用复权价。没有换汇或计入投资者税费。交易所日期按各地时区处理，剔除缺价行。三个亚洲标的的 2025-10-24 均缺价，非月末成交或信号日。<a href="data_check.md">原始数据检查</a> · <a href="REVIEW.md">审核记录</a></p>
<footer>2026-12-16　·　本分析由 AI 基于公开信息整理生成，仅供参考，不构成任何投资建议或个股推荐。</footer></html>""")
