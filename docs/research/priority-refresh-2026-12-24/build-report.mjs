// 由复核数据生成公开报告（美国九家、港股十一家、A 股九家与美股外国公司四家、A 股龙头十三家、大公司十三家与四家港股、港股第二批十六家、主题研究筛出十二家、美国软件支付九家、大银行保险券商十四家、跌了很多的美国大公司九家、评级还是「条件关注」的港股和外国公司十一家、按旧估价写着「可以留意」「先查清楚」的美股和外国公司十八家、市值最大的美国公司十八家、旧估价写着「可以留意」「先查清楚」的 A 股和港股二十六家、还写着「条件关注」的美国公司十九家、机会雷达里的三十三家各一份）。用法：node docs/research/priority-refresh-2026-12-24/build-report.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { priceStudy } from '../../../src/data/coverage202612/model.ts'
import { PRIORITY_REPORT, priorityRows } from '../../../src/data/coverage202612/priority.ts'
import { HK_REPORT, hkRows } from '../../../src/data/coverage202612/priorityHk.ts'
import { CN_ADR_REPORT, cnAdrRows } from '../../../src/data/coverage202612/priorityCnAdr.ts'
import { CN_BIG_REPORT, cnBigRows } from '../../../src/data/coverage202612/priorityCnBig.ts'
import { BIG_REPORT, bigRows } from '../../../src/data/coverage202612/priorityBig.ts'
import { EVENT_REPORT, eventRows, outsideRows } from '../../../src/data/coverage202612/priorityEvent.ts'
import { HK2_REPORT, hk2Rows } from '../../../src/data/coverage202612/priorityHk2.ts'
import { POOL_REPORT, poolOutsideRows, poolRows } from '../../../src/data/coverage202612/priorityPool.ts'
import { SOFTWARE_REPORT, softwareRows } from '../../../src/data/coverage202612/prioritySoftware.ts'
import { FIN_REPORT, finRows } from '../../../src/data/coverage202612/priorityFin.ts'
import { FALLEN_REPORT, fallenRows } from '../../../src/data/coverage202612/priorityFallen.ts'
import { COND_REPORT, condRows } from '../../../src/data/coverage202612/priorityCond.ts'
import { LEAD_REPORT, leadRows } from '../../../src/data/coverage202612/priorityLead.ts'
import { TOP_REPORT, topRows } from '../../../src/data/coverage202612/priorityTop.ts'
import { PLAIN_REPORT } from '../../../src/data/coverage202612/priorityPlain.ts'
import { plainRows } from '../../../src/data/coverage202612/priorityPlain2.ts'
import { UCOND_REPORT } from '../../../src/data/coverage202612/priorityUcond.ts'
import { ucondRows } from '../../../src/data/coverage202612/priorityUcond2.ts'
import { RADAR_REPORT } from '../../../src/data/coverage202612/priorityRadar.ts'
import { radarRows } from '../../../src/data/coverage202612/priorityRadarRows.ts'

