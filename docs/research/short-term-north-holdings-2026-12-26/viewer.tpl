<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>阴缩阳放的两种持股方向 · L-263</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f4f5ef;color:#182f35;font:16px/1.55 system-ui,sans-serif;font-variant-numeric:tabular-nums}main{max-width:1060px;margin:auto;padding:32px 20px 48px}small,footer{color:#50626a}header{font-weight:650;letter-spacing:.12em;color:#326377;font-size:13px}h1{font-size:clamp(24px,4vw,36px);margin:8px 0}p{margin:6px 0 18px}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}article,section{border:1px solid #d9ded8;border-radius:12px;padding:16px;background:white}h2{font-size:18px;margin:0 0 6px;display:flex;justify-content:space-between;align-items:center;gap:5px;flex-wrap:wrap}b{color:#265b9b}svg{display:block;width:100%;touch-action:pan-y}text{font:14px system-ui;fill:#526470}input{accent-color:#285b9a;width:100%;margin:0}output{font-size:14px;display:block;min-height:3.3em}section{margin:16px 0}select{padding:5px;font:inherit;font-size:14px;border:1px solid #afbbbd;border-radius:6px;background:white;color:inherit}table{width:100%;text-align:right;border-collapse:collapse;margin:8px 0}th,td{padding:7px 3px;border-bottom:1px solid #e4e8e2}th:first-child{text-align:left;font-weight:500}footer{font-size:14px}a{color:#21578e}@media(max-width:720px){main{padding:18px 12px}.grid{grid-template-columns:1fr}table{font-size:13px}article,section{padding:12px}}
</style>
<main>
<header>L-263　/　沪深股通持股核查</header>
<h1>同一只股票，量价相似，持股方向相反</h1>
<p id="intro"></p><div class="grid"></div>
<section><h2>与同股走势相近的五次对照相比<select aria-label="选择样本" id="group"><option value="all">全部匹配</option><option value="off">当日没上前十榜</option><option value="active">期初活跃组</option><option value="draw">其余抽取组</option><option value="early">2021 年前</option><option value="late">2021 年起</option><option value="spaced">间隔至少 15 日</option></select></h2>
<small id="n"></small><table><thead><tr><th>指标</th><th>形态</th><th>对照</th><th>差值¹</th></tr></thead><tbody></tbody></table>
<small>¹ 差值单位为百分点，用未取整数相减。持股增加按期末股数大于期初计算。后五日增持只看六个窗口均有后续资料的记录，五日净收益使用全部匹配记录。</small></section>
<footer>仅展示历史案例，反例按事前规则选取，不能估计发生率。两图各自缩放，首日灰柱用于比较前日成交量，持股线遇缺数断开。<a href="RESULTS.md">研究报告</a> · <a href="PLAN.md">抽样和匹配方法</a></footer>
</main><script>
const data=DATA_HERE;
const dec=(x,n=2)=>x.toLocaleString('zh-CN',{minimumFractionDigits:n,maximumFractionDigits:n});
const signed=(x,n=2)=>(x>0?'+':'')+dec(x,n);
document.querySelector('#intro').textContent='代码 '+data.code+'。红色为阳线，绿色为阴线，蓝线为北向合计持股相对起点的变化。拖动滑块或点选图中日期查看明细。';
for(const w of data.examples){
 const box=document.createElement('article'), diff=w[10].hold-w[0].hold;
 box.innerHTML='<h2>'+w[10].day+'<b>'+signed(diff/10000)+' 万股</b></h2><svg viewBox="0 0 436 318" role="img" aria-label="十一日行情和持股变化"></svg><input type="range" aria-label="选择日期" min="0" max="10" value="10"><output></output>';
 document.querySelector('.grid').append(box);
 const svg=box.querySelector('svg'),bar=box.querySelector('input'),out=box.querySelector('output');
 const lo=Math.min(...w.map(d=>d.low)),hi=Math.max(...w.map(d=>d.high)),v=Math.max(...w.map(d=>d.volume)),y=p=>26+76*(hi-p)/(hi-lo);
 const X=i=>23+i*39,H=w.map(d=>d.hold===null?null:d.hold-w[0].hold),scale=Math.max(...H.map(Math.abs)),Y=i=>251-37*H[i]/scale;
 let s='<rect class="focus" width="32" height="293" fill="#ecf1f9"/><text x="5" y="16">价格（元）　'+dec(lo)+' – '+dec(hi)+'</text><text x="5" y="126">成交量（万股）　最高 '+dec(v/10000,0)+'</text><text x="5" y="207">持股变化（万股）　范围 ±'+dec(scale/10000)+'</text>';
 const line=(a,b,c,d,color,width=1)=>'<line x1="'+a+'" y1="'+b+'" x2="'+c+'" y2="'+d+'" stroke="'+color+'" stroke-width="'+width+'"/>';
 for(const n of [107,186,251])s+=line(4,n,431,n,'#c7d0d5');
 w.forEach((d,i)=>{
  const color=d.open===d.close?'#7e8c95':d.close>d.open?'#bf4742':'#127968',x=X(i);
  s+=line(x,y(d.low),x,y(d.high),color,1.6)+line(x,y(d.open),x,y(d.open)+(d.open===d.close?1.5:Math.sign(d.open-d.close)*Math.max(1.5,Math.abs(y(d.close)-y(d.open)))),color,16)+line(x,185,x,185-52*d.volume/v,i?color:'#acb6bf',18);
  if(H[i]!==null){if(i&&H[i-1]!==null)s+=line(X(i-1),Y(i-1),x,Y(i),'#265b9b',2);s+='<circle cx="'+x+'" cy="'+Y(i)+'" r="3.4" fill="#265b9b"/>'}
  if(i%2===0)s+='<text text-anchor="middle" x="'+x+'" y="310">'+d.day.slice(5)+'</text>';
 });
 svg.innerHTML=s;
 function show(){
  const i=+bar.value,d=w[i];svg.querySelector('.focus').setAttribute('x',X(i)-16);
  out.innerHTML=d.day+'　开 '+dec(d.open)+'　收 '+dec(d.close)+'<br>成交 '+dec(d.volume/10000)+' 万股　持股 '+(d.hold===null?'缺记录':dec(d.hold/10000)+' 万股');
 }
 bar.oninput=show;svg.onclick=e=>{bar.value=Math.round(((e.clientX-svg.getBoundingClientRect().left)*436/svg.clientWidth-23)/39);show()};show()
}
const group=document.querySelector('#group');
group.onchange=()=>{
 const g=data.stats[group.value];
 document.querySelector('#n').textContent=g.codes+' 只股票 · '+dec(g.n,0)+' 次匹配 · '+dec(g.follow,0)+' 次可核对后五日';
 document.querySelector('tbody').innerHTML=[['up','十日增持比例'],['share','净增股数占成交量'],['later','后五日增持比例'],['net','五日净收益']].map(([k,title])=>'<tr><th>'+title+'</th>'+g[k].map((x,i)=>'<td>'+(i===2?signed(x*100,3):dec(x*100,3)+'%')+'</td>').join('')+'</tr>').join('')
};group.onchange();
</script></html>
