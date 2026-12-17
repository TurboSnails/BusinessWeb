import json, sys
import os
SP = os.getcwd()  # 工作目录：run.sh 指定的缓存目录
G = json.load(open(f'{SP}/gen.json'))
OUT = sys.argv[1]

# 各赛道汇总与风险规则（研究判断）。数字按 2026-12-04 收盘与 2026 前三季度财报写成；重跑后须对照 gen.txt 复核，数字或名单变了就改写。
S = {
 'robot': dict(
  summary=[
   ('适合买', '32 家里只有石头科技（PE 21.6×、PEG 0.52、盈亏比 2.04，2:1 价约 149 元）现价在程序化 2:1 门槛附近；科沃斯（PE 17.1×、盈亏比 1.97，但前三季度归母 −3%）和海康威视（PE 17.5×、盈亏比 1.80，2:1 价约 33.4 元）接近。它们买的是已经赚钱的现金流，不是人形机器人概念。2026-12-06 智能机器人研究笔记复核人形链：按 12-04 价格没有标的达到 2:1，离门槛最近的是极智嘉（HK$5.865，门槛 HK$5.1）和三花 H 股（HK$19.81，门槛 HK$18.0）；扫地机器人笔记没有复核。'),
   ('有壁垒', '汇川技术（伺服份额第一）、三花智控与恒立液压（全球客户认证）、海康威视、宇树科技（整机与运控）、绿的谐波（谐波减速器）。但宇树 PE(TTM) 512×、绿的谐波 334×，价格远远超过利润能支撑的水平。'),
   ('增长空间', '优必选（H1 营收 +104%）、越疆（H1 +107%）、宇树（前三季度 +56%）、步科（+47%）、雷赛智能（营收 +47%、归母 +87%）。人形机器人还在订单和样机阶段，营收高增长的公司多数仍然亏损或估值过高。'),
   ('回避', '15 家回避：宇树科技、绿的谐波按笔记列为回避（现价远高于笔记基准价）；鸣志电器、兆威机电、北特科技、五洲新春、贝斯特、埃斯顿、上纬新材、中大力德是笔记点名的人形机器人概念股，统一评为回避、不逐个估值——公司公告已说明人形收入可以忽略（贝斯特丝杠样品收入只占营收 0.03%，鸣志机器人业务约 9%），股价却按人形期权定价，其中五家 PE 在 122–192 倍。另 5 家回避追高，是 PE 过高或亏损：安培龙、奥比中光、秦川机床、步科股份、埃夫特。'),
  ],
  rules=[
   '同一风险合并计：绿的谐波、双环传动、中大力德属于减速器；五洲新春、贝斯特、北特科技、秦川机床属于丝杠；兆威机电、鸣志电器属于灵巧手电机；石头科技、科沃斯属于扫地机。同一条链只算一份仓位。',
   '人形机器人主题只放主动额度。估值来自远期量产预期，任何量产推迟、订单取消或降价都可能让股价腰斩。PE 超过 100 的公司不设程序化买入价；笔记给了门槛的，按笔记门槛与单只上限（卫星仓单只 ≤1.5%）。',
   '与 AI、智能驾驶主题不叠加：速腾聚创、拓普集团、三花智控、汇川技术同时属于汽车链，按发行人去重。',
   '纪律先于价格：买入区是门槛研究价，不是底部。认错线触发或失效条件出现时先减仓再复核，不摊低成本。',
  ],
  footer='鼎智科技（北交所）未取到财报；越疆、速腾聚创、埃夫特亏损，宇树科技等 PE 超过 150，程序化模型都不建模。优必选、越疆、宇树、绿的谐波、三花、拓普、恒立、汇川、双环与新增的极智嘉按 2026-12-06 智能机器人研究笔记的三情景与评级（价格 12-04），赔率按名单整理时的价格计算；笔记点名的 8 家概念股评级回避、不给情景与买入价，其中北特科技、上纬新材 catalog 里没有，按笔记补入（只有行情，没取财报）。凌云光利润含一次性项。其余价位来自本站程序化倍数模型，没有经过公司级三情景认证。本报告仅供研究参考，不构成个人投资建议。'),
 'biotech': dict(
  summary=[
   ('适合买', '24 家里只有药明康德（PE 17.5×、PEG 0.29、盈亏比 2.50，现价 152.35 元低于 2:1 价约 157 元）达到程序化门槛。它是 CXO 外包龙头，不是新药公司；BIOSECURE 的 OMB 首批名单须在 2026-12-18 前公布，创新药研究笔记建议名单公布前不动 CXO（本轮没有按笔记重估药明康德）。笔记复核的 11 家里没有一家现价在 2:1 门槛以下，最接近的是传奇生物（US$19.28，门槛 US$17.2，赔率约 1.0:1，还要等 Q4 美国销售环比回升）、恒瑞 H 股（HK$45.04，门槛 HK$39.6）和石药（HK$8.485，门槛 HK$6.9）。'),
   ('有壁垒', '百济神州（泽布替尼美国单季约 10 亿美元，GAAP 已盈利）、恒瑞医药（BMS 首付 6 亿美元的授权）、翰森、信达、康方（双抗）、科伦博泰（ADC，默沙东合作）、传奇（CAR-T）、荣昌、药明康德、药明生物、凯莱英。'),
   ('增长空间', '产品与出海驱动的增长：百济（全年营收指引 69–70 亿美元，约 +30%）、信达（H1 营收 +45%）、传奇（Carvykti Q3 美国销售同比 +19%）、康方（H1 +28%）。石药、荣昌的利润跳升来自授权首付款（荣昌前三季度归母 +1058%），不能外推。'),
   ('低 PE 陷阱', '三生制药 PE 4.0×、和黄医药 5.7×、荣昌生物 8.4× 都来自授权首付或资产处置的一次性利润，主业 PE 要高得多。和黄按笔记改用 EV/S 加现金估值，现金约 13.7 亿美元（转引）托底，评级观察。'),
   ('回避', '亏损的 biotech 应该按管线 rNPV 估值，本页不给 PE 价位。泰格医药（前三季度转亏）、智飞生物（营收 −14%、亏损）、药明巨诺、和元生物、华大智造回避追高。百利天恒（单资产，美国 BLA 未提交）、康方（FDA 拒信后等 HARMONi-3 非鳞队列）、药明生物（12-18 名单前不动）列事件观察；科伦博泰、百济现价高于笔记基准，不追价。'),
  ],
  rules=[
   '同一风险合并计：药明康德、药明生物、凯莱英、康龙化成、泰格医药同属 CXO/CDMO，共同面临 BIOSECURE 风险（2025-12-18 成为法律，OMB 名单 2026-12-18 前公布），只算一份仓位。康方、三生的 PD-1/VEGF 双抗属于同一靶点竞争。',
   '亏损 biotech 的价值取决于临床数据和授权里程碑，单次读出就可能让股价涨跌 30–50%。只有中国数据的申请会被 FDA 打折（依沃西单抗拒信），含非中国患者的全球 III 期才算硬通货。',
   '授权首付款是一次性收入：利润表上的大额 BD 收入不计入正常化 EPS，PEG 和 PE 要按剔除后的口径复核。',
   '仓位：创新药研究笔记建议主题合计不超过 3% 总资产、单只不超过 1.5%；共同外部风险是医保谈判降价、集采、FDA 审评、中美监管与港股流动性。',
  ],
  footer='百济、恒瑞、信达、翰森、康方、科伦博泰、传奇、和黄、药明生物、石药、百利天恒的评级、情景与门槛按 2026-12-06 创新药研究笔记（价格 12-04），赔率按名单整理时的价格计算；笔记里的 2026E、2027E 是作者按已披露数和指引推算，标「未核实」「转引」的数字没有读原件。其余亏损（药明巨诺、和元、智飞、华大智造、金斯瑞）或利润含一次性项（荣昌、三生）的公司不建模。多地上市的公司以笔记所用的上市地为主价格，其后列其他上市地价格。本报告仅供研究参考，不构成个人投资建议。'),
 'aerospace': dict(
  summary=[
   ('适合买', '34 家里没有一家达到 2:1 门槛。最接近的是中国航信（港股，PE 10.2×、盈亏比 1.99）和上海机场（PE 25.2×、1.88），它们是防御性的垄断资产，不是航天成长股。白云机场模型赔率 2.18，但前三季度归母 −37%，降为观察。'),
   ('有壁垒', '航发动力（发动机唯一主机厂）、航发控制、中航沈飞、中航西飞、中航机载、中国卫星、中国卫通（轨位牌照）、西部超导、铂力特、光威复材。壁垒来自型号定点和资质，竞争者几乎无法进入。'),
   ('增长空间', '中国卫星（前三季度营收 +28%，星座批量研制）、航发动力（营收 +28%、归母 +42%）、斯瑞新材（营收 +47%）、航宇科技（+21%）。卫星互联网星座和航空发动机换代是两条主线；中航沈飞、中航西飞前三季度营收下滑三成以上，军品交付节奏影响大。'),
   ('回避', '卫星应用和军工信息化大面积亏损（航天宏图、中科星图、上海瀚讯、海格通信、振芯科技）。卫星概念股的 PE 达到几百倍：航天电子 713×、中国卫星 566×、中国卫通 257×。'),
  ],
  rules=[
   '同一风险合并计：航发动力、航发控制、钢研高纳、航宇科技、西部超导同属航空发动机链；中航西飞、中航沈飞、中航机载、中航高科、光威复材同属军机链；三大航与春秋同属航空运输。同一条链只算一份仓位。',
   '军品收入按交付确认，季度和累计同比经常失真，结论以全年数据为准。军品定价机制调整会直接压低供应商毛利率。',
   '商业航天、低空经济主题估值来自远期，发射失败、适航延迟或政策节奏变化都可能让股价大幅回撤。',
   '航空公司受油价、汇率和票价影响，盈利波动大，悲观情景按 30% 折扣。',
  ],
  footer='蓝箭航天、小鹏汇天未独立上市，不参与。亏损或 PE 超过 100 的公司不建模，价位来自本站程序化倍数模型，没有经过公司级三情景认证。本报告仅供研究参考，不构成个人投资建议。'),
 'newenergy': dict(
  summary=[
   ('适合买', '46 家里只有宁德时代（PE 10.8×、PEG 0.34、前三季度营收 +56%、盈亏比 2.00）现价在 2:1 门槛上，2:1 价约 205 元即现价。亿纬锂能（PE 13.9×、盈亏比 1.35，2:1 价约 37.9 元）接近。'),
   ('有壁垒', '宁德时代、比亚迪、恩捷股份、阳光电源、国电南瑞、思源电气、先导智能、东方电缆、东方电气、隆基绿能（BC 技术），以及中国核电、中国广核（牌照）。'),
   ('增长空间', '储能是增长主线：宁德（前三季度营收 +56%）、亿纬（+63%）、德业（+94%）、海博思创（+45%）、盛弘（+25%）。锂矿和六氟（赣锋、天齐、天赐、湖南裕能）利润暴增来自涨价周期，不能当成长。'),
   ('回避', '光伏主链（隆基、通威、晶科、福莱特）仍在亏损；赣锋、天齐处于周期高点，PE 10.5×、9.3× 是高峰利润；氢能（亿华通、美锦）亏损；明阳智能前三季度转亏，利元亨 PE 91×、天奇 PE 140×。'),
  ],
  rules=[
   '同一风险合并计：宁德、亿纬、国轩同属电池；赣锋、天齐同属锂矿；天赐、新宙邦同属电解液；隆基、通威、晶科、福斯特、福莱特同属光伏；阳光电源、德业、上能、海博思创同属储能/逆变器。同一条链只算一份仓位。',
   '周期股用中周期利润，不用高峰利润：锂、六氟、磷酸铁锂加工费、多晶硅的悲观情景按 30% 盈利折扣，低 PE 不等于便宜。',
   '与智能驾驶主题不叠加：比亚迪同时属于两个主题，按发行人去重。',
   '共同外部风险：美欧关税与贸易壁垒、碳酸锂价格、国内价格战、电网投资节奏。',
  ],
  footer='清陶能源未上市，不参与；宁德时代在电池和材料两个环节重复出现，只列一次。亏损公司不建模。价位来自本站程序化倍数模型，没有经过公司级三情景认证。本报告仅供研究参考，不构成个人投资建议。'),
 'semi': dict(
  summary=[
   ('适合买', '41 家里只有纽威数控（PE 18.8×、PEG 0.56、盈亏比 2.00）达到程序化门槛，它是数控机床，不是芯片公司。柏楚电子（盈亏比 1.95，2:1 价约 95 元）、海天精工（1.91）和通富微电（1.83）接近。2026-12-06 半导体研究笔记按 12-04 价格复核：没有一只达到 2:1，离门槛最近的是中芯 H 股（HK$50.85，门槛 HK$41.3，还要跌约 19%）、北方华创（−33%）、安集（−35%）。'),
   ('有壁垒', '北方华创、中微公司、拓荆科技、华大九天（EDA）、中芯国际、澜起科技、豪威集团、安集科技、盛美上海、华海清科、长川科技、华峰测控、圣邦股份、乐鑫科技、柏楚电子。'),
   ('增长空间', '长川科技（前三季度营收 +57%、归母 +104%）、思瑞浦（营收 +76%）、纳芯微（+79%）、华峰测控（营收 +44%、归母 +68%）、中微（营收 +28%，归母里约一半是投资收益）。国产化率提升的方向确定，但当前价格已经反映了这一点。兆易创新营收 +197% 来自存储涨价周期；长鑫前三季度归母 1,320 亿元，同样来自 DRAM 涨价。'),
   ('回避', 'PE 超过 150 或亏损的公司：芯源微（2,267×）、精测电子（552×）、甬矽电子（384×）、中控技术（304×），万业企业、卓胜微亏损。中芯 A 股 PE 约 130×、华虹 A 股约 316×，笔记只评 H 股，A 股回避。'),
  ],
  rules=[
   '同一风险合并计：北方华创、中微、拓荆、盛美、华海清科、芯源微、中科飞测同属前道设备；长川、华峰测控同属测试；长电、通富、华天、甬矽同属封测；安集、鼎龙、南大光电同属材料。同一条链只算一份仓位。',
   '设备股估值依赖晶圆厂资本开支，扩产放缓时订单和估值会一起下修。',
   '与 AI 主题不叠加：中芯国际、华工科技同时属于两个主题。中芯国际 H 股折人民币约为 A 股的三分之一（12-04 A/H 价比约 2.99），华虹约为 1/3.2；同一家公司若要买，H 股明显更便宜。',
   '共同外部风险：美国出口管制、国产替代进度、存储周期、科创板流动性。笔记建议主题合计 ≤5%、单只 ≤1.5%，现阶段约 3% 为上限。',
  ],
  footer='长鑫科技已于 2026-07-27 上市，按专题笔记列为不追价（周期顶部定价风险）。北方华创、中微、拓荆、安集、华大九天、华海清科、长电、中芯、华虹、沪硅按 2026-12-06 半导体研究笔记的三情景与评级（价格 12-04），赔率按名单整理时的价格计算。其余价位来自本站程序化倍数模型（高 PE 成长股偏严），没有经过公司级三情景认证；亏损或 PE 接近、超过 100 的公司不建模。本报告仅供研究参考，不构成个人投资建议。'),
 'material': dict(
  summary=[
   ('适合买', '121 家里程序化达到 2:1 的有三家：万华化学（PE 11.0×、PEG 0.16、盈亏比 2.00）、杉杉股份（PE 14.5×、盈亏比 2.00，但归母 +341% 低基数、PEG 失真）、三达膜（PE 11.3×、盈亏比 2.00，前三季度归母 −6%）。真正按主业质量可看的仍是万华化学，跟踪 MDI 价格。厦门钨业、洛阳钼业、中国巨石、锡业股份、永和股份盈亏比 1.6–1.7，接近但都是涨价周期。'),
   ('有壁垒', '北方稀土（配额）、万华化学（MDI 成本）、三环集团（MLCC 全产业链）、中国巨石（玻纤成本）、厦门钨业/中钨高新（钨产业链）、洛阳钼业（国际矿业资产）、巨化股份与东岳集团（氟化工）、龙佰集团（钛白全产业链）、光威复材、天岳先进（碳化硅衬底）、蓝晓科技、西部超导、宝钛股份、安集科技（抛光液）、江丰电子（高纯靶材）、鸿远电子（高可靠 MLCC）。'),
   ('增长空间', '三环集团（前三季度营收 +77%、归母 +97%）、宏和科技（电子布，营收 +132%）、中船特气（+94%）、章源钨业（+116%）、厦门钨业（+68%）、图南股份（高温合金，+80%）、奥来德（OLED 材料，+56%）。钨、稀土、玻纤、制冷剂的利润增长多来自涨价周期，不是份额扩张。'),
   ('回避', '44 家回避追高：金宏气体 310×、凯美特气 744×、吉林化纤 622×、华曙高科 287×、云南锗业 257×、中复神鹰 184×、西部材料 162×、中国稀土 114×；中简科技、三安光电、中研股份、抚顺特钢、强力新材、瑞华泰、晨光新材、黄河旋风等亏损；西部超导前三季度归母 −60%。'),
  ],
  rules=[
   '同一风险合并计：北方稀土、中国稀土、盛和资源、中稀有色、金力永磁、宁波韵升、中科三环等同属稀土永磁；光威复材、中复神鹰、中航高科、中简科技同属碳纤维/复材；西部超导、宝钛股份、西部材料同属钛材；厦门钨业、中钨高新、章源钨业同属钨；巨化、东岳、三美、永和同属氟化工/制冷剂；龙佰、钛能化学、安宁、惠云同属钛白。同一条链只算一份仓位。',
   '材料股大多是周期股，稀土、玻纤、钨钼锡、氟化工、钛白按 25–30% 盈利折扣做悲观情景，高峰利润对应的低 PE 不等于便宜。',
   '与航空航天、半导体主题不叠加：光威复材、中航高科、西部超导、钢研高纳、天岳先进、图南股份、应流股份，以及半导体材料安集科技、鼎龙股份、南大光电、江丰电子、晶瑞电材同时出现在多个主题里。',
   '共同外部风险：稀土出口管制与配额、下游军品定价、原材料与大宗商品价格、制冷剂配额。',
  ],
  footer='天科合达未上市，不参与；中简科技、三安光电、中研股份、英诺赛科、抚顺特钢等亏损或利润近零的公司不建模。安集科技按 2026-12-06 半导体研究笔记评级。其余价位来自本站程序化倍数模型，没有经过公司级三情景认证。本报告仅供研究参考，不构成个人投资建议。'),
 'frontier': dict(
  summary=[
   ('适合买', '12 家里没有适合买的。伟思医疗（PE 20.9×、PEG 0.98、盈亏比 1.24，2:1 价约 33.2 元）最接近，但它的主业是盆底与神经调控设备，脑机接口只是研发方向。'),
   ('有壁垒', '国盾量子（量子保密通信设备）、凯赛生物（生物基长链二元酸、聚酰胺）、西部超导（超导线材）。'),
   ('增长空间', '三个前沿方向都处于早期，上市公司的相关收入很小。凯赛生物（前三季度归母 +17%）、伟思医疗（+21%）的增长来自主业，不是前沿技术兑现；蔚蓝生物归母只有 +2%。'),
   ('回避', '国盾量子 TTM 转亏（前三季度归母 −78%）、三博脑科 PE 142×、翔宇医疗 74×，都是题材定价；诚益通、溢多利亏损。'),
  ],
  rules=[
   '前沿主题只放极少的主动额度：上市公司的前沿业务收入通常不到总收入的 10%，股价主要由题材驱动。',
   '同一风险合并计：三博脑科、翔宇医疗、伟思医疗、诚益通同属脑机接口概念；华恒、凯赛、川宁、溢多利、蔚蓝同属合成生物/发酵。',
   '与创新药、新材料主题不叠加：金斯瑞、西部超导分别出现在创新药和新材料主题里。',
   '先看主业利润：前沿业务尚无收入时，按主业估值，不给概念溢价。',
  ],
  footer='博睿康未上市，不参与。亏损或 PE 偏高的公司不建模。价位来自本站程序化倍数模型，没有经过公司级三情景认证。本报告仅供研究参考，不构成个人投资建议。'),
}