const nameOf = {
  'cn:002463': '沪电股份（002463）', 'cn:002916': '深南电路（002916）', 'cn:600183': '生益科技（600183）', 'cn:002384': '东山精密（002384）', 'cn:603296': '华勤技术（603296）', 'cn:000977': '浪潮信息（000977）', 'cn:300857': '协创数据（300857）', 'cn:601816': '京沪高铁（601816）', 'cn:601766': '中国中车（601766）', 'cn:002008': '大族激光（002008）', 'cn:301200': '大族数控（301200）', 'cn:688111': '金山办公（688111）', 'cn:300033': '同花顺（300033）', 'cn:002709': '天赐材料（002709）', 'hk:00669': '创科实业（00669）', 'hk:00300': '美的集团港股（00300）', 'hk:06181': '老铺黄金（06181）', 'hk:09992': '泡泡玛特（09992）', 'hk:01698': '腾讯音乐港股（01698）', 'hk:00241': '阿里健康（00241）', 'hk:01810': '小米集团（01810）', 'adr:TME': '腾讯音乐美股（TME）', 'us:JKHY': '杰克亨利（JKHY）', 'us:FDS': 'FactSet（FDS）', 'us:PAYX': '沛齐（PAYX）', 'us:TMUS': 'T-Mobile（TMUS）', 'us:CPAY': 'Corpay（CPAY）', 'us:HSY': '好时（HSY）', 'us:FICO': '费埃哲（FICO）', 'us:DELL': '戴尔（DELL）', 'us:TPR': 'Tapestry（TPR）', 'us:APP': 'AppLovin（APP）', 'us:RL': '拉夫劳伦（RL）', 'us:APH': '安费诺（APH）',
  'us:SYF': 'Synchrony（SYF）', 'us:CF': 'CF 工业（CF）', 'us:APA': 'APA（APA）', 'us:HIG': '哈特福德保险（HIG）', 'us:EIX': '爱迪生国际（EIX）', 'us:PCG': 'PG&E（PCG）', 'us:UAL': '美联航（UAL）', 'us:DAL': '达美航空（DAL）', 'us:T': 'AT&T（T）', 'us:CMCSA': '康卡斯特（CMCSA）', 'us:LDOS': 'Leidos（LDOS）', 'us:TXT': '德事隆（TXT）', 'us:IT': '加特纳（IT）', 'us:CTSH': '高知特（CTSH）', 'us:GDDY': 'GoDaddy（GDDY）', 'us:CAI': 'Caris（CAI）', 'us:COO': '库博医疗（COO）', 'us:KR': '克罗格（KR）', 'us:GEHC': 'GE 医疗（GEHC）',
  'cn:000426': '兴业银锡（000426）', 'cn:002155': '湖南黄金（002155）', 'cn:002532': '天山铝业（002532）', 'cn:600595': '中孚实业（600595）', 'cn:600711': '盛屯矿业（600711）', 'cn:600295': '鄂尔多斯（600295）', 'hk:01898': '中煤能源港股（01898）', 'cn:301358': '湖南裕能（301358）', 'cn:300373': '扬杰科技（300373）', 'cn:688213': '思特威（688213）', 'cn:002841': '视源股份（002841）', 'cn:002236': '大华股份（002236）', 'cn:603379': '三美股份（603379）', 'cn:000997': '新大陆（000997）', 'cn:000623': '吉林敖东（000623）', 'cn:002432': '九安医疗（002432）', 'cn:600062': '华润双鹤（600062）', 'cn:688331': '荣昌生物（688331）', 'cn:688336': '三生国健（688336）', 'cn:601128': '常熟银行（601128）', 'cn:000729': '燕京啤酒（000729）', 'cn:002558': '巨人网络（002558）', 'cn:600363': 'ST联光（600363）', 'hk:06098': '碧桂园服务（06098）', 'hk:03896': '金山云（03896）', 'hk:09678': '云知声（09678）',
  'us:AAPL': '苹果（AAPL）', 'us:AMZN': '亚马逊（AMZN）', 'us:META': 'Meta（META）', 'us:TSLA': '特斯拉（TSLA）', 'us:BRK.B': '伯克希尔（BRK.B）', 'us:WMT': '沃尔玛（WMT）', 'us:LLY': '礼来（LLY）', 'us:JPM': '摩根大通（JPM）', 'us:V': '维萨（V）', 'us:MA': '万事达（MA）', 'us:JNJ': '强生（JNJ）', 'us:XOM': '埃克森美孚（XOM）', 'us:COST': '开市客（COST）', 'us:MU': '美光（MU）', 'us:ABBV': '艾伯维（ABBV）', 'us:AMD': 'AMD（AMD）', 'us:NFLX': '奈飞（NFLX）', 'us:CSCO': '思科（CSCO）',
  'us:CFG': '公民金融（CFG）', 'us:RF': '地区金融（RF）', 'us:PNC': 'PNC 金融（PNC）', 'us:TFC': '特鲁斯特银行（TFC）', 'us:PRU': '保德信金融（PRU）', 'us:SMCI': '超微电脑（SMCI）', 'us:APTV': '安波福（APTV）', 'us:LEN': '莱纳房屋（LEN）', 'us:NVR': 'NVR 房屋（NVR）', 'us:FIS': '富达信息（FIS）', 'ndx:ALNY': 'Alnylam 制药（ALNY）', 'adr:VALE': '淡水河谷（VALE）', 'adr:VIPS': '唯品会（VIPS）', 'adr:MNSO': '名创优品（MNSO）', 'adr:EDU': '新东方美股（EDU）', 'hk:09901': '新东方港股（09901）', 'adr:SE': 'Sea（SE）', 'adr:PAGS': 'PagSeguro（PAGS）', 'adr:STNE': 'StoneCo（STNE）',
  'hk:09961': '携程港股（09961）', 'adr:TCOM': '携程美股（TCOM）', 'hk:01024': '快手（01024）', 'hk:06618': '京东健康（06618）', 'hk:02331': '李宁（02331）', 'hk:02313': '申洲国际（02313）', 'hk:00914': '海螺水泥港股（00914）', 'cn:600585': '海螺水泥（600585）', 'hk:00836': '华润电力（00836）', 'hk:02057': '中通快递港股（02057）', 'adr:ZTO': '中通快递美股（ZTO）', 'hk:09626': '哔哩哔哩港股（09626）', 'adr:BILI': '哔哩哔哩美股（BILI）', 'adr:ASML': '阿斯麦（ASML）', 'adr:SAP': 'SAP（SAP）',
  'us:BKNG': '缤客（BKNG）', 'us:ZTS': '硕腾（ZTS）', 'us:BSX': '波士顿科学（BSX）', 'adr:NVO': '诺和诺德（NVO）', 'us:CVS': 'CVS 健康（CVS）', 'adr:NU': 'Nubank（NU）', 'us:KKR': 'KKR（KKR）', 'us:MS': '摩根士丹利（MS）', 'us:GS': '高盛（GS）',
  'hk:02318': '中国平安港股（02318）', 'cn:601318': '中国平安（601318）', 'hk:02601': '中国太保港股（02601）', 'cn:601601': '中国太保（601601）', 'hk:02628': '中国人寿港股（02628）', 'cn:601628': '中国人寿（601628）', 'hk:01336': '新华保险港股（01336）', 'cn:601336': '新华保险（601336）', 'hk:01398': '工商银行港股（01398）', 'cn:601398': '工商银行（601398）', 'hk:01288': '农业银行港股（01288）', 'cn:601288': '农业银行（601288）', 'hk:03988': '中国银行港股（03988）', 'cn:601988': '中国银行（601988）', 'hk:00939': '建设银行港股（00939）', 'cn:601939': '建设银行（601939）', 'hk:03328': '交通银行港股（03328）', 'cn:601328': '交通银行（601328）', 'hk:03968': '招商银行港股（03968）', 'cn:600036': '招商银行（600036）', 'hk:01658': '邮储银行港股（01658）', 'cn:601658': '邮储银行（601658）', 'hk:06030': '中信证券港股（06030）', 'cn:600030': '中信证券（600030）', 'hk:06881': '中国银河港股（06881）', 'cn:601881': '中国银河（601881）', 'hk:03908': '中金公司港股（03908）', 'cn:601995': '中金公司（601995）',
  'us:CRM': '赛富时（CRM）', 'us:INTU': '财捷（INTU）', 'us:ADSK': '欧特克（ADSK）', 'us:NOW': 'ServiceNow（NOW）', 'us:ORCL': '甲骨文（ORCL）', 'us:WDAY': 'Workday（WDAY）', 'us:PYPL': '贝宝（PYPL）', 'us:XYZ': 'Block（XYZ）', 'us:ACN': '埃森哲（ACN）',
  'cn:601138': '工业富联（601138）', 'hk:02382': '舜宇光学（02382）', 'cn:002906': '华阳集团（002906）', 'cn:300014': '亿纬锂能（300014）', 'cn:605117': '德业股份（605117）', 'cn:688411': '海博思创（688411）', 'cn:300408': '三环集团（300408）', 'cn:000960': '锡业股份（000960）', 'cn:002407': '多氟多（002407）', 'cn:688378': '奥来德（688378）', 'us:GLW': '康宁（GLW）', 'us:MDT': '美敦力（MDT）',
  'hk:09618': '京东集团（09618）', 'adr:JD': '京东美股（JD）', 'hk:02618': '京东物流（02618）', 'hk:00780': '同程旅行（00780）', 'hk:00288': '万洲国际（00288）', 'hk:00992': '联想集团（00992）', 'hk:00285': '比亚迪电子（00285）', 'hk:06690': '海尔智家港股（06690）', 'cn:600690': '海尔智家（600690）', 'hk:01099': '国药控股（01099）', 'hk:00175': '吉利汽车（00175）', 'hk:02333': '长城汽车港股（02333）', 'cn:601633': '长城汽车（601633）', 'hk:01772': '赣锋锂业港股（01772）', 'cn:002460': '赣锋锂业（002460）', 'hk:01378': '中国宏桥（01378）', 'hk:00390': '中国中铁港股（00390）', 'cn:601390': '中国中铁（601390）', 'hk:01186': '中国铁建港股（01186）', 'cn:601186': '中国铁建（601186）', 'hk:01800': '中国交建港股（01800）', 'cn:601800': '中国交建（601800）', 'hk:00267': '中信股份（00267）',
  'adr:LEGN': '传奇生物（LEGN）', 'cn:603259': '药明康德（603259）', 'hk:02359': '药明康德港股（02359）', 'us:USB': '合众银行（USB）', 'us:STT': '道富银行（STT）', 'us:CB': '丘博保险（CB）', 'us:RMD': '瑞思迈（RMD）', 'us:GM': '通用汽车（GM）', 'us:NVDA': '英伟达（NVDA）', 'us:ADBE': 'Adobe（ADBE）', 'us:HBAN': '亨廷顿银行（HBAN）', 'us:MTB': '美国制商银行（MTB）',
  'hk:00762': '中国联通（00762）', 'hk:02688': '新奥能源（02688）', 'hk:01044': '恒安国际（01044）', 'hk:00868': '信义玻璃（00868）', 'hk:09988': '阿里巴巴（09988）', 'hk:09999': '网易（09999）', 'hk:01109': '华润置地（01109）', 'hk:00688': '中国海外发展（00688）', 'hk:01928': '金沙中国（01928）', 'hk:02196': '复星医药（02196）', 'hk:01385': '上海复旦（01385）', 'adr:BABA': '阿里巴巴美股（BABA）', 'adr:NTES': '网易美股（NTES）',
  'cn:002415': '海康威视（002415）', 'cn:002130': '沃尔核材（002130）', 'cn:002602': '世纪华通（002602）', 'cn:603444': '吉比特（603444）', 'cn:600132': '重庆啤酒（600132）', 'cn:603605': '珀莱雅（603605）', 'cn:688278': '特宝生物（688278）', 'cn:688578': '艾力斯（688578）', 'cn:600299': '安迪苏（600299）', 'adr:GSK': '葛兰素史克（GSK）', 'adr:INFY': '印孚瑟斯（INFY）', 'adr:TAL': '好未来（TAL）', 'adr:GRAB': 'Grab（GRAB）',
  'cn:300750': '宁德时代（300750）', 'cn:601899': '紫金矿业（601899）', 'cn:300308': '中际旭创（300308）', 'cn:603993': '洛阳钼业（603993）', 'cn:300502': '新易盛（300502）', 'cn:601600': '中国铝业（601600）', 'cn:600362': '江西铜业（600362）', 'cn:600489': '中金黄金（600489）', 'cn:002648': '卫星化学（002648）', 'cn:002001': '新和成（002001）', 'cn:600522': '中天科技（600522）', 'cn:000807': '云铝股份（000807）', 'cn:600741': '华域汽车（600741）',
  'hk:00700': '腾讯控股（00700）', 'adr:PDD': '拼多多（PDD）', 'us:UBER': '优步（UBER）', 'hk:00883': '中国海洋石油（00883）', 'adr:PBR': '巴西石油（PBR）', 'us:NEM': '纽蒙特（NEM）', 'adr:SKHY': 'SK 海力士（SKHY）', 'us:SNDK': '闪迪（SNDK）', 'us:AMAT': '应用材料（AMAT）', 'us:LRCX': '泛林（LRCX）', 'us:BAC': '美国银行（BAC）', 'us:COF': '第一资本（COF）', 'adr:SNY': '赛诺菲（SNY）', 'hk:02899': '紫金矿业港股（02899）', 'hk:03750': '宁德时代港股（03750）', 'hk:03993': '洛阳钼业港股（03993）', 'hk:02600': '中国铝业港股（02600）' }
