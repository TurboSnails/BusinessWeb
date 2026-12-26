<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>同一笔闲钱，几点做逆回购？</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f4f6f3;color:#1c323c;font:16px/1.6 system-ui,sans-serif;font-variant-numeric:tabular-nums}main{max-width:1020px;padding:28px 18px 50px;margin:auto}
header,small,footer{font-size:14px;color:#425e67}header{letter-spacing:.12em}h1{font-size:clamp(24px,4vw,36px);margin:6px 0}p{margin:6px 0 14px}section{padding:20px;background:white;border:1px solid #d7dfdf;border-radius:14px;margin:14px 0}h2{font-size:19px;margin:0 0 8px}
.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}label{font-size:14px;color:#455a65}select{display:block;width:100%;color:#143545;font:inherit;font-size:16px;margin-top:6px;padding:9px 6px;background:white;border:1px solid #94a9ae;border-radius:7px}strong{display:block;font-size:25px;color:#155f54}
svg{display:block;width:100%;margin-top:16px}text{font:14px system-ui;fill:#526470}table{width:100%;border-collapse:collapse;text-align:right}th,td{padding:7px 4px;border-bottom:1px solid #e3e8e5}td:first-child,th:first-child{text-align:left}
a{color:#185786}#call{padding:12px;border-radius:7px;background:#e7f1ed}#annual{color:#0c584f}
@media(max-width:710px){.grid{grid-template-columns:1fr 1fr;gap:9px}main{padding:16px 10px}section{padding:13px}table{font-size:13px}strong{font-size:20px}text{font-size:21px}td,th{padding:6px 1px}}
</style>
<main><header>L-265　/　沪深一天期逆回购</header><h1>同一笔闲钱，几点做逆回购？</h1>
<p>按历史利率比较提前出借和 15:00 后出借。两边本金、手续费和计息天数相同，只调整一天中的执行时间。</p>
<div class="grid">
<label>交易所<select id="m"><option value="H">沪市 204001</option><option value="S">深市 131810</option></select></label>
<label>提前出借时间<select id="time"><option value="1">13:00 后</option><option value="0">10:30 后</option><option value="2">14:00 后</option></select></label>
<label>每次闲钱<select id="principal"><option value="100000">10 万元</option><option value="10000">1 万元</option><option value="50000">5 万元</option><option value="500000">50 万元</option><option value="1000000">100 万元</option></select></label>
<label>成交假设<select id="mode"><option value="2">区间首笔</option><option value="3">两边晚 5 分钟</option><option value="4">提前单晚半小时</option><option value="5">提前单首 5 分钟最低</option></select></label>
</div>
<section>
<div class="grid"><div>累计多得<strong id="gain"></strong></div><div>平均每次多得<strong id="each"></strong></div><div>单利年化差<strong id="bp"></strong></div><div>提前更好<strong id="win"></strong></div></div>
<svg viewBox="0 0 840 245" role="img" aria-label="逐日累计净利息差额，单位为元"></svg>
<p id="call"></p><small id="count"></small></section>
<section><h2>分年核对</h2>
<table><thead><tr><th>年份</th><th>次数</th><th>提前净息</th><th>收盘后净息</th><th>年化差¹</th></tr></thead><tbody></tbody></table>
<small>¹ 净息单位为元，差值以基点表示。1 基点为 0.01 个百分点。年度按委托日划分，首尾可能不足一年。</small></section>
<footer>先确认当天无需再用这笔现金。利率是历史分时成交代理，不能保证当前能成交。假设每千元一次手续费 0.01 元，另备缓冲，利息不复投。不同频率的样本期不同，切换假设时请结合图中同日比较。<br><a href="RESULTS.md">研究报告</a> · <a href="PLAN.md">原方案</a> · <a href="CHECK.md">报价核对</a></footer></main>
<script>
const data=PAYLOAD265,$=id=>document.getElementById(id),fmt=(x,n=2)=>x.toLocaleString('zh-CN',{minimumFractionDigits:n,maximumFractionDigits:n}),sg=x=>(x>0?'+':'')+fmt(x);
function draw(){
 const key=$('m').value,t=+$('time').value,cash=+$('principal').value,k=+$('mode').value;
 const rows=data[key].filter(r=>r[k]),net=(r,n)=>Math.floor((cash*r*n+182500)/365000)-cash/1000;
 let total=0,span=0,base=0,win=0,loss=0;const curve=[0],by={};
 for(const r of rows){
 const n=r[1],a=net(r[k][t],n),b=net(r[k][3],n);base+=net(r[2][t],n)-net(r[2][3],n);
 total+=a-b;span+=n;curve.push(total/100);win+=+(a>b);loss+=+(a<b);
 const z=by[r[0].slice(0,4)]??={n:0,a:0,b:0,d:0};z.n++;z.a+=a;z.b+=b;z.d+=n;
 }
 const bp=(c,n)=>c*36500/(cash*n);
 $('gain').textContent=sg(total/100)+' 元';$('each').textContent=sg(total/rows.length/100)+' 元';$('bp').textContent=sg(bp(total,span))+' 基点';$('win').textContent=win+' / '+rows.length;
 const hi=Math.max(...curve),lo=Math.min(...curve),y=v=>20+174*(hi-v)/(hi-lo||1);
 let h='';
 for(const v of new Set([hi,0,lo])){if(v&&Math.abs(y(v)-y(0))<23)continue;h+='<text x="105" text-anchor="end" y="'+(y(v)+6)+'">'+fmt(v,1)+'</text><path d="M116 '+y(v)+'H812" stroke="'+(v?'#d8e3e3':'#829b9d')+'"/>'}
 h+='<polyline fill="none" stroke="#187365" stroke-width="3" points="'+curve.map((v,i)=>[116+i*696/rows.length,y(v)].join(',')).join(' ')+'"/><text x="116" y="231">'+rows[0][0]+'</text><text x="812" y="231" text-anchor="end">'+rows.at(-1)[0]+'</text>';
 document.querySelector('svg').innerHTML=h;
 $('call').textContent='累计净利息差（元）。这 '+rows.length+' 个交易日共计息 '+span+' 天，提前出借多得 '+win+' 次、持平 '+(rows.length-win-loss)+' 次、少得 '+loss+' 次。';
 $('count').textContent='同一批日期按两边区间首笔计算，年化差为 '+sg(bp(base,span))+' 基点。只按实际计息日数折算，不填补缺失日。';
 document.querySelector('tbody').innerHTML=Object.entries(by).map(([year,z])=>'<tr><td>'+year+'</td><td>'+z.n+'</td><td>'+fmt(z.a/100)+'</td><td>'+fmt(z.b/100)+'</td><td>'+sg(bp(z.a-z.b,z.d))+'</td></tr>').join('');
}
document.querySelectorAll('select').forEach(e=>e.onchange=draw);draw()
</script></html>