TITLE = {'robot': '机器人与具身智能', 'biotech': '创新药', 'aerospace': '航空航天', 'newenergy': '新能源', 'semi': '半导体与先进制造', 'material': '新材料', 'frontier': '脑机接口、量子计算与合成生物'}

import re
import notes as N
from summary_us import SU

M = json.load(open(f'{SP}/metrics.json')); QT = json.load(open(f'{SP}/quotes.json'))
GU = json.load(open(f'{SP}/gen_us.json')); U = json.load(open(f'{SP}/us.json')); GU_META = json.load(open(f'{SP}/gen_us_meta.json'))
PRICE_DATE = G['priceDate']; PERIOD = G['period']
if GU_META['priceDate'] != PRICE_DATE: print('注意：海外行情日', GU_META['priceDate'], '与 A/H 行情日', PRICE_DATE, '不同')

def obj(x):
    return re.sub(r'(^|[\s（(，"])-(\d)', r'\1−\2', json.dumps(x, ensure_ascii=False))

# ---------------- 专题笔记覆盖层（scripts/future-trends-picks/notes.py） ----------------
UNIT = {'CNY': '', 'HKD': 'HK$', 'USD': 'US$'}
def syms_of(code):
    r = []
    for part in re.split(r'\s*/\s*', code):
        part = part.strip()
        if re.fullmatch(r'\d{6}', part): r.append(('sh' if part[0] in '69' else 'sz') + part)
        elif part.endswith('.HK'): r.append('hk' + part[:-3].zfill(5))
        elif re.fullmatch(r'[A-Z]+', part): r.append('us' + part)
    return r