// 报告里的报价定格在写报告那天，重新生成时不跟着每天的行情变（正文写的「现在 X 元」也是那天的价）；
// 新一批公司先把当天收盘价加进 prices.json。传奇生物、奥来德不在公司库，报价来自 Yahoo、腾讯日线。
const snapshot = JSON.parse(readFileSync(new URL('prices.json', import.meta.url), 'utf8'))
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const id = key => key.replace(':', '-')
const link = s => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>`
const list = items => `<ul>${items.map(i => `<li>${i}</li>`).join('')}</ul>`
const unit = s => (s.key.startsWith('hk:') ? '港元' : s.key.startsWith('cn:') ? '元' : '美元')
const row = s => {
  const price = snapshot[s.key].price, [a, b, c] = priceStudy(s).values
  const room = price > a && price < b ? `往上 ${((b / price - 1) * 100).toFixed(1)}%，往下 ${((1 - a / price) * 100).toFixed(1)}%，${((b - price) / (price - a)).toFixed(2)}:1` : '现价已经高于基准价'
  return `<tr><td><a href="#${id(s.key)}">${nameOf[s.key]}</a></td><td>${price}${s.key.startsWith('adr:') || [BIG_REPORT, EVENT_REPORT, HK2_REPORT, POOL_REPORT, FIN_REPORT, COND_REPORT, LEAD_REPORT, PLAIN_REPORT, RADAR_REPORT].includes(s.report) ? ` ${unit(s)}` : ''}</td><td>${a}</td><td>${b}</td><td>${c}</td><td>${room}</td><td>${((b + 2 * a) / 3).toFixed(2)}</td></tr>`
}
const article = s => {
  const v = priceStudy(s).values
  return `<article id="${id(s.key)}"><h2>${nameOf[s.key]}</h2><p class="lead">${esc(s.headline)}</p><p class="muted">${esc(s.period)}</p>
