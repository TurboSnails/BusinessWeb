<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>阴缩阳放，谁在净买？ · L-266</title>
<style>
*{box-sizing:border-box}body{background:#f4f5f0;color:#162e32;font:16px/1.6 system-ui,sans-serif;margin:0 auto;padding:24px 3vw 42px;max-width:1100px;font-variant-numeric:tabular-nums}a{color:#0e6466}header,.bar,.cols,.metrics,footer{display:flex;align-items:center;justify-content:space-between;gap:10px}header{font-size:14px}h1{font-size:clamp(26px,4vw,40px);margin:20px 0 3px;line-height:1.25}p{margin:8px 0 18px}.sub,small,footer{color:#52656a;font-size:14px}.bar{flex-wrap:wrap;margin:22px 0 12px}select,button{border:1px solid #b6c7c3;border-radius:7px;background:white;color:#163b40;font:inherit;font-size:15px;padding:8px;min-height:42px;max-width:100%;cursor:pointer}button:hover{background:#dfefed}select{min-width:0}#pair{width:100%;max-width:340px}.cols{align-items:stretch;gap:16px}article{border:1px solid #dbe2da;background:white;min-width:0;flex:1;border-radius:14px;padding:16px}h2{margin:0;font-size:21px}article b{font-size:19px;line-height:1.2}.metrics{margin:9px 0 0;align-items:baseline;gap:4px}.metrics span{display:flex;flex-direction:column}.buy{color:#a13625}.sell{color:#007666}.cursor{display:flex;gap:12px;align-items:center;margin:12px 0;padding:9px 14px;border-radius:8px;background:#e2eae4}.cursor label{white-space:nowrap}input{width:100%;min-width:0;accent-color:#10555c}.quote{font-size:14px;background:#f4f6f5;padding:10px;border-radius:6px;min-height:70px}svg{display:block;width:100%;margin:8px 0;touch-action:pan-y}svg text{font-size:14px;fill:#4c6063}footer{margin-top:16px;display:block}#when{font-weight:600}button{min-width:42px}button:focus-visible,select:focus-visible,input:focus-visible{outline:3px solid #318079} @media(max-width:760px){.cols{display:block}article{padding:12px;margin-bottom:12px}.metrics small{font-size:13px}#pair{max-width:none}.bar{gap:6px}.cursor{position:sticky;top:0;z-index:2}.metrics b{font-size:17px}body{padding-top:14px}.quote{font-size:13px}}
</style>
<header><span>台股研究　/　L-266</span><a href="RESULTS.md">返回完整报告</a></header>
<h1>同样阴缩阳放，谁在净买？</h1>
<p>两只股票十天内都符合形态。左侧（手机上方）外资与投信都净买，另一只都净卖。按同日走势和成交金额的相似度排序，未按后续涨跌挑选。</p>
<div class="bar"><select id="pair" aria-label="案例"></select><div><button id="back" aria-label="上一对">←</button> <button id="next" aria-label="下一对">→</button></div>
<select id="who" aria-label="累计净买方"><option>外资</option><option>投信</option><option>自营商</option><option>三类合计</option></select></div>
<div class="cursor"><label for="day">查看 <span id="when"></span></label><input type="range" id="day" min="1" max="10" value="10"></div>
<div class="cols"><article></article><article></article></div>
<footer>红色为阳线，绿色为阴线，灰色为平盘。成交量比较用前一交易日，第一根也有前日基准。累计净买从首日开始累加，虚线为零。图表各自缩放，股数单位为万股。外资指外陆资，不含外资自营商。配对专为展示反例，不能由配对数量推算出现概率。<br>资料来自台湾证交所及公开历史档案。<a href="RESULTS.md">查看全部样本与费用</a></footer>
<script>
const data=__INPUT__;
const el=id=>document.getElementById(id), pair=el('pair'), who=el('who'), day=el('day');
const fmt=(x,n=1)=>x.toLocaleString('zh-CN',{maximumFractionDigits:n,minimumFractionDigits:n});
const signed=(x,n=1)=>(x>0?'+':'')+fmt(x,n);
const date=d=>String(d).slice(4,6)+'/'+String(d).slice(6);
const color=n=>n>0?'#b14831':n<0?'#00806c':'#8a9799';
data.forEach((p,i)=>pair.add(new Option((i+1)+' / '+data.length+'　'+date(p[0][1][10][0])+'　'+p[0][0]+' 与 '+p[1][0],i)));
function plot([code,rows],index){
 const a=rows.slice(1), k=who.selectedIndex, n=+day.value;
 let sum=0,counts=[0,0,0,0];
 const flow=a.map((r,i)=>{
 const s=Math.sign(r[4]-r[1]);if(s){let j=s>0?0:2;counts[j+1]++;if(s*(r[5]-rows[i][5])>0)counts[j]++}
 sum+=k===3?r[6]+r[7]+r[8]:r[6+k];return sum/10000});
 const high=Math.max(...a.map(r=>r[2])),low=Math.min(...a.map(r=>r[3])),maxV=Math.max(...a.map(r=>r[5]));
 const top=Math.max(0,...flow),bot=Math.min(0,...flow);
 const x=i=>70+32*i, y=p=>28+104*(high-p)/(high-low||1), f=p=>300+80*(top-p)/(top-bot||1);
 const text=(u,v,t)=>'<text x="'+u+'" y="'+v+'">'+t+'</text>';
 const line=(x1,y1,x2,y2,c,w=1)=>'<line x1="'+x1+'" x2="'+x2+'" y1="'+y1+'" y2="'+y2+'" stroke="'+c+'" stroke-width="'+w+'"/>';
 let g='<svg viewBox="0 0 380 409" role="img" aria-label="'+code+' 十日价格、成交股数和累计净买入"><rect x="'+(x(n-1)-15)+'" y="19" width="30" height="369" rx="4" fill="#edf1e6"/>';
 g+=text(0,14,'股价 · 新台币')+text(0,33,fmt(high,2))+text(0,137,fmt(low,2))+text(0,171,'成交量 · 万股')+text(0,191,fmt(maxV/1e4,0))+text(0,280,who.value+'累计净买 · 万股');
 for(let h of [28,132,186,244,300,380])g+=line(56,h,374,h,'#dde5e3');
 g+=text(0,305,fmt(top,0))+text(0,385,fmt(bot,0))+'<g stroke-dasharray="4 4">'+line(55,f(0),374,f(0),'#697b79')+'</g>';
 a.forEach(([d,o,h,l,c,v],i)=>{
 const col=color(c-o);
 g+=line(x(i),y(h),x(i),y(l),col,1.6)+line(x(i),y(o),x(i),y(c)+(o===c?1.4:0),col,15)+line(x(i),244,x(i),244-58*v/maxV,col,16);
 if(i)g+=line(x(i-1),f(flow[i-1]),x(i),f(flow[i]),'#285987',2.4);
 if(i===0||i===9)g+=text(x(i)-19,405,date(d));
 });
 g+='<circle cx="'+x(n-1)+'" cy="'+f(flow[n-1])+'" r="4" fill="#285987"/>';
 a.forEach((r,i)=>g+='<rect x="'+(x(i)-16)+'" width="32" height="409" fill="transparent" data-day="'+(i+1)+'"/>');
 const row=rows[n], prev=rows[n-1],delta=flow[n-1]-(flow[n-2]||0);
 return '<h2>'+code+'　<span class="'+(index?'sell':'buy')+'">'+(index?'两类净卖':'两类净买')+'</span></h2><div class="metrics"><span><small>十日涨跌</small><b>'+signed((a[9][4]/rows[0][4]-1)*100,2)+'%</b></span><span><small>阳放 / 阴缩</small><b>'+counts[0]+'/'+counts[1]+' · '+counts[2]+'/'+counts[3]+'</b></span><span><small>'+who.value+'十日 · 万股</small><b style="color:'+color(sum)+'">'+signed(sum/1e4)+'</b></span></div>'+g+'</svg><div class="quote">'+date(row[0])+'　开 '+row[1]+'　收 '+row[4]+'　量比前日 '+signed(100*(row[5]/prev[5]-1))+'%<br>'+who.value+'当日 '+signed(delta,2)+' 万股，累计 '+signed(flow[n-1],2)+' 万股</div>'
}
function show(){const p=data[+pair.value]; el('when').textContent=date(p[0][1][+day.value][0]);document.querySelectorAll('article').forEach((b,i)=>b.innerHTML=plot(p[i],i))}
pair.onchange=who.onchange=day.oninput=show;
el('next').onclick=()=>{pair.selectedIndex=(pair.selectedIndex+1)%data.length;show()};
el('back').onclick=()=>{pair.selectedIndex=(pair.selectedIndex+data.length-1)%data.length;show()};
document.querySelector('.cols').onclick=e=>{if(e.target.dataset.day){day.value=e.target.dataset.day;show()}};
show();
</script></html>
