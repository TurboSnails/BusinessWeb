"""Render offline comparisons, including an illustrative pair chosen by date."""

import json

import pandas as pd

from missing238 import read
from run238 import HERE, lib, source


def load(k):
    return json.loads((HERE / (k + ".json")).read_text())


def examples():
    x = read("today")
    x = x[x.V]
    a = x[x.certain].merge(x[~x.possible], on=["code", "year", "candle", "change"])
    a = a[
        ((a.ret_x - a.ret_y).abs() <= 0.01)
        & ((a.trend_x - a.trend_y).abs() <= 0.03)
        & ((a.day_x - a.day_y).abs().dt.days > 20)
    ]
    row = a.sort_values(["day_x", "day_y", "code"]).iloc[0]
    assert row.code == "600036" and max(row.day_x, row.day_y) < lib.CUT
    d = pd.read_parquet(
        lib.store.market_dir("cn") / "prices.parquet",
        filters=[
            ("date", "<", lib.CUT),
            ("date", ">=", pd.Timestamp("2014-11-01")),
            ("date", "<=", max(row.day_x, row.day_y)),
            ("code", "==", row.code),
        ],
        columns=["date", "open", "close", "low", "high", "volume"],
    ).sort_values("date")
    raw = source()
    cases = []
    for t in [row.day_x, row.day_y]:
        w = d[d.date <= t].tail(11)
        f = raw[(raw.code == row.code) & (raw.day == t)].iloc[0]
        assert len(w) == 11 and w.iloc[-1].date == t
        cases.append(
            {
                "date": str(t.date()),
                "place": int(f.place),
                "buy": float(f.BUY_AMT),
                "sell": float(f.SELL_AMT),
                "bars": [
                    [r.date.strftime("%m/%d"), r.open, r.close, r.low, r.high, r.volume]
                    for r in w.itertuples()
                ],
            }
        )
    return cases


def main():
    b = load("bounds")
    accounts = load("results")["tests"]
    data = {
        "cases": examples(),
        "flows": [
            b["today"]["pairs"],
            b["today"]["strict"],
            b["past"]["pairs"],
            b["future"]["pairs"],
        ],
        "tests": accounts,
        "common": load("coverage")["common"],
    }
    (HERE / "viewer.html").write_text(
        HTML.replace(
            "__SUMMARY__", json.dumps(data, allow_nan=False, separators=(",", ":"))
        )
    )