def qprice(sym):
    q = QT.get(sym) or {}
    return (float(q['price']), q['cur']) if q.get('price') else (None, None)
def qstr(sym):
    P, cur = qprice(sym)
    return None if P is None else (f'A {P:.2f}' if cur == 'CNY' else f'{UNIT[cur]}{P:g}')
def note_price(code, sym, alt):
    """主行情为笔记所用的那只（A 股不追价的公司仍以 A 股在前），其余上市地跟在后面。"""
    ss = syms_of(code)
    order = ([s for s in ss if s != sym] + [sym]) if alt else ([sym] + [s for s in ss if s != sym])
    parts = [qstr(s) for s in order if qstr(s)]
    if parts and parts[0].startswith('A ') and alt: parts[0] = parts[0][2:]
    return ' / '.join(parts) + f'（{PRICE_DATE[5:]}）'

applied = []; codes = set()
def overlay_cn(picks, levels, tid=None):
    lv = {l['code']: l for l in levels}
    for p in picks:
        key, ov = N.find(p['code'], tid)
        if not ov: continue
        if ov.get('sym'):
            P, cur = qprice(ov['sym'])
            p['price'] = note_price(p['code'], ov['sym'], ov.get('alt'))
        else:
            m = M[p['code']]; P, cur = m['price'], m['cur']
        N.apply(p, lv[p['code']], ov, P, cur, PRICE_DATE); applied.append(key); codes.add(p['code'])
    for n in N.NEW.get(tid, []):
        P, cur = qprice(n['sym'])
        base = dict(n['pick']); reason = base.pop('note')
        pick = dict(name=base.pop('name'), code=base.pop('code'), tier=n['tier'], price=f'{UNIT[cur]}{P:g}（{PRICE_DATE[5:]}）' if cur != 'CNY' else f'{P:.2f}',
                    upDown='—', ratio='未建模', winRate='—', expected='—', moat=base.pop('moat'), growth=base.pop('growth'), note='', risk=base.pop('risk'), **base)
        level = dict(code=pick['code'], risk='高', buy='—', gap='—', stop='—', takeProfit='—', cap='0%，等触发', trigger='—', invalid='—')
        N.apply(pick, level, dict(n, reason=reason, pick=None), P, cur, PRICE_DATE)
        picks.append(pick); levels.append(level); codes.add(pick['code'])
    N.sort_picks(picks)

