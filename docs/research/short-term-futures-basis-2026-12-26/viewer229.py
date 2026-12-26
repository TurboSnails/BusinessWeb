"""Build a self-contained inspection page from the saved matched sets."""

import gzip
import json
from pathlib import Path
from statistics import mean

here = Path(__file__).resolve().parent
audit = json.loads(gzip.decompress((here / "audit.json.gz").read_bytes()))
days = audit["days"]
data = {}
for key, v in audit["events"].items():
    p = audit["products"][key[:2]]
    orders = p["orders"][0]
    panel = {r["i"]: r for r in p["panel"]}
    rows = []
    for (ix, c), ticket in zip(v["pairs"].items(), v["account"]["orders"], strict=True):
        i = int(ix)
        assert days[i + 1] == ticket["entry"]
        t = orders[i]
        rows.append(
            [
                days[i],
                panel[i]["delta"],
                t["net"],
                *(
                    t["net"] - mean(orders[j]["gross"] for j in c[k])
                    for k in ("A", "B")
                ),
                ticket["qty"],
                days[i + 1],
                days[t["end"]] if t["filled"] else "未成交",
                panel[i]["front"],
                panel[i]["second"],
                *[", ".join(days[j] for j in c[k]) for k in ("A", "B")],
            ]
        )
    data[key] = sorted(rows, key=lambda r: -r[2])
html = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>跨期价差与 ETF｜L-229</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:960px;padding:3vw 4vw;background:#f7f6f1;color:#153634;font:16px/1.65 system-ui;font-variant-numeric:tabular-nums}
h1{font-size:clamp(23px,4vw,36px);line-height:1.3;margin:12px 0}p,small{color:#48625e}header{border-top:4px solid #146b60;padding-top:16px;letter-spacing:.08em}
select,input{accent-color:#146b60;font:inherit;max-width:100%}select{color:inherit;padding:8px;background:white;border:1px solid #8ba39b;border-radius:5px}input{display:block;width:100%}
section{padding:16px;background:white;border:1px solid #d4ded9}label{display:block;margin-top:16px}
#bars>div{display:grid;grid-template-columns:5em 1fr 6em;align-items:center;margin:12px 0}b{text-align:right}
.track{position:relative;height:15px;background:linear-gradient(to right,#f2f4f3 49.7%,#193734 49.7% 50.3%,#f2f4f3 50.3%)}
i{position:absolute;height:100%;background:#08776b}i.neg{background:#b44c22}
details{border-top:1px solid #cad4cf;padding:.45em 0}summary{cursor:pointer;font-size:14px;display:grid;grid-template-columns:1.2fr 1fr 1fr;align-items:center}
summary span:last-child{text-align:right}.cut summary{color:#847364;text-decoration:line-through}details p{padding:0 8px;overflow-wrap:anywhere;font-size:14px}
@media(max-width:460px){section{padding:12px}#bars>div{font-size:14px}summary{font-size:13px}}
</style>
<header>短线研究　/　L-229　·　2017 — 2026</header>
<h1>几次大涨，撑起了多少收益？</h1>
<p>看次月期指相对近月急升或急跌后，下一交易日买入 ETF、持有五日的结果。四项历史探索均未通过。拖动滑块可移除最赚钱的信号，观察均值如何变化。</p>
<section><select id="rule" aria-label="选择品种和方向"><option value="IC_strong">中证 500 · 次月走强</option><option value="IC_weak">中证 500 · 次月走弱</option><option value="IF_strong">沪深 300 · 次月走强</option><option value="IF_weak">沪深 300 · 次月走弱</option></select>
<label>去掉前 <strong id="n"></strong> 次　<span id="count"></span><input type="range" min="0" max="10" value="0" id="cut"></label>
<div id="bars" aria-live="polite"></div>
<small>净均已扣单边 8 基点。两差为净均减相似行情或同月交割阶段的毛均，单位为百分点。中线是零。仅 0 和 10 次为预先指定的检验。</small></section>
<h2>逐次核对</h2><p>按净收益从高到低排列，点击展开对应的合约和对照日期。账户独立运行，滑块只影响上方事件均值。</p>
<div style="display:grid;grid-template-columns:1.2fr 1fr 1fr;font-size:14px"><span>信号日期</span><span>五日净收益</span><span style="text-align:right">账户执行</span></div>
<div id="entries"></div>
<script>
const data=DATA,el=id=>document.getElementById(id),fmt=v=>(v>0?'+':'')+(v*100).toFixed(3);
function update(){
const k=+el('cut').value,rows=data[el('rule').value],used=rows.slice(k);
el('n').textContent=k;el('count').textContent='剩余 '+used.length+' 次';
el('bars').innerHTML=['五日净均','行情差 A','日历差 B'].map((label,j)=>{
const v=used.reduce((a,r)=>a+r[2+j],0)/used.length,w=Math.min(50,Math.abs(v)*8000);
return '<div>'+label+'<div class="track"><i class="'+(v<0?'neg':'')+'" style="left:'+(v<0?50-w:50)+'%;width:'+w+'%"></i></div><b>'+fmt(v)+(j?'':'%')+'</b></div>'}).join('');
el('entries').innerHTML=rows.map((r,j)=>'<details class="'+(j<k?'cut':'')+'"><summary><span>▸ '+r[0]+'</span><span>'+fmt(r[2])+'%</span><span>'+(r[5]?'买入':'跳过')+'</span></summary><p>'+r[8]+' 与 '+r[9]+' · 比价变化 '+r[1].toFixed(2)+' 基点<br>窗口 '+r[6]+' 至 '+r[7]+' · 账户 '+r[5]+' 份<br>行情差 '+fmt(r[3])+' 个百分点<br>'+r[10]+'<br>日历差 '+fmt(r[4])+' 个百分点<br>'+r[11]+'</p></details>').join('');
}
el('rule').onchange=update;el('cut').oninput=update;update();
</script></html>"""
(here / "viewer.html").write_text(
    html.replace("DATA", json.dumps(data, separators=(",", ":")))
)
