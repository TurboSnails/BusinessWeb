<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>春节六日 · 中证 500 与沪深 300｜L-290</title>
<style>
*{box-sizing:border-box}
:root{--ink:#162f33;--muted:#506467;--red:#ae361c;--green:#00685d;--line:#dcded5}
body{margin:0;background:#fafaf5;color:var(--ink);font:15px/1.65 "PingFang SC","Microsoft Yahei",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:1040px;padding:26px clamp(14px,4vw,48px) 48px;margin:auto}
header,nav,.options{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
header{border-top:4px solid var(--ink);padding-top:10px;justify-content:space-between;color:var(--muted);font-size:13px}
a{color:var(--green);text-underline-offset:4px}
h1{font:700 clamp(27px,4.3vw,45px)/1.25 "Songti SC","STSong",serif;margin:26px 0 8px;letter-spacing:-.02em}
p{margin:6px 0 16px;color:var(--muted)}
button,select{color:inherit;background:none;font:inherit;border:0;cursor:pointer}
nav{gap:26px;border-bottom:1px solid var(--line)}
button{padding:10px 0;border-bottom:3px solid transparent}
button[aria-pressed=true]{color:var(--red);font-weight:700;border-color:currentColor}
.options{justify-content:space-between;padding:17px 0 12px}
select{border:1px solid #9caea7;padding:7px 10px;border-radius:5px;max-width:100%}
#stat{font-size:16px;font-weight:650}
#guide,footer,.body{font-size:14px;color:var(--muted)}
.grid{display:grid;grid-template-columns:68px 1fr 102px 102px 100px;align-items:center;gap:12px;text-align:right}
.heading{font-size:13px;background:var(--ink);color:white;padding:8px 12px}
.grid>:first-child,.grid>:nth-child(2){text-align:left}
summary{cursor:pointer;list-style:none;padding:8px 12px;min-height:44px;font-size:15px}
summary::-webkit-details-marker{display:none}
details{border-bottom:1px solid var(--line)}
summary:hover,details[open]{background:#eef1ea}
summary b:before{content:'＋';color:var(--muted);margin-right:5px}
details[open] summary b:before{content:'−'}
.pos{color:var(--red)}.neg{color:var(--green)}
.track{height:18px;position:relative;background:linear-gradient(to right,transparent calc(50% - .5px),#91a19f calc(50% - .5px),#91a19f calc(50% + .5px),transparent calc(50% + .5px))}
i{position:absolute;top:4px;height:10px;background:currentColor;border-radius:1px}
.body{padding:4px 16px 16px;line-height:1.9}
.muted{color:var(--muted);font-size:13px}
footer{padding-top:18px}
@media(max-width:650px){
.grid{grid-template-columns:52px minmax(0,1fr) 62px 62px 58px;gap:3px;font-size:12px;padding:8px 3px}
summary b:before{margin-right:2px}
.muted{font-size:12px}
.options{gap:8px}
#stat{font-size:14px}
.body{font-size:13px;padding:3px 10px 14px}
}
@media(max-width:365px){.grid{grid-template-columns:46px minmax(0,1fr) 54px 54px 51px;gap:2px;font-size:11px}}
</style>
<main>
<header><span>L-290　/　短线策略研究</span><a href="RESULTS.md">阅读完整复核 ↗</a></header>
<h1>春节六日，中盘领先多少？</h1>
<p>中证 500 对沪深 300　·　历史模拟，维持观察</p>
<nav aria-label="研究对象"><button id="index" aria-pressed="true">全收益指数</button><button id="future" aria-pressed="false">三月期指</button></nav>
<div class="options">
<select id="control" aria-label="选择对照">
<option value="same">同年行情相近的三段</option>
<option value="earlier">此前已结束的三段</option>
<option value="2">休市与跨度相差最多两天</option>
<option value="0">休市与跨度完全相同</option>
</select>
<strong id="stat" aria-live="polite"></strong>
</div>
<p id="guide"></p>
<div class="grid heading" id="heading"></div>
<section id="rows" aria-label="逐年结果"></section>
<footer id="note"></footer>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id), control=el('control')
const num=(v,d=2)=>v.toLocaleString('zh-CN',{maximumFractionDigits:d,minimumFractionDigits:d,signDisplay:'exceptZero'})
const date=d=>d.length===8?d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6):d
const dates=w=>date(w.start)+' 至 '+date(w.end)
const cls=v=>v>=0?'pos':'neg'
function spot(r,i){
 const k=control.value, cal=k==='2'||k==='0', m=cal?data[k][i]:r[k], e=r.event
 const peers=cal?(m.peer?[m.peer]:[]):m.peers
 const ok=cal?m.comparable:m.full
 const first=cal?m.raw:m.gap.y, v=cal?m.residual:m.gap.residual
 const about='春节 '+dates(e)+'，中盘相对收益 '+num(e.y)+'，节前 20 日相对收益 '+num(e.spread20)+'。'
 const span=cal?'<br>春节总跨度与中间间隔为 '+m.gap.join(' / ')+' 天。同年有 '+m.candidates+' 个候选。'+(peers.length?'选中对照为 '+m.otherGap.join(' / ')+' 天。':''):''
 return {y:r.year,v,first,ok,tag:peers.length?(ok?'可比':'偏远'):'无匹配',body:about+span+peers.map(p=>'<br>对照 '+dates(p)+'，相对收益 '+num(p.y)+'，行情距离 '+(cal?m.distance:p.distance).toFixed(2)).join('')}
}
function cash(r,i){
 const c=r.contract,s=data.stress[i]
 return {y:r.year,v:c.net,first:c.residual,tag:num(s.low,0),body:c.months.join(' / ')+'　'+dates(c)+'　费用 '+num(c.cost,0).slice(1)+' 元<br>若 IF 上涨 1%，配对估算变动 '+num(c.perPoint,0)+' 元。历史斜率 '+c.beta.toFixed(2)+'，前后两段分别为 '+s.early.toFixed(2)+' 和 '+s.late.toFixed(2)+'。<br>名义差 '+num(c.amount,0)+' 元，敏感度差 '+num(c.loading,0)+' 元，截距贡献 '+num(c.drift,0)+' 元。'}
}
function draw(f){
 control.hidden=f
 el('index').setAttribute('aria-pressed',String(!f))
 el('future').setAttribute('aria-pressed',String(f))
 const rows=(f?data.futures.map(cash):data.years.map(spot)).reverse()
 const valid=rows.filter(r=>Number.isFinite(r.v)), max=Math.max(...valid.map(r=>Math.abs(r.v)))
 const avg=valid.reduce((a,r)=>a+r.v,0)/valid.length
 el('stat').textContent=f?'11 年中 9 年盈利　净均 '+num(avg,0)+' 元':'剩余差均值 '+num(avg,3)+'　行情可比 '+valid.filter(r=>r.ok).length+' / '+valid.length+' 年'
 el('guide').textContent=f?'横条显示多 IC、空 IF 各一手的模拟净利（元）。剩余扣除了市场风险与历史截距，压力列再按事后不利方向调整斜率。两列仅用于归因。':'春节相对收益减对照相对收益得到原始差。各自扣除过去 60 日拟合的线性预测后得到剩余差（对数百分点）。均值包含偏远年份，缺失年份不计。'
 el('heading').innerHTML=(f?['年份','净利','剩余','净利','压力']:['年份','剩余差','原始差','剩余差','行情']).map((s,i)=>'<span>'+(i===1?'零轴居中':s)+'</span>').join('')
 const val=v=>v==null?'—':num(v,f?0:2)
 el('rows').innerHTML=rows.map(r=>'<details><summary class="grid"><b>'+r.y+'</b><span aria-hidden="true" class="track">'+(r.v==null?'':'<i class="'+cls(r.v)+'" style="'+(r.v>=0?'left':'right')+':50%;width:'+Math.abs(r.v)*49/max+'%"></i>')+'</span><span>'+val(r.first)+'</span><strong class="'+(r.v==null?'':cls(r.v))+'">'+val(r.v)+'</strong><span class="muted">'+r.tag+'</span></summary><div class="body">'+r.body+'</div></details>').join('')
 el('note').textContent='展开年份查看明细。'+(f?'两腿能否按开盘价同时成交尚未验证。':'行情可比要求所有入选窗口的前期大盘收益、相对收益与波动均在设定范围内。休市与总跨度也相近时，至多两年满足要求。')
}
el('index').onclick=()=>draw(false)
el('future').onclick=()=>draw(true)
control.onchange=()=>draw(false)
draw(false)
</script>
</html>