<h3>关键数字</h3>${list(s.metrics.map(([k, t]) => `<strong>${esc(k)}</strong>　${esc(t)}`))}
<h3>好的地方</h3>${list(s.pros.map(esc))}
<h3>不好的地方</h3>${list(s.cons.map(esc))}
<h3>和原来的判断差在哪</h3><p>${esc(s.change)}</p>
<h3>三种情景（2027 年底，未折现）</h3><p>${esc(s.model.unit)}。${esc(s.model.bridge)}</p><p>${esc(s.model.rationale)}</p>
${list(s.model.cases.map((c, i) => `<strong>${['悲观', '基准', '乐观'][i]} ${v[i]} ${unit(s)}</strong>　${c.driver} × ${c.multiple} 倍。${esc(c.assumption)}看点：${esc(c.trigger)}。`))}
<h3>什么会推翻判断</h3>${list([esc(s.discipline.invalid), ...s.risk.map(esc)])}
<h3>容易看错的地方</h3>${list(s.pitfalls.map(esc))}
<h3>来源</h3>${list(s.sources.map(x => `${link(x)}<br><span class="muted">${x.asOf}，${esc(x.locator)}</span>`))}<p><a href="#top">回到顶部</a></p></article>`
}
// ponytail: 阿里、网易的美股和港股同一份结论，正文只写一次；美股只留锚点和一句话
const twin = s => `<article id="${id(s.key)}"><h2>${nameOf[s.key]}</h2><p class="lead">${esc(s.headline)}</p><p>${esc(s.metrics[0][1])}。正文见 <a href="#${id(TWIN[s.key])}">${nameOf[TWIN[s.key]]}</a>。</p><p>${esc(s.change)}</p>
${list(s.model.cases.map((c, i) => `<strong>${['悲观', '基准', '乐观'][i]} ${priceStudy(s).values[i]} ${unit(s)}</strong>　${s.key.startsWith('hk:') ? '每股港股' : '每份 ADS'} ${c.driver} 美元 × ${c.multiple} 倍。`))}<p><a href="#top">回到顶部</a></p></article>`
const TWIN = { 'adr:BABA': 'hk:09988', 'adr:NTES': 'hk:09999', 'adr:JD': 'hk:09618', 'adr:TCOM': 'hk:09961', 'adr:ZTO': 'hk:02057', 'adr:BILI': 'hk:09626', 'hk:09901': 'adr:EDU' }

function write({ out, rows, title, h1, lead, basis, unitName, day = '2026 年 12 月 24 日' }) {
  const dates = [...new Set(rows.map(s => snapshot[s.key].date))]
  if (dates.length !== 1) throw new Error(`行情快照日期不一致：${dates.join('、')}`)
  mkdirSync(dirname(`public/${out}`), { recursive: true })
  writeFileSync(`public/${out}`, `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}｜${day}</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:992px;color:#152e38;background:#f5f7f6;font:16px/1.75 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;padding:28px 20px 64px;overflow-wrap:anywhere}a{color:#006c60;text-underline-offset:4px}h1,h2,h3{line-height:1.35}h1{font-size:clamp(28px,5vw,40px)}h2{font-size:25px;margin:0 0 8px}h3{font-size:18px;margin:20px 0 6px}.lead{font-size:18px}.muted{color:#536971;font-size:14px}ul{padding-left:1.3em;margin:6px 0}li{margin:6px 0}.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;min-width:640px;font-size:14px;overflow-wrap:normal}th,td{border-bottom:1px solid #ccd8d6;padding:9px 8px;text-align:left;vertical-align:top}article{margin-top:32px;background:#fff;padding:20px;border-radius:10px}
