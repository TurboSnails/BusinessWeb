<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>换掉 ETF，能多赚多少？ · L-278</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:935px;padding:26px 5% 50px;background:#f6f5f1;color:#19313b;font:16px/1.65 system-ui,sans-serif;font-variant-numeric:tabular-nums}
a{color:#16645c}h1{font:700 clamp(24px,5vw,34px)/1.35 system-ui;margin:16px 0 8px}h2{font-size:18px;margin:0 0 6px}p{margin:6px 0 12px}
.controls,.figures{display:grid;gap:12px;grid-template-columns:1fr 1fr;margin:18px 0}select{display:block;width:100%;font:inherit;background:white;color:inherit;padding:9px 5px;border:1px solid #9faca9;border-radius:6px}
section{background:#fff;border-radius:12px;border:1px solid #dbded9;padding:20px;margin:15px 0}small{font-size:14px;color:#4e6468;display:block}
.figures{grid-template-columns:repeat(3,1fr);border-top:1px solid #d4dedb;padding-top:14px}.figures div{border-left:3px solid #ccdbd8;padding-left:10px}
b{display:block;font-size:clamp(21px,3.8vw,30px);letter-spacing:-.5px}#net{color:#036a60}
.line{display:grid;grid-template-columns:9em 1fr 5.5em;gap:8px;align-items:center;margin:10px 0}
.track{background:linear-gradient(to right,#edf2f1 49.6%,#5f6c70 49.6% 50.4%,#edf2f1 50.4%);padding:5px 0}
i{height:12px;display:block;position:relative;border-radius:3px}strong{text-align:right}
@media(max-width:570px){body{font-size:15px;padding:18px 4%}.controls{grid-template-columns:1fr}.figures{gap:5px}.figures div{border:0;padding:0}.figures span{font-size:14px}section{padding:14px}.line{grid-template-columns:7.7em 1fr 4.5em;gap:6px}}
</style>
<main><a href="RESULTS.md">← 回测与成交核对</a>
<h1>换掉 ETF，能多赚多少？</h1>
<p>交割前第六个交易日开盘，用一手期货临时替换等额 ETF，交割前一天开盘换回。按信号日指数名义金额计，100 基点等于 1%。</p>
<div class="controls"><label>指数<select id="code"><option value="IH">上证 50 · IH / 510050</option><option value="IF">沪深 300 · IF / 510300</option><option value="IC">中证 500 · IC / 510500</option><option value="IM" selected>中证 1000 · IM / 512100</option></select></label>
<label>换仓条件<select id="rule"><option value="A">每月换仓</option><option value="B" selected>前收盘贴水至少 30 基点</option></select></label></div>
<section><h2 id="headline"></h2><small id="stats"></small>
<div class="figures"><div><span>已有底仓</span><b id="net"></b></div><div><span>新增多头</span><b id="new"></b></div><div><span>期货盈亏</span><b id="future"></b></div></div>
<p>前两项都是与 ETF 的差额。已有底仓要付卖出和买回 ETF 的费用。新增多头若改用期货，能省下原本买卖 ETF 的费用。最后一项是期货单独交易的净盈亏。</p><small id="loss"></small></section>
<section><h2>已有底仓的净差怎样算？</h2>
<label>按实际交易查看，单位为基点<select id="month"></select></label>
<div id="bars"></div>
<small>零点居中，按当前最大绝对值缩放。指数与基金差包括分红、折溢价、跟踪误差和份额取整。正数增加净差，负数减少净差。</small></section>
<small>历史模拟，八项均未通过观察门槛。两市开盘价未必可以同时成交，未计备用金机会成本。</small>
</main>
<script>
const data=__DATA__, el=id=>document.getElementById(id)
const avg=v=>v.reduce((s,n)=>s+n,0)/v.length,fmt=v=>(v>0?'+':'')+v.toFixed(2)
let used=[]
function detail(){
 const chosen=el('month').value==='all'?used:[used[+el('month').value]]
 const vals=[5,6,7,8,2].map(i=>avg(chosen.map(row=>row[i]))*([7,8].includes(i)?-1:1))
 const max=Math.max(...vals.map(Math.abs),.001)
 el('bars').innerHTML=vals.map((v,i)=>{
 const w=49*Math.abs(v)/max
 return '<div class="line"><span>'+['期现价差收敛','指数与基金差','期货费用','ETF 费用','替换净差'][i]+'</span><div class="track"><i style="width:'+w+'%;left:'+(v<0?50-w:50)+'%;background:'+(v<0?'#ac5028':'#117369')+'"></i></div><strong>'+fmt(v)+'</strong></div>'
 }).join('')
}
function draw(){
 const whole=data[el('code').value], n=whole.length
 used=whole.filter(r=>el('rule').value==='A'||r[1])
 const m=used.length
 el('headline').textContent='每笔平均 · 基点'
 el('stats').textContent=n+' 个月中交易 '+m+' 次，替换后 '+used.filter(r=>r[2]>0).length+' 次领先。计入未交易月份后，月均净差 '+fmt(avg(used.map(r=>r[2]))*m/n)+' 基点。'
 ;['net','new','future'].forEach((k,i)=>el(k).textContent=fmt(avg(used.map(r=>r[i+2]))))
 el('loss').textContent='期货单独亏损 '+used.filter(r=>r[4]<0).length+' 次，其中 '+used.filter(r=>r[4]<0&&r[3]>0).length+' 次仍跑赢同期新买入的 ETF。'
 el('month').replaceChildren(new Option('全部 '+m+' 笔平均','all'))
 used.forEach((r,i)=>el('month').add(new Option('20'+r[0].slice(0,2)+' 年 '+r[0].slice(-2)+' 月 · '+el('code').value+r[0],i)))
 detail()
}
el('code').onchange=el('rule').onchange=draw
el('month').onchange=detail
draw()
</script></html>
