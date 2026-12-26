"""Render a standalone Chinese execution audit, requiring no market updates."""

import json
from pathlib import Path

here = Path(__file__).resolve().parent
data = json.loads((here / "results.json").read_text())["accounts"]
payload = {}
for k, a in data.items():
    if not k.endswith("_15"):
        continue
    checks = {(c["code"], c["entry"]): c for c in a["checks"]}
    payload[k] = {
        "best": a["summary"]["code"]["best"],
        "rows": [
            {**t, **checks[t["code"], t["entry"]]} for t in a["orders"] if t["qty"]
        ],
    }
template = """<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>五分钟值多少钱？ · 新转债回放</title>
<style>
body{background:#f4f5ef;color:#142f36;font:16px/1.65 system-ui;margin:3vw auto;padding:0 4vw;max-width:960px;font-variant-numeric:tabular-nums}
header{border-top:4px solid #19675b;padding:1em 0;font-size:14px;letter-spacing:.05em}
h1{margin:0;font-size:clamp(24px,4vw,38px)}p,small{color:#485b60}h2{font-size:20px;margin-bottom:.4em}
section{background:white;padding:16px;border:1px solid #d4dedb}
select{background:white;color:inherit;border:1px solid #9ab1ad;padding:7px;font:inherit;border-radius:4px;max-width:100%}input{accent-color:#177666}
label{display:inline-block;padding:10px 0}#controls{display:flex;align-items:center;gap:0 15px;flex-wrap:wrap}
#bars>div{display:grid;grid-template-columns:6em auto 6em;align-items:center;gap:5px;margin:12px 0}
.track{background:linear-gradient(to right,#edf1ef 49.5%,#1b433f 49.5% 50.5%,#edf1ef 50.5%);position:relative;height:18px}
i{display:block;position:absolute;background:#11766b;height:100%}i.down{background:#b75130}
b{text-align:right}details{border-top:1px solid #d1d9d2;padding:7px 0}
summary,.cols{display:grid;grid-template-columns:1.45fr 1fr 1fr 1fr;text-align:right;cursor:pointer;align-items:center}
summary span:first-child,.cols span:first-child{text-align:left}
details p{margin:8px 0;font-size:14px}.muted{color:#7c7b78;text-decoration:line-through}
@media(max-width:540px){section{padding:10px}#bars>div{font-size:14px;grid-template-columns:5.5em auto 5.5em}summary,.cols{font-size:13px}header{font-size:12px}}
</style>
<header>L-230　/　新转债　 ·　 2026.10.08 — 12.25</header>
<h1>买卖都晚五分钟，还赚多少钱？</h1>
<p>三本模拟账户各从 100 万元起步，每笔预留 10 万元，单边扣费 0.15%。这里只改变成交价格，保留原交易日期、数量和现金安排。金额均为元。</p>
<section>
<div id="controls"><select id="policy" aria-label="账户"><option value="NM_15">合用资金</option><option value="N_15">上市十日</option><option value="M_15">月末五日</option></select>
<label><input id="drop" type="checkbox">去掉原盈利最高券 <span id="name"></span></label></div>
<div id="bars" aria-live="polite"></div>
<div id="effect"></div>
<small>中线为零。压力按首五分钟最高价买、最低价卖，超限时取放弃与限价买中的较差结果。仅作敏感性分析，不代表实际可成交。</small>
</section>
<h2>已平仓明细</h2><p>展开查看买卖报价和订单占各自首五分钟总成交量的比例。被移除的券显示划线。</p>
<div class="cols"><span>品种 / 买入日</span><span>开盘</span><span>晚五分</span><span>压力</span></div><div id="deals"></div>
<h2>期末仍持有</h2><p>以下仅列原始账户收盘估值，不计入已平仓利润。计划卖出日未到。</p><div id="open"></div>
<script>
const data=PAYLOAD,el=id=>document.getElementById(id),money=x=>(x>0?'+':'')+Math.round(x).toLocaleString('zh-CN'),pct=x=>(100*x).toFixed(2)+'%',leg=t=>t.leg==='N'?'上市':'月末';
function update(){
const a=data[el('policy').value],all=a.rows.filter(r=>r.status==='done'),hide=r=>el('drop').checked&&r.code===a.best,rows=all.filter(r=>!hide(r)),sum=key=>rows.reduce((s,r)=>s+r[key],0);
el('name').textContent=all.find(r=>r.code===a.best).name;
el('bars').innerHTML=['profit','late','worst'].map((key,j)=>{
let v=sum(key),w=Math.abs(v)/1000;
return '<div>'+['开盘成交','延迟五分钟','首五分压力'][j]+'<div class="track"><i class="'+(v<0?'down':'')+'" style="left:'+(v<0?50-w:50)+'%;width:'+w+'%"></i></div><b data-value="'+v+'">'+money(v)+'</b></div>'}).join('');
el('effect').textContent='原 '+rows.length+' 笔，延迟后成交 '+sum('late_fill')+' 笔。买价影响 '+money(sum('entry_effect'))+'，卖价影响 '+money(sum('exit_effect'))+'，超限未买 '+money(sum('missed'))+'。';
el('deals').innerHTML=all.map(r=>'<details><summary class="'+(hide(r)?'muted':'')+'"><span>▸ '+r.name+'<br>'+leg(r)+' '+r.entry.slice(5)+'</span><span>'+money(r.profit)+'</span><span>'+(r.late_fill?money(r.late):'超限')+'</span><span>'+money(r.worst)+'</span></summary><p>'+r.code+' · '+r.qty+' 张 · 买入上限 '+r.cap+'<br>'+r.entry+' 买入开盘 '+r.buy+' → '+r.entry_check.delayed+'，量占比 '+pct(r.entry_check.fraction)+'<br>'+r.end+' 卖出开盘 '+r.sell+' → '+r.end_check.delayed+'，量占比 '+pct(r.end_check.fraction)+'</p></details>').join('');
el('open').innerHTML=a.rows.filter(r=>r.status==='open').map(r=>'<p>'+r.name+' · '+leg(r)+' · '+r.qty+' 张 · 浮动 '+money(r.floating)+'<br>'+r.entry+' 买入 '+r.buy+'，量占比 '+pct(r.entry_check.fraction)+'，期末价 '+r.mark+'，计划 '+r.target+' 卖出。</p>').join('')}
el('policy').onchange=update;el('drop').onchange=update;update()
</script></html>"""
(here / "viewer.html").write_text(
    template.replace(
        "PAYLOAD",
        json.dumps(payload, ensure_ascii=False, allow_nan=False, separators=(",", ":")),
    )
)