</style>
<header id="top"><h1>${h1}</h1>
<p class="lead">${lead}</p>
<p>材料截至 ${day}，报价取 ${dates[0]} 供应商最后报价。${basis}标明“媒体转述”“推算”的内容，证据强度较低。</p>
<p class="muted">情景价是研究假设，对应 2027 年底，没有折现，也没有分配概率。悲观价仍可能跌破。</p></header>
<h2>价格放在一起看（${unitName}）</h2><div class="scroll"><table><thead><tr><th>公司</th><th>${dates[0]} 报价</th><th>悲观</th><th>基准</th><th>乐观</th><th>往上和往下的空间</th><th>到这个价，往上是往下的两倍</th></tr></thead><tbody>
${rows.map(row).join('\n')}
</tbody></table></div>
${rows.map(s => (TWIN[s.key] ? twin(s) : article(s))).join('\n')}
<p class="muted">本报告仅供研究参考，不构成个人投资建议。</p></html>
`)
}

write({
  out: PRIORITY_REPORT, rows: priorityRows, title: '九家美国公司最新财报复核', h1: '九家美国公司最新财报复核', unitName: '美元',
  lead: '九家里没有一家便宜到值得现在买。前五家原来是「优先关注」，生意大多更好了，但价格不够便宜。后四家（英伟达、Adobe、亨廷顿银行、美国制商银行）股价跌了不少，按旧估价算便宜；用最新财报重算以后，往上和往下的空间差不多，或者往下更大，离「往上至少是往下的两倍」还远。',
  basis: '财务数字来自公司公告和监管文件，关键数字用美国证监会的结构化数据核对过。',
})
write({
  out: HK_REPORT, rows: hkRows, title: '十一家港股最新财报复核', h1: '十一家港股最新财报复核', unitName: '港元，美股两行为美元',
  lead: '按 10 月的旧估价，这十一家都显得便宜。用最新财报重算以后，没有一家往上的空间大过往下的空间，所以都先不买。十家降为「观察」，网易仍是「条件关注」。旧估价偏高有三种原因：用了过时的盈利，用了含一次性收益的账面利润，或者套了比历史还高的倍数。',
  basis: '财务数字来自港交所和美国证监会的公告原件，股价倍数用年底收盘价除以当年每股盈利推算。人民币按 1 元 = 1.17 港元、美元按 1 美元 = 7.84 港元换算。',
})
write({
  out: CN_ADR_REPORT, rows: cnAdrRows, title: '十三家 A 股和美股公司最新财报复核', h1: '九家 A 股、四家美股外国公司最新财报复核', unitName: '人民币元，最后四行为美元',
  lead: '按 10 月的旧估价，这十三家都显得便宜。用最新财报重算以后，没有一家够便宜，都先不买。最接近的是两家：艾力斯要跌到 70 元左右，印孚瑟斯要跌到 11.2 美元左右，往上的空间才是往下的两倍。九家降为「观察」，海康威视、吉比特、艾力斯、印孚瑟斯仍是「条件关注」。旧估价偏高的原因：把涨得最快那几年的倍数套到了变慢的公司上，或者把一次性收益算进了利润。',
  basis: '财务数字来自巨潮资讯和美国证监会的公告原件，股价倍数用年底收盘价除以当年每股盈利推算。A 股三季报都没有审计。',
})
write({
  out: CN_BIG_REPORT, rows: cnBigRows, title: '十三家 A 股龙头最新财报复核', h1: '十三家 A 股龙头最新财报复核', unitName: '人民币元',
  lead: '市值 500 亿元以上、按 10 月旧估价显得便宜的 A 股公司，一共就这十三家。用最新财报重算以后，没有一家够便宜，但有两家已经不远：中际旭创要跌到约 354 元（现在 375.83 元），宁德时代约 193 元（现在 209.72 元）。紫金矿业同一天重算过一次，要跌到约 20.1 元（现在 24.86 元）。到了这个价，往上的空间才是往下的两倍。其余十家先不看：市盈率低，多半是因为铜、铝、金、光纤、油价这一年涨得太高，价格一回落，利润就会变少。',
  basis: '财务数字来自巨潮资讯的公告原件，收入和利润逐家用原件核对过；股价倍数用年底收盘价除以当年每股盈利推算。A 股三季报都没有审计。',
})
write({
  out: BIG_REPORT, rows: bigRows, title: '十三家大公司与四家港股最新财报复核', h1: '十三家大公司、四家 A 股龙头的港股，最新财报复核', unitName: '港股为港元，其余为美元',
  lead: '市值 800 亿美元以上、按旧估价显得便宜的大公司，一共十三家。用最新财报重算以后，没有一家够便宜。离得最近的是四家：腾讯要跌到约 327 港元（现在 360.6），美国银行约 42 美元（现在 46.89），优步约 54 美元（现在 61.22），拼多多约 79 美元（现在 89.88）。到了这个价，往上的空间才是往下的两倍。存储芯片、造芯片机器、石油和黄金那几家，市盈率低是因为正赶上价格最高的时候。另外四家是 A 股龙头的港股：紫金矿业港股比 A 股便宜，宁德时代港股比 A 股贵约 24%。',
  basis: '财务数字来自公司公告和监管文件，关键数字回原件抽查过。腾讯和紫金矿业离门槛近，另请人反着查过一遍，两家都因此调低了估价。',
})
write({
  out: EVENT_REPORT, rows: [...eventRows, ...outsideRows], title: '药明康德、传奇生物最新复核', h1: '事情变了，单独重算：药明康德、传奇生物', unitName: 'A 股为元，港股为港元，美股为美元', day: '2026 年 12 月 25 日',
  lead: '两家都不便宜，先不买。药明康德的订单一年多了三成六，生意很好，但 A 股要跌到约 110 元（现在 155.5）才够便宜；美国的限制名单本该 12 月 18 日前公布，到 12 月 24 日没有查到；港股比 A 股还贵约 9%。传奇生物的股价从高点跌了一半多，但对手的同类药 12 月 22 日刚获批，旧算法的 17 美元不能再用，跌到约 13.5 美元（现在 16.9）才够便宜。',
  basis: '收入、利润、一次性收益、订单和药品销售回公告原件核对过。名单有没有公布，查了联邦公报、白宫预算办公室网站和公司公告。',
})
write({
  out: HK2_REPORT, rows: hk2Rows, title: '港股第二批十六家最新财报复核', h1: '港股第二批十六家，连同六家的 A 股和京东美股，最新财报复核', unitName: 'A 股为元，港股为港元，美股为美元', day: '2026 年 12 月 25 日',
  lead: '按 10 月的旧估价，这十六家港股现价比最差的情景还低，显得非常便宜。用最新财报重算以后，没有一家够便宜，都先不买。离得最近的是四家，都还差约一成：京东物流要跌到约 8.6 港元（现在 9.49），长城汽车港股约 5.3 港元（现在 5.93），吉利约 12.8 港元（现在 14.47），京东约 93 港元（现在 107）。同程旅行正被立案调查，等有结果再看。旧估价偏高，是因为拿市场预测的利润乘了行业通用的倍数，没有查过每家公司自己的历史。六家同时有 A 股的，港股都比 A 股便宜，想买也该买港股那边。',
  basis: '财务数字来自港交所的公告原件，股价倍数用年底收盘价除以当年每股盈利推算。人民币按 1 元 = 1.17 港元、美元按 1 美元 = 7.84 港元、1 美元 = 6.70 元换算。A 股和港股的三季报都没有审计。',
})
write({
  out: POOL_REPORT, rows: [...poolRows, ...poolOutsideRows], title: '主题研究筛出的十二家最新财报复核', h1: '主题研究筛出的十二家，最新财报复核', unitName: 'A 股为元，舜宇为港元，康宁、美敦力为美元', day: '2026 年 12 月 25 日',
  lead: '这十二家是「研究筛出」里按旧估价还算便宜、又没按最新财报重看过的，全部重看了一遍。没有一家够便宜，都先不买。离得最近的是四家，都还差一成多：锡业要跌到约 18 元（现在 20.37），华阳约 20 元（现在 22.96），舜宇约 57 港元（现在 65.2），美敦力约 81 美元（现在 93.34）。德业 12 月 10 日主要工厂着火，损失多少还没说，等有结果再看。多氟多、康宁、奥来德的股价跌了很多，但比算出来的基准价还高。',
  basis: '财务数字来自巨潮资讯、港交所和美国证监会的公告原件，股价倍数用年底收盘价除以当年每股盈利推算。人民币按 1 元 = 1.17 港元换算。A 股三季报都没有审计。',
})
write({
  out: SOFTWARE_REPORT, rows: softwareRows, title: '美国软件和支付公司九家最新财报复核', h1: '美国软件和支付公司九家，最新财报复核', unitName: '美元', day: '2026 年 12 月 25 日',
  lead: '这九家今年跌了很多，市盈率到了自己多年来最低的一段，看着很便宜。大家怕的是 AI 抢走它们的生意。用最新财报重看以后，没有一家够便宜，都先不买。离得最近的是财捷，要跌到约 241 美元（现在 279），还差一成多：它的盈利最实在，但报税的客户在变少，2 月底和 5 月的财报最要紧。其他几家还差两成左右。便宜的原因各不一样：有的员工股票发得太多，有的借了很多钱，有的主业已经不长了。',
  basis: '财务数字来自美国证监会网站上的公告原件，少数标明是媒体转述。股价倍数用年底收盘价除以当年每股盈利推算。多数公司自己算的每股盈利没有扣发给员工的股票，各家都写明了口径。',
})
write({
  out: FIN_REPORT, rows: finRows, title: '大银行、保险、券商十四家最新财报复核', h1: '大银行、保险、券商十四家，港股和 A 股两边，最新财报复核', unitName: 'A 股为元，港股为港元', day: '2026 年 12 月 25 日',
  lead: '这十四家市盈率只有四到八倍（港股），看着都很便宜。用最新财报重看以后，没有一家够便宜，都先不买。大银行今年涨多了，利润却几乎不长，要跌三到四成才够便宜。保险公司的利润靠股市，去年和今年上半年赚得多是股市送的，要看主业利润。券商更明显：成交额比 6 月少了一半，利润还没跌完。离得最近的是中国银河 A 股，要跌到约 10.3 元（现在 11.06），可同一家公司的港股只要一半价钱。十四家里只有招商银行的港股比 A 股贵，其余十三家都是港股便宜。',
  basis: '财务数字来自港交所的公告原件，股价倍数用年底收盘价除以当年每股盈利推算。人民币按 1 元 = 1.17 港元换算。三季报都没有审计。银行、保险、券商一起涨跌，几家加起来只能算一个仓位。',
})
write({
  out: FALLEN_REPORT, rows: fallenRows, title: '跌了很多的美国大公司九家最新财报复核', h1: '跌了很多的美国大公司九家，最新财报复核', unitName: '美元', day: '2026 年 12 月 25 日',
  lead: '这九家都比一年内最高价低了四分之一以上，市盈率也不高。用最新财报重看以后，没有一家够便宜，都先不买。离得最近的是订酒店的缤客，要跌到约 143 美元（现在 151），只差约 5%，要等 2 月的新目标。其他几家跌都有道理：硕腾、波士顿科学、诺和诺德的主要产品被对手抢走一块；摩根士丹利和高盛市盈率低，是因为今年赚得特别多，好年份不会一直有；CVS、Nubank、KKR 各有一块说变就变的利润。',
  basis: '财务数字来自美国证监会网站上的公告原件，少数标明是媒体转述。三档由两边独立各算一遍后取中间。股价倍数用年底收盘价除以当年每股盈利推算；公司自己算的每股盈利和账面不一样的，各家都写明了口径。',
})
write({
  out: COND_REPORT, rows: condRows, title: '评级还写着「条件关注」的十一家最新财报复核', h1: '公司库里还写着「条件关注」的港股和外国公司十一家，最新财报复核', unitName: 'A 股为元，港股为港元，美股为美元', day: '2026 年 12 月 25 日',
  lead: '公司库里有六十二家还写着「条件关注」，但结论早于最新财报。这一批先看港股和外国公司十一家。用最新财报重看以后，没有一家够便宜，都先不买。离得最近的是中通快递，美股要跌到约 19.9 美元（现在 21.03），港股约 156 港元（现在 166.3），差约 6%，要等 3 月的件量目标。京东健康差一成半，它手里的现金占股价七成，但不分给股东。快手看着像白送，其实利润快没了，把握也最小。其余几家差两成上下；海螺水泥和华润电力现价比算出来的合理价还高。这十一家原来都写「条件关注」，现在只剩中通还是，其余十家改成「观察」。',
  basis: '财务数字来自港交所和美国证监会的公告原件，少数标明是媒体转述。三档由两边独立各算一遍。股价倍数用年底收盘价除以当年每股盈利推算。人民币按 1 元 = 1.17 港元、美元按 1 美元 = 7.84 港元、1 美元 = 6.70 元、欧元按 1 欧元 = 1.0678 美元换算。',
})
write({
  out: LEAD_REPORT, rows: leadRows, title: '旧估价说「可以留意」的美股和外国公司十八家最新财报复核', h1: '旧估价说「可以留意」或「先查清楚」的美股和外国公司十八家，最新财报复核', unitName: '港股为港元，其余为美元', day: '2026 年 12 月 25 日',
  lead: '这十八家在公司库里看着便宜，是因为用的还是 10 月的旧估价。用最新财报重看以后，没有一家够便宜，都先不买。离得最近的是新东方，美股要跌到约 43.4 美元（现在 45.40），港股约 34 港元（现在 35.74），只差约 5%，要等 1 月的财报。FIS 差约 7%，安波福差约一成，都要先看欠的钱能不能还下来。四家银行和一家保险公司今年都涨多了，要跌两到三成；盖房子的两家还在往下走；超微电脑跌得多，但钱收不回来、案子没结。两家巴西公司市盈率只有四到六倍，低得有原因：放出去的贷款越来越多还不上。',
  basis: '财务数字来自美国证监会和港交所的公告原件，少数标明是媒体转述。三档由两边独立各算一遍。股价倍数用年底收盘价除以当年每股盈利推算。换算按 1 美元 = 6.70 元 = 7.84 港元 = 5.652 雷亚尔。',
})
write({
  out: TOP_REPORT, rows: topRows, title: '市值最大的美国公司十八家最新财报复核', h1: '市值最大的美国公司十八家，最新财报复核', unitName: '美元', day: '2026 年 12 月 25 日',
  lead: '大家最常看的十八家美国大公司，用最新财报重看以后，没有一家够便宜，都先不买。十八家里有十三家，现在的价钱比「一切正常」时算出来的还高。离得最近的是奈飞，要跌到约 60 美元（现在 64.75），只差约 7%，要等 1 月说 2027 年的目标。万事达差约一成半，礼来差约一成七。苹果、沃尔玛、开市客都是好公司，但一年只多赚几个点到一成，市盈率却有 38 到 48 倍。亚马逊看着 22 倍，是假便宜，四成利润来自手里股票涨价。美光 7 倍市盈率也不是便宜，是大家怕涨价的好日子到头。特斯拉的价钱九成押在还没有收入的无人车和机器人上。',
  basis: '财务数字来自美国证监会网站上的公告原件，少数标明是媒体转述。三档由两边独立各算一遍。股价倍数用年底收盘价除以当年每股盈利推算；公司自己算的每股盈利和账面不一样的，各家都写明了口径。这些公司大多一起涨跌，买几家不等于分散。',
})
write({
  out: PLAIN_REPORT, rows: plainRows, title: '旧估价说「可以留意」的 A 股和港股二十六家最新财报复核', h1: '旧估价说「可以留意」或「先查清楚」的 A 股和港股二十六家，最新财报复核', unitName: 'A 股为元，港股为港元', day: '2026 年 12 月 25 日',
  lead: '这二十六家在公司库里看着便宜，市盈率大多只有 5 到 20 倍。用最新财报重看以后，没有一家够便宜，都先不买。低市盈率有三种假象：七家挖矿炼铝的，用的是金属价最高时的利润，现在银价、铝价、锑价都跌了一大截；荣昌、三生国健、九安、敖东、视源，利润里有一次性的首付款或手里股票涨价；裕能、三美、巨人，正赶上自己最好的一年。离得最近的是燕京啤酒，要跌到约 10.7 元（现在 12.44）；常熟银行约 5.3 元（现在 6.26）；扬杰科技约 48.5 元（现在 59.99）。ST联光不要碰：大股东拿走近 17 亿元没还，证监会已经立案。',
  basis: '财务数字来自巨潮资讯和港交所的公告原件，少数标明是媒体转述或推算。三档由两边独立各算一遍。股价倍数用年底收盘价除以当年每股盈利推算；有一次性收益的，多数用去掉以后的盈利。人民币按 1 元 = 1.17 港元换算。A 股三季报都没有审计。',
})
write({
  out: UCOND_REPORT, rows: ucondRows, title: '还写着「条件关注」的美国公司十九家最新财报复核', h1: '公司库里还写着「条件关注」的美国公司十九家，最新财报复核', unitName: '美元', day: '2026 年 12 月 25 日',
  lead: '这十九家的旧结论还停在「条件关注」，多数是 9 月底程序自动算的，没算进第三季度财报。重看以后没有一家够便宜，都先不买。看着便宜，多半有原因：信用卡、化肥、石油三家正赚着好年景的钱；加特纳、高知特、GoDaddy 怕被 AI 抢生意；两家加州电力公司怕山火赔偿；两家航空公司要等油价回落；Caris 去掉补记的旧收入就不赚钱。离得最近的是高知特（约 48 美元，现在 60.64）、GoDaddy（约 83 美元，现在 105.16）和库博医疗（约 46 美元，现在 59.07），都还要再跌两成多。',
  basis: '财务数字来自各公司交给美国证监会的公告原件，少数标明是媒体转述或推算。三档由两边独立各算一遍。股价倍数用年底收盘价除以当年主业每股盈利推算；GoDaddy 没有公布主业每股，用账面数去掉一次性的税。季报都没有审计。',
})
write({
  out: RADAR_REPORT, rows: radarRows, title: '机会雷达里的三十三家最新财报复核', h1: '机会雷达里还没重看过的三十三家，最新财报复核', unitName: 'A 股为元，港股为港元，美股为美元', day: '2026 年 12 月 25 日',
  lead: '机会雷达里还有三十三家没用最新财报看过，这次全部看完，没有一家够便宜，都先不买。离得最近的是 T-Mobile，要跌到约 143.5 美元（现在 172.89）；腾讯音乐约 34.5 港元（现在 41.90）；杰克亨利约 129 美元（现在 158.80），都还要再跌一成七到一成九。七家做电路板和服务器的，今年靠 AI 的单子利润猛涨，价钱也涨到了头，要跌三成到六成才够便宜。泡泡玛特、老铺黄金跌得多，市盈率只有 12 倍和 5 倍多，是假便宜：用的是最红时候的利润。两家不要碰：协创数据借了近 285 亿元买服务器出租，客户一停付钱就危险；费埃哲的信用分，被便宜九成的对手抢房贷生意。',
  basis: '财务数字来自巨潮资讯、港交所和美国证监会的公告原件，少数标明是媒体转述或推算。三档由两边独立各算一遍。股价倍数用年底收盘价除以当年每股盈利推算；A 股多数去掉一次性的收益，美股多数用公司自己算的主业每股。换算按 1 美元 = 7.84 港元，1 元 = 1.17 港元。季报都没有审计。',
})
console.log('ok')
