"""Standalone drill-down by entry day, linked to the underlying issuer disclosures."""

import csv
import json
import re
from collections import defaultdict
from pathlib import Path

here = Path(__file__).resolve().parent
data = defaultdict(list)
with (here / "events.csv").open() as stream:
    for r in csv.DictReader(stream):
        assert re.fullmatch(r"finalpage/[0-9-]+/\d+\.pdf", r["path"], re.IGNORECASE)
        data[r["rule"]].append(
            [
                r["entry"],
                r["code"],
                r["name"],
                r["path"],
                *[
                    float(r[k])
                    for k in ("net", "A_gross", "B_gross", "late", "A_late", "B_late")
                ],
                r["status"],
            ]
        )
html = """<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>股东减持转债之后 · L-231</title><style>
body{margin:3vw auto;padding:0 4vw;max-width:910px;font:16px/1.6 system-ui;color:#163342;background:#f7f6f0;font-variant-numeric:tabular-nums}
header{border-top:4px solid #206555;padding-top:14px}h1{font-size:clamp(24px,4vw,36px);line-height:1.25}p,small{color:#455e66}
section{background:white;padding:16px;border:1px solid #d7dddf}select,input{accent-color:#206555;font:inherit}select{padding:6px;color:inherit;background:white;border:1px solid #80999d;border-radius:6px;max-width:100%}
nav{display:flex;gap:8px;flex-wrap:wrap;align-items:center}label{display:block;margin:10px 0}input[type=range]{width:100%;display:block}
#bars>div{display:grid;align-items:center;grid-template-columns:5em 1fr 6em;gap:6px;margin:9px 0}
.track{height:15px;background:linear-gradient(to right,#ecf1ee 49.5%,#596670 49.5% 50.5%,#ecf1ee 50.5%);position:relative}
i{position:absolute;display:block;height:100%;background:#147664}i.neg{background:#c15e33}
b{text-align:right}summary,.cols{cursor:pointer;display:grid;grid-template-columns:1.4fr repeat(3,1fr);text-align:right;align-items:center}
details{border-top:1px solid #cedbd7;padding:7px 0}summary span:first-child,.cols span:first-child{text-align:left}
summary.cut{text-decoration:line-through;color:#857a6b}a{color:#00645f}details p{margin:7px 0}
@media(max-width:490px){summary,.cols{font-size:13px}#bars>div{font-size:14px}section{padding:11px}}
</style>
<header>L-231　·　2018 年至 2026 年 10 月公告</header>
<h1>股东减持转债后，反弹有多稳定？</h1>
<p>完整样本的四个组合均未达观察门槛。先看事后发现的局部盈利，拖动滑块剔除盈利最高的入场日，或检验推迟开盘交易的影响。</p>
<section><nav><select id="rule" aria-label="规则">
<option value="W5">此前相对下跌 · 五日</option><option value="W1">此前相对下跌 · 一日</option><option value="S5">全部 · 五日</option><option value="S1">全部 · 一日</option>
</select><select id="span" aria-label="入场时段"><option value="after">2022 年 8 月起</option><option value="all">全期</option><option value="before">2022 年 8 月前</option></select></nav>
<label><input id="late" type="checkbox">买卖都晚一个交易日，保持原限价</label>
<label>去掉前 <strong id="n"></strong> 个盈利最高日　<span id="count"></span><input id="cut" type="range" min="0" max="5" value="0"></label>
<div id="bars" aria-live="polite"></div>
<small>相同入场日先等权，再按日期等权。两差为目标扣费后减对照毛收益，单位为百分点。A 按上市时长分组并匹配转股价值，B 在同所匹配价格、转股价值、发行额、上市时长和可得的近期涨跌。滑块只作事后诊断。</small>
</section><h2>按日期复核</h2><p>点击查看每只券的净收益和原始公告。日期均按原计划入场日标记，勾选延迟后按新收益重排。</p>
<div class="cols"><span>计划日</span><span>净收益</span><span>差 A</span><span>差 B</span></div><div id="list"></div>
<script>
const data=PAYLOAD,el=id=>document.getElementById(id),pct=x=>(x>0?'+':'')+(100*x).toFixed(3);
function update(){
let rows=data[el('rule').value],span=el('span').value,c=+el('cut').value,at=el('late').checked?7:4;
const groups={};
for(let r of rows)if(span==='all'||(r[0]>='2022-08-01')===(span==='after'))(groups[r[0]]??=[]).push(r);
const days=Object.entries(groups).map(([d,rr])=>{const avg=j=>rr.reduce((s,r)=>s+r[j],0)/rr.length,v=avg(at);return [d,rr,v,v-avg(at+1),v-avg(at+2)]}).sort((a,b)=>b[2]-a[2]||a[0].localeCompare(b[0]));
let used=days.slice(c);el('n').textContent=c;el('count').textContent='剩余 '+used.length+' 日';
let vals=[2,3,4].map(j=>used.reduce((s,r)=>s+r[j],0)/used.length),max=Math.max(.02,...vals.map(Math.abs));
el('bars').innerHTML=['净均','差 A','差 B'].map((n,i)=>{let v=vals[i],w=Math.abs(v)*49/max;return '<div>'+n+'<div class="track"><i class="'+(v<0?'neg':'')+'" style="width:'+w+'%;left:'+(v<0?50-w:50)+'%"></i></div><b data-value="'+v+'">'+pct(v)+(i?'':'%')+'</b></div>'}).join('');
el('list').innerHTML=days.map(([d,rr,v,a,b],i)=>'<details><summary class="'+(i<c?'cut':'')+'"><span>▸ '+d+'</span><span>'+pct(v)+'%</span><span>'+pct(a)+'</span><span>'+pct(b)+'</span></summary>'+rr.map(r=>'<p>'+r[1]+' '+r[2]+'　'+pct(r[at])+'% '+(at===4&&r[10]!=='exit'?'未买入':'')+'　<a target="_blank" rel="noopener" href="https://static.cninfo.com.cn/'+r[3]+'">公告原文</a></p>').join('')+'</details>').join('')
}
for(let id of ['rule','span','late','cut'])el(id).oninput=update;update()
</script></html>"""
(here / "viewer.html").write_text(
    html.replace(
        "PAYLOAD", json.dumps(data, separators=(",", ":")).replace("<", "\\u003c")
    )
)