HTML = r"""<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>阴缩阳放时，谁在买？｜沪深股通</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f8f7f1;color:#142f36;font:16px/1.66 system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:970px;padding:4vw;margin:auto}header,section{padding:24px 0;border-bottom:1px solid #bdc8c6}
h1,h2,h3,p{margin:0 0 12px}h1{font:700 clamp(29px,5vw,52px)/1.32 serif}h2{font-size:22px}h3{font-size:17px}
small,label,header b{color:#4c6163;font-size:14px}header b{letter-spacing:2px}select{display:block;max-width:100%;margin:6px 0 20px;background:white;color:inherit;padding:9px;border:1px solid #94a6a4;border-radius:6px;font:inherit}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}article{background:white;border:1px solid #e0e4dc;border-radius:10px;padding:16px;min-width:0}
svg{display:block;width:100%}.gain{color:#b03826}.loss{color:#086955}
strong{font-size:22px}summary{cursor:pointer}table{width:100%;font-size:13px;text-align:right}th{text-align:right}
.bar{height:13px;background:#e0e4dc;margin:5px 0 15px}.bar div{height:100%;background:#185c71}.bar .other{background:#829697}
#notes,#account{border-left:3px solid #c2843f;padding-left:16px;margin:16px 0}a{color:#185c71}
@media(max-width:650px){.grid{grid-template-columns:1fr}article{padding:12px}h2{font-size:20px}}
</style>
<main>
<header><b>沪深股通　/　2015 — 2023.08</b>
<h1>阴缩阳放时，谁在买？</h1>
<p>同一只股票，两次满足十日形态，北向资金一次净买、一次净卖。榜单能告诉我们当天通道的合计方向，无法辨认背后的账户。</p></header>
<section><h2>01　招商银行 · 600036</h2>
<p>看下面两段行情。最近十天阴阳各至少三天，至少三分之二的阴线比前一天缩量，至少三分之二的阳线放量，阳线均量至少是阴线的 1.3 倍。</p>
<div id="cases" class="grid"></div>
<small>红为收高于开，绿为收低于开。柱高为成交量，两图分别缩放。两次均为阴线收跌，按日期选取方向相反、当日和十日走势相近的一对，仅用于举例。</small></section>
<section><h2>02　出现形态，净买入更常见吗？</h2>
<label>选择比较范围<select id="period">
<option value="0">当天 · 同股同年、阴阳和涨跌同向</option>
<option value="1" selected>当天 · 再匹配当日和十日涨幅</option>
<option value="2">过去十日 · 同股同年，含当天</option>
<option value="3">未来五日 · 同股同年，从次日算</option></select></label>
<div id="flow" aria-live="polite"></div>
<p id="notes"></p><small>按命中机会等权。股数范围由成交金额和当日高低价推得，仅反映价格不确定性。连续窗口只含每天上榜且复权因子稳定的样本，未来上榜信息不能用于选股。</small></section>
<section><h2>03　次日开盘买，持有十个交易日</h2>
<label>选择入场条件<select id="rule"><option value="V">上榜且阴缩阳放</option><option value="G">新上榜且阴缩阳放</option><option value="A">全部上榜</option><option value="F">过去二十个榜日未上榜</option><option value="S">连续五个榜日上榜</option><option value="T">通道成交第一名</option></select></label>
<div id="trade" aria-live="polite"></div><div id="account"></div>
<small>事件收益先在同一天等权，再让每天等权。百万元模拟账户单股上限 2%，闲钱无息。六项规则均未通过事前标准。所有结果来自已反复研究的历史数据。</small></section>
<p><a href="RESULTS.md">研究报告</a>　<a href="PLAN.md">冻结规则</a>　<a href="CHECK.md">补充核查方案</a></p></main>
<script>
const data=__SUMMARY__, el=id=>document.getElementById(id), pct=(x,d=2)=>(100*x).toFixed(d)+'%', pt=x=>(x>0?'+':'')+(100*x).toFixed(2), fmt=x=>(x/10000).toFixed(2)
function candle(c){
 const b=c.bars.slice(1), hi=Math.max(...b.map(r=>r[4])),lo=Math.min(...b.map(r=>r[3])),vol=Math.max(...b.map(r=>r[5])), y=x=>9+108*(hi-x)/(hi-lo)
 const pic=b.map(([d,o,f,l,h,v],i)=>{
 const x=20+30*i,color=f>o?'#ba422b':f<o?'#10735a':'#798484',height=v/vol*53
 return `<g fill="${color}"><title>${d} 开 ${o} 收 ${f} 成交 ${fmt(v)} 万股</title><path stroke="${color}" d="M${x} ${y(l)} V${y(h)}"/><rect x="${x-7}" y="${y(Math.max(o,f))}" width="14" height="${Math.max(1,Math.abs(y(f)-y(o)))}"/><rect x="${x-8}" y="${183-height}" width="16" height="${height}"/></g>`}).join('')
 const net=c.buy-c.sell
 return `<article><h3>${c.date} · 沪股通第 ${c.place} 名</h3><svg viewBox="0 0 310 206" role="img" aria-label="十日K线和成交量"><path stroke="#ddd" d="M0 124H310"/>${pic}<text x="6" y="200" font-size="12">${b[0][0]}</text><text x="268" y="200" font-size="12">${b[9][0]}</text></svg><strong class="${net>0?'gain':'loss'}">当天净${net>0?'买':'卖'} ${fmt(Math.abs(net))} 万元</strong><p>买 ${fmt(c.buy)} 万 · 卖 ${fmt(c.sell)} 万</p>
 <details><summary>核对开收盘与成交量</summary><table><tr><th>月/日</th><th>开</th><th>收</th><th>量（万股）</th><th>量变</th></tr>${c.bars.map(([d,o,f,l,h,v],i)=>`<tr><td>${d}</td><td>${o}</td><td>${f}</td><td>${fmt(v)}</td><td>${i?pct(v/c.bars[i-1][5]-1,1):'基期'}</td></tr>`).join('')}</table></details></article>`
}
el('cases').innerHTML=data.cases.map(candle).join('')
function flows(){
 const i=+el('period').value,r=data.flows[i],c=data.common
 el('flow').innerHTML=`<p>${r.n} 次命中 · ${r.codes} 只股票 · 北向净买入金额为正的比例</p>`+['形态组','对照组'].map((t,k)=>{let v=k?r.control:r.money;return `${t}　<b>${pct(v)}</b><div class="bar"><div class="${k?'other':''}" style="width:${pct(v)}"></div></div>`}).join('')+`<strong>相差 ${pt(r.diff)} 个百分点</strong><p>各股等权后相差 ${pt(r.equal)} 个百分点。若改看净买股数为正的比例，差距范围为 ${pt(r.low)} 至 ${pt(r.high)} 个百分点。</p>`
 el('notes').textContent=['没有限制涨跌幅大小。更严格的比较只能保留 931 次命中。','同样这 931 次命中，匹配涨幅前差 '+pt(c.hit-c.base)+' 个百分点。新增条件为当日涨幅相差不超过 1 个百分点，十日不超过 3 个百分点。','这十日也是形态形成期，不能用来判断今后是否继续买。','若把有榜单但个股可能跌出前十的窗口也计入，形态组净买入比例只能限定在约 29% 至 81%。'][i]
}
function trades(){
 const r=data.tests[el('rule').value],a=r.account
 el('trade').innerHTML=`<p>${r.matched.toLocaleString()} 次可比机会 · ${r.dates} 个信号日</p><div class="grid"><article>十日净均收益<br><strong>${pct(r.net,3)}</strong><br>毛收益 ${pct(r.gross,3)}<br>信号间隔至少 20 日 ${pct(r.thin.net,3)}</article><article>2021 年以来净均收益<br><strong>${pct(r.post,3)}</strong><br>2021 年前 ${pct(r.pre,3)}<br>全期双倍滑点 ${pct(r.stress,3)}</article></div>`
 el('account').textContent=`模拟买入 ${a.counts.buys} 笔，平均仓位 ${pct(a.mean_exposure)}，年化 ${pct(a.cagr,3)}，最大回撤 ${pct(a.maxdd)}。`
}
el('period').onchange=flows;el('rule').onchange=trades;flows();trades()
</script></html>"""
if __name__ == "__main__":
    main()
