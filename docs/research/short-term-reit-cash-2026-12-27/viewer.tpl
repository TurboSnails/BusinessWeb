<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>除息日的前五分钟 · L-277</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;padding:30px 5%;max-width:910px;color:#1a3544;background:#f5f7f7;font:16px/1.65 system-ui,sans-serif;font-variant-numeric:tabular-nums}
a,small{color:#195c70}h1{font-size:clamp(24px,5vw,36px);line-height:1.2;margin:18px 0 12px}h2{font-size:19px;margin:12px 0}p{margin:8px 0 16px}section{border:1px solid #ccdadd;background:white;border-radius:14px;padding:18px;margin:16px 0}label{display:block}select{width:100%;font:inherit;padding:8px;border-radius:8px;color:inherit;background:white;border:1px solid #9ab1b7}strong{color:#9a3f12}small{display:block;font-size:14px}
.line{display:grid;grid-template-columns:7em 1fr 5.2em;align-items:center;gap:8px;margin:12px 0}b{text-align:right}i{display:block;height:14px;position:relative;border-radius:3px}.track{background:linear-gradient(90deg,#edf2f3 49.6%,#38515b 49.6% 50.4%,#edf2f3 50.4%);padding:5px 0}
@media(max-width:520px){body{font-size:15px;padding:20px 4%}section{padding:14px}.line{grid-template-columns:6em 1fr 4.6em;gap:4px}}
</style>
<main><a href="RESULTS.md">← 回测报告</a>
<h1>除息日的前五分钟</h1>
<p>登记日开盘买入公募 REITs，次日卖出。买价、现金分红和每边 10 基点成本不变，只改卖出报价。</p>
<section><h2>同一批交易的净收益 · 基点</h2>
<label for="sample">选择样本或单笔记录</label>
<select id="sample"><option value="all">全部 48 笔 · 35 个买日等权</option></select>
<div id="chart"></div><small>中线为零。每次选择按该组最大绝对值缩放。100 基点为 1%。次根开盘价是下一段首笔报价的代理，可能晚于 09:35。</small></section>
<section><h2>卖单能否在五分钟内成交？</h2><div id="volume" aria-live="polite"></div></section>
<small>五分钟行情可配对的部分记录，覆盖 2026 年 4 至 11 月，部分产品仅覆盖近期。按单位本金算收益，数量来自独立的百万元账户。历史模拟无法证明真实成交。</small></main>
<script>
const rows=__ROWS__, el=id=>document.getElementById(id)
rows.forEach(([d,c,a,b,z,n,v],i)=>el('sample').add(new Option(d+' · '+c+(n===null?' · 无持仓':n>v?' · 超量':''),i)))
function draw(){
 const k=el('sample').value, all=k==='all', data=all?rows:[rows[+k]]
 const days=[...new Set(data.map(r=>r[0]))], mean=a=>a.reduce((u,v)=>u+v,0)/a.length
 const vals=[2,3,4].map(i=>mean(days.map(d=>mean(data.filter(r=>r[0]===d).map(r=>r[i])))))
 const peak=Math.max(...vals.map(Math.abs),.01)
 el('chart').innerHTML=vals.map((v,i)=>{
 const w=Math.abs(v)*49/peak
 return '<div class="line"><span>'+['开盘价','首根收盘价','次根开盘价'][i]+'</span><div class="track"><i style="background:'+(v<0?'#aa4b1f':'#16786f')+';width:'+w+'%;left:'+(v<0?50-w:50)+'%"></i></div><b>'+(v>0?'+':'')+v.toFixed(2)+'</b></div>'
 }).join('')
 const [d,c,a,b,z,n,v]=data[0]
 el('volume').innerHTML=all?'46 笔有持仓的记录中，<strong>21 笔</strong>模拟卖出量超过开盘后五分钟成交总量。卖出量已经按全天成交量的 1% 封顶。':n===null?'账户当天没有这笔持仓。':'模拟卖出 '+n.toLocaleString()+' 份，开盘后五分钟共成交 '+v.toLocaleString()+' 份。卖出量相当于这段成交量的 <strong>'+(n/v).toFixed(2)+' 倍</strong>。'+(n>v?'模拟成交数量过高。':'仍需核实竞价成交量。')
}
el('sample').onchange=draw;draw()
</script></html>