def overlay_us(picks, levels, group):
    lv = {l['code']: l for l in levels}
    for p in picks:
        key, ov = N.find(p['code'], group)
        if not ov: continue
        u = U.get(p['code']) or {}
        P = u.get('currentPrice') or u.get('regularMarketPrice')
        N.apply(p, lv[p['code']], ov, P, u.get('currency') or 'USD', GU_META['priceDate']); applied.append(key); codes.add(p['code'])
    N.sort_picks(picks)

for tid, v in G['sectors'].items(): overlay_cn(v['picks'], v['levels'], tid)
overlay_cn(G['aiExtra']['picks'], G['aiExtra']['levels'], 'ai'); overlay_cn(G['adasExtra']['picks'], G['adasExtra']['levels'], 'adas')
US_TIDS = [t for t in GU if t in SU]
for tid in GU:
    if tid not in SU: print('跳过海外赛道（summary_us.py 没有汇总）：', tid, len(GU[tid]['picks']), '家')
for tid in US_TIDS: overlay_us(GU[tid]['picks'], GU[tid]['levels'], f'us:{tid}')
missing = sorted(set(N.NOTE_OVERRIDES) - set(applied))
if missing: print('注意：以下笔记覆盖在排序里没有找到对应公司：', missing)

lines = []
w = lines.append
w('/**')
w(' * 未来趋势各赛道（人工智能、智能驾驶与机器人、创新药、航空航天、新能源、半导体、新材料、前沿七个）的中国公司综合排序，')
w(' * 以及各赛道的海外公司：研究假设，不是交易指令。由 scripts/future-trends-picks/run.sh 生成，不要手改：')
w(f' * 价格为腾讯行情 {PRICE_DATE} 收盘（A 股、港股、中概同日；报价日不同的公司在价格后单独标日期）。')
w(f' * 财务为东方财富数据中心 {PERIOD} 累计口径（港股、美股取最近一期，期别写在增速后面）。PE 为腾讯行情 TTM；PEG = PE ÷ 最近一期归母同比。')
w(' * 价位来自本站程序化倍数模型（references/screening-rules.md）：基准 EPS = TTM EPS × (1 + 0.7 × 最近一期营收同比，限 −5%~20%)，')
w(' * 倍数取现 PE 与赛道中位 PE 的中点（≤1.25× 现 PE，限 7–40）；悲观 EPS × (1 − 15~30%)，倍数 min(现 PE, 0.6 × 中位)。')
w(' * 亏损、PE 过高或利润含一次性项的公司不建模。壁垒、增长、风险为研究判断。')
w(f' * 有专题研究笔记的公司（scripts/future-trends-picks/notes.py，{N.NOTE_DATE}）评级、情景与 2:1 门槛按笔记覆盖，赔率按名单整理时的价格计算。')
w(' */')
w("import type { AiLevel, AiPick } from './futureTrendsAiPicks'")
w('')
w('/** 行情日（收盘价日期）；整理日为专题笔记覆盖层日期 NOTE_OVERRIDES_ASOF。 */')
w(f"export const SECTOR_PICKS_ASOF = '{PRICE_DATE}'")
w(f"export const US_PICKS_ASOF = '{GU_META['priceDate']}'")
w(f"export const SECTOR_PICKS_PERIOD = '{PERIOD}'")
w(f"export const NOTE_OVERRIDES_ASOF = '{N.NOTE_DATE}'")
w('/** 按专题笔记覆盖评级与情景的代码（scripts/future-trends-picks/notes.py）。 */')
w(f'export const NOTE_OVERRIDE_CODES: string[] = {obj(sorted(codes))}')
w('')
w('export interface TrendMetric {')
w('  pe?: string')
w('  peg?: string')
w('  growthRate?: string')
w('  space?: string')
w('  barrier?: string')
w('}')
w('')
w('export interface SectorPicks {')
w('  title: string')
w('  median: number')
w('  picks: AiPick[]')
w('  levels: AiLevel[]')
w('  summary: { label: string; text: string }[]')
w('  rules: string[]')
w('  footer: string')
w('}')
w('')

def sector_block(name, data, summaries, titles, tids):
    w(f'export const {name}: Record<string, SectorPicks> = {{')
    for tid in tids:
        v = data[tid]; s = summaries[tid]
        w(f'  {tid}: {{')
        w(f'    title: {obj(titles[tid])},')
        w(f"    median: {v['median']},")
        w('    picks: [')
        for p in v['picks']: w(f'      {obj(p)},')
        w('    ],')
        w('    levels: [')
        for l in v['levels']: w(f'      {obj(l)},')
        w('    ],')
        w('    summary: [')
        for a, b in s['summary']: w(f'      {obj(dict(label=a, text=b))},')
        w('    ],')
        w('    rules: [')
        for r in s['rules']: w(f'      {obj(r)},')
        w('    ],')
        w(f"    footer: {obj(s['footer'])},")
        w('  },')
    w('}')
    w('')

sector_block('SECTOR_PICKS', G['sectors'], S, TITLE, list(G['sectors']))
TITLE_ALL = dict(TITLE, ai='人工智能', aiapp='AI 应用', adas='智能驾驶')
w(f"/** {len(US_TIDS)} 个赛道的海外公司（美股、ADR 及其他市场）综合排序：数据为 Yahoo Finance {GU_META['priceDate']} 收盘，增速为最近一季同比，同一程序化倍数模型。 */")
sector_block('US_PICKS', GU, SU, TITLE_ALL, US_TIDS)
w('/** 人工智能赛道中国公司排序（catalog 里取得到行情与财报的全部公司）：同一程序化倍数模型，倍数中位取整个 AI 赛道；')
w(' *  研究判断在 scripts/future-trends-picks/qual_aiadas.py，中芯、寒武纪、海光按半导体研究笔记覆盖。futureTrendsAiPicks.ts 的 AI_PICKS 再并入手工维护的联发科。 */')
w(f"export const AI_MODEL_MEDIAN = {G['aiExtra']['median']}")
w('export const AI_MODEL_PICKS: AiPick[] = [')
for p in G['aiExtra']['picks']: w(f'  {obj(p)},')
w(']')
w('')
w('export const AI_MODEL_LEVELS: AiLevel[] = [')
for l in G['aiExtra']['levels']: w(f'  {obj(l)},')
w(']')
w('')
w('/** 智能驾驶赛道中国公司排序：同一模型，倍数中位取整个智能驾驶赛道；智能驾驶研究笔记覆盖的公司（含笔记新增的 Momenta）按笔记，')
w(' *  比亚迪、中科创达、均胜电子、保隆科技、亚太股份的情景沿用公司研究库（public/data/cn.json）的 Bear / Base，程序化结果写在说明里作对照。 */')
w(f"export const ADAS_MODEL_MEDIAN = {G['adasExtra']['median']}")
w('export const ADAS_MODEL_PICKS: AiPick[] = [')
for p in G['adasExtra']['picks']: w(f'  {obj(p)},')
w(']')
w('')
w('export const ADAS_MODEL_LEVELS: AiLevel[] = [')
for l in G['adasExtra']['levels']: w(f'  {obj(l)},')
w(']')
w('')
w('/** AI、智能驾驶公司的补充字段（PE、PEG、增速来自同一快照，壁垒与增长空间为研究判断），供手工维护的行（联发科）补齐。键为排序中的代码。 */')
w('export const TREND_METRICS: Record<string, TrendMetric> = {')
for k, v in G['metrics'].items():
    if v: w(f'  {obj(k)}: {obj(v)},')
w('}')
open(OUT, 'w').write('\n'.join(lines) + '\n')
print('ok', sum(len(v['picks']) for v in G['sectors'].values()), '家中国公司；', sum(len(GU[t]['picks']) for t in US_TIDS), '家海外公司；笔记覆盖', len(codes), '家')
