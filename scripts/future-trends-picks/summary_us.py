# 海外公司各赛道汇总与风险规则（研究判断）。数字按 Yahoo Finance 2026-12-04 收盘写成；重跑后须对照 gen_us.txt 复核，数字或名单变了就改写。
SU = {
 'ai': dict(
  summary=[
   ('适合买', '37 家里没有一家干净地达到 2:1。Super Micro 模型赔率 2.08（PE 5×），但毛利率低、会计与治理风险高，降为观察；谷歌赔率 1.94、2:1 价约 284 美元即现价，但最近季盈利 −26%。估值与盈利最平衡的是英伟达（PE 15×、远期 8×、盈亏比 1.49，2:1 价约 131 美元）、Dell（PE 15×、1.72）和 Adobe（PE 12×、盈亏比 1.45，被 AI 替代担忧压低）。'),
   ('有壁垒', '英伟达（CUDA 生态）、台积电（先进制程与 CoWoS）、博通（定制 ASIC）、微软、谷歌、亚马逊、Meta、Arista、Vertiv、GE Vernova、Amphenol、Apple、Arm。'),
   ('增长空间', '英伟达（营收 +103%）、博通（+86%）、美光与 SK 海力士（存储涨价，营收 +379%/+328%）、Palantir（+96%）、Dell（+103%）、Amphenol（+65%）。英伟达 12-04 跌到 138.81 美元后 TTM PE 只有 15×，是“高增长 + 不贵”最接近的组合。'),
   ('回避', 'Palantir（PE 117×）、Arm（186×）、Datadog（259×）、Lumentum（TTM 亏损）。美光、SK 海力士、三星的低 PE 是存储周期高峰利润，不能当便宜。'),
  ],
  rules=[
   '同一风险合并计：英伟达、AMD、博通、Marvell、台积电同属 AI 芯片链；美光、SK 海力士、三星同属存储周期；Dell、HPE、Super Micro 同属服务器；微软、亚马逊、谷歌、Meta 是同一批云资本开支的买方。同一条链只算一份仓位。',
   '云厂资本开支是共同变量：一旦四大云厂下调资本开支指引，芯片、网络、电力设备会同时下修。',
   '与中国 AI 公司不叠加：中际旭创、新易盛、工业富联的需求同样来自北美云厂，合并算一份风险。',
   '共同外部风险：美国对华出口管制、台海地缘、利率、AI 应用变现慢于投入。',
  ],
  footer='Pure Storage（PSTG）本次 Yahoo 仍未取到行情（代码可能已变更），没有价格。SK 海力士、三星只有远期 PE，按高峰周期不建模。数据为 Yahoo Finance 2026-12-04 收盘，增速是最近一季同比，不是累计口径；价位来自本站程序化倍数模型，未经公司级三情景认证。本报告仅供研究参考，不构成个人投资建议。'),
 'aiapp': dict(
  summary=[
   ('适合买', '12 家里只有谷歌的模型赔率过 2:1（2.33，PE 14.9×，2:1 价约 292 美元，现价 285 美元在门槛附近），但最近季盈利 −26%，TTM 利润含投资收益，远期 PE 18.5× 高于 TTM，模型赔率偏乐观，评级等回调。Adobe（PE 12×、盈亏比 1.45，2:1 价约 209 美元）和 Salesforce（PE 16×、1.23，约 166 美元）被“AI 替代按席位收费的软件”的担忧压低，离门槛最近。'),
   ('有壁垒', '微软（Azure 与 Office 企业生态）、谷歌（搜索、YouTube、云与 TPU 全栈）、Meta（社交网络与广告算法）、Apple（iOS 生态）、Adobe（创意软件）、Salesforce（CRM）、ServiceNow（企业 IT 工作流）、Palantir（政府与企业数据平台 AIP）。'),
   ('增长空间', '最近季营收增长最快的是 Palantir（+96%）、Snowflake（+43%）、Cloudflare（+39%）、Datadog（+35%），但它们要么亏损、要么 PE 超过 100。大平台里 Meta（+26%）、谷歌（+25%）、ServiceNow（+20%）、微软（+19%）增长稳；Salesforce、Adobe 只有 +13%，高通营收 −8%。'),
   ('回避', 'Palantir（PE 117×）、Datadog（PE 259×）回避追高。Snowflake、Cloudflare 亏损，ServiceNow 最近季盈利 −44%、PE 61×，都不建模；Apple PE 39×，现价比程序化基准价高约 11%，2:1 价约 179 美元，离得太远。'),
  ],
  rules=[
   '同一风险合并计：微软、谷歌、Meta 也在 AI 赛道，是同一批云资本开支的买方，按发行人去重；Salesforce、Adobe、ServiceNow 同属按席位收费、被 AI Agent 冲击的 SaaS；Snowflake、Datadog、Cloudflare 同属云基础软件。',
   'AI 应用变现慢于投入是共同风险：大平台的资本开支压低自由现金流，SaaS 公司的低 PE 反映的是 AI 替代担忧，不一定是错杀。',
   '与中国 AI 应用不叠加：金山办公、科大讯飞、中科创达等在中国组排序（按前三季度累计口径，这里按最近一季同比），同一主题合并算仓位。',
   '共同外部风险：利率、美国反垄断与数据监管、美元汇率。',
  ],
  footer='数据为 Yahoo Finance 2026-12-04 收盘，增速是最近一季同比，不是累计口径。亏损（Snowflake、Cloudflare）、利润下滑且 PE 偏高（ServiceNow）或 PE 超过 100（Palantir、Datadog）的公司不建模。价位来自本站程序化倍数模型（倍数中位取本组 25.0×），未经公司级三情景认证。本报告仅供研究参考，不构成个人投资建议。'),
 'adas': dict(
  summary=[
   ('适合买', '15 家里没有一家达到 2:1。Mobileye 按 2026-12-06 智能驾驶研究笔记列为条件关注（US$4.58，门槛 US$4.4，赔率约 1.3:1）。Versigent（PE 6×、盈亏比 1.57）便宜但只是线束分销；NXP（PE 21×、盈利 +40%）基本面平衡，但现价高于程序化基准价。'),
   ('有壁垒', '英伟达（车载算力平台）、特斯拉（FSD 数据闭环）、Waymo（通过 Alphabet）、Uber（出行网络）、NXP（汽车 MCU 与雷达）、高通。'),
   ('增长空间', 'L4 Robotaxi 是最大增量：Waymo、特斯拉 Robotaxi、Aurora（无人卡车，营收 +200%）。激光雷达 Ouster 营收 +50%，但仍亏损。'),
   ('回避', '特斯拉（PE 451×；笔记评为不追价，门槛 US$150，现价接近笔记的乐观情景）、Serve Robotics（亏损）、BlackBerry（PE 77×）。'),
  ],
  rules=[
   '同一风险合并计：英伟达、高通、NXP、onsemi、Ambarella、Mobileye 同属车载芯片；Waymo（Alphabet）、特斯拉、Uber、Aurora 同属 Robotaxi 赛道。',
   '与中国智能驾驶公司不叠加：禾赛、地平线与 Mobileye、Ouster 是直接竞争关系，不能同时押注两边都赢。',
   '共同外部风险：汽车销量周期、L4 监管与事故责任、关税。',
  ],
  footer='ZF 未独立上市；Waymo 没有独立股票，按母公司 Alphabet 研究。Mobileye、特斯拉的评级、情景与门槛按 2026-12-06 智能驾驶研究笔记，赔率按名单整理时的价格计算。数据为 Yahoo Finance 2026-12-04 收盘，其余价位来自本站程序化倍数模型。本报告仅供研究参考，不构成个人投资建议。'),
 'robot': dict(
  summary=[
   ('适合买', '16 家里没有一家达到 2:1。NSK（PE 15×、盈亏比 1.78，2:1 价约 ¥959）最接近。英伟达 12-04 回落后程序化赔率 1.67，但机器人收入占比太低，研究笔记只作参考。直觉外科（手术机器人，PE 51×）和 FANUC（PE 26×）质量最高；FANUC、安川按笔记列为观察，门槛分别 ¥4,210、¥2,709。'),
   ('有壁垒', '直觉外科（装机量与培训生态）、FANUC、Yaskawa、ABB（工业机器人四大家族中的三家）、Harmonic Drive（谐波减速器）、Nabtesco（RV 减速器）、THK（导轨）、Cognex（机器视觉）、Teradyne（UR 协作机器人）。'),
   ('增长空间', '人形机器人带来的核心部件需求：Harmonic Drive（营收 +36%，北美人形订单）、THK、NSK 的丝杠与减速器；Teradyne 营收 +70% 主要来自 AI 芯片测试，机器人只占收入约 8%。'),
   ('回避', 'Harmonic Drive（PE 96×，笔记评为不追价）、特斯拉 Optimus（无独立收入，笔记评为事件观察、不估值）。Symbotic 按笔记列为观察，门槛 US$23.6。'),
  ],
  rules=[
   '同一风险合并计：Harmonic Drive、Nabtesco、THK、NSK 同属核心部件；FANUC、Yaskawa、ABB 同属工业机器人整机。与中国的绿的谐波、双环传动属于同一需求逻辑。',
   '日本公司以日元计价，汇率波动会直接影响美元或人民币回报。',
   '人形机器人量产节奏不确定，概念溢价高的部件公司可能腰斩。',
  ],
  footer='Figure AI 未上市；波士顿动力不是独立上市证券（母公司现代汽车）。FANUC、安川、Harmonic Drive、Symbotic、特斯拉的评级与门槛按 2026-12-06 智能机器人研究笔记，赔率按名单整理时的价格计算。数据为 Yahoo Finance 2026-12-04 收盘，其余价位来自本站程序化倍数模型。本报告仅供研究参考，不构成个人投资建议。'),
 'biotech': dict(
  summary=[
   ('适合买', '25 家里再生元（PE 22.5×、PEG 0.63、盈亏比 2.06）和第一三共（PE 19×、2.05）达到门槛，现价都在 2:1 价附近。Alnylam（1.98）接近，但 PE 9× 来自最近季盈利跳升，不能外推。'),
   ('有壁垒', '礼来与诺和诺德（GLP-1）、福泰（囊性纤维化垄断）、再生元、安进、阿斯利康、第一三共（ADC）、Thermo Fisher、Danaher、Illumina、Alnylam（RNAi）。'),
   ('增长空间', '礼来（营收 +39%，减重药）是大药企里增长最快的；再生元（营收 +36%）。诺和诺德营收仅 +6%、盈利 −16%，被礼来抢走份额，PE 10× 是“价值陷阱”还是“错杀”需要验证。'),
   ('回避', '摩德纳、Ionis、Intellia（亏损或收入大幅下滑）、Repligen（TTM 转亏）、Biogen（利润骤降）。默沙东、艾伯维的 TTM PE 含并购或其他费用，按远期 PE（16×/18×）看并不贵。'),
  ],
  rules=[
   '同一风险合并计：礼来、诺和诺德、Viking 同属 GLP-1 减重；Thermo Fisher、Danaher、Agilent、Repligen 同属生命科学工具；CRISPR、Intellia 同属基因编辑。',
   '专利悬崖是大药企的核心风险：默沙东 Keytruda、再生元 Eylea 的专利到期会让盈利跳空下降。',
   '与中国创新药不叠加：中国药企的海外授权买方正是这些大药企，授权节奏同向变化。',
   '共同外部风险：美国药价谈判（IRA）、FDA 审评、关税。',
  ],
  footer='诺和诺德在两个环节以不同代码出现，只列一次。数据为 Yahoo Finance 2026-12-04 收盘；亏损生物科技应按管线 rNPV 估值，本页不给 PE 价位。本报告仅供研究参考，不构成个人投资建议。'),
 'aerospace': dict(
  summary=[
   ('适合买', '28 家里没有一家达到 2:1。达美（PE 17×、1.45）、美联航（PE 10×、1.34）、Bristow（1.22）、AerCap（PE 9×、1.16）接近，但达美最近季盈利 −47%，航司利润波动大。'),
   ('有壁垒', 'GE 航空航天（LEAP 发动机售后）、RTX、赛峰、罗罗（发动机三巨头）、空客与波音（双寡头）、TransDigm（独家零部件定价权）、Howmet（发动机叶片）、SpaceX（可回收火箭）。'),
   ('增长空间', 'SpaceX（营收 +161%，星链）、Rocket Lab（+73%）、Howmet（+29%）、TransDigm（+23%）、MDA Space（+22%）、GE 航空航天（+16%）。发动机售后是航空里最稳的增长。'),
   ('回避', 'eVTOL（Joby、Archer、Eve）和卫星新贵（AST SpaceMobile、Planet Labs、Globalstar、Viasat）都在亏损。SpaceX TTM PE 约 574×，估值靠远期，不建模。'),
  ],
  rules=[
   '同一风险合并计：GE、赛峰、罗罗、Howmet、ATI、Carpenter 同属发动机链；达美、美联航、瑞安同属航空运输；Joby、Archer、Eve 同属 eVTOL。',
   '航空公司受油价与经济周期影响，悲观情景按 30% 盈利折扣。',
   '与中国航空航天不叠加：中国商飞供应链与空客、波音存在竞争关系。',
  ],
  footer='数据为 Yahoo Finance 2026-12-04 收盘，价位来自本站程序化倍数模型，未经公司级三情景认证。本报告仅供研究参考，不构成个人投资建议。'),
 'newenergy': dict(
  summary=[
   ('适合买', '32 家里没有一家达到 2:1。Umicore（PE 9×、盈亏比 1.67）最接近，但是电池材料周期股；Vistra（1.13）、NextEra（PE 16×、1.08）是电力运营商，属于防御资产，对利率敏感。'),
   ('有壁垒', 'GE Vernova（燃机寡头）、Siemens Energy、Vestas（风机）、NextEra、First Solar（美国本土制造补贴）、BWX Technologies（海军核反应堆独家）、Cameco（铀矿）、Air Products。'),
   ('增长空间', '电力设备是最强的增长：GE Vernova（营收 +27%，订单排到 2029）、Siemens Energy（营收 +23%）、Bloom Energy（营收 +138%，数据中心供电）。'),
   ('回避', '16 家回避，主要是固态电池（QuantumScape、Solid Power）、氢能（Plug、Ballard、Nel）、新型储能（Eos、ESS、Energy Vault、Fluence）、小型核电（Oklo、NuScale），它们都在亏损；Bloom PE 122×，特斯拉 PE 451×。'),
  ],
  rules=[
   '同一风险合并计：GE Vernova、Siemens Energy、Eaton 同属电力设备（也是 AI 用电主题）；Cameco、Centrus、BWXT、Oklo、NuScale 同属核能；Plug、Ballard、Nel 同属氢能。',
   '美国政策风险：IRA 补贴调整会直接影响 First Solar、Enphase、NextEra 的盈利。',
   '与中国新能源不叠加：中国电池、光伏与这些公司直接竞争，关税变化方向相反。',
  ],
  footer='数据为 Yahoo Finance 2026-12-04 收盘，价位来自本站程序化倍数模型。本报告仅供研究参考，不构成个人投资建议。'),
 'semi': dict(
  summary=[
   ('适合买', '32 家里只有 SCREEN（PE 15×、PEG 0.19、盈亏比 2.00）达到门槛，现价即 2:1 价。台积电（PE 23×、1.34，2:1 价约 331 美元）、美光（1.25，周期利润）、Amkor（1.01）接近。东京电子跌到 ¥8,536 后 TTM PE 仍有 48×，程序化赔率接近 0。'),
   ('有壁垒', '阿斯麦（EUV 独家）、台积电、应用材料、泛林、科磊（设备四巨头）、新思与楷登（EDA 双寡头）、德州仪器、ADI、英飞凌、Advantest、ASM International。'),
   ('增长空间', '台积电（营收 +51%、盈利 +69%）、博通（+86%）、美光（存储周期）、Advantest（+82%）、Teradyne（+70%）、东京电子（+48%）。'),
   ('回避', 'Arm（PE 186×）。意法半导体 TTM 利润近零、Microchip 盈利从周期底部反弹，PE 失真。'),
  ],
  rules=[
   '同一风险合并计：应用材料、泛林、科磊、阿斯麦、东京电子、ASM 同属前道设备；Advantest、Teradyne、FormFactor 同属测试；德州仪器、ADI、英飞凌、意法、Microchip 同属模拟/功率周期。',
   '设备股对中国出口管制最敏感：中国收入占比普遍 25–40%，管制升级会直接压低订单。',
   '与中国半导体不叠加：北方华创、中微正在替代这些公司的中国份额，两边结论方向相反。',
  ],
  footer='数据为 Yahoo Finance 2026-12-04 收盘，价位来自本站程序化倍数模型（高 PE 成长股偏严）。本报告仅供研究参考，不构成个人投资建议。'),
 'material': dict(
  summary=[
   ('适合买', '17 家里只有 Constellium（PE 5×、PEG 0.13、盈亏比 2.69）达到门槛，现价低于 2:1 价约 6%，但它是铝材周期股。圣戈班（0.96）、Kyocera（0.96）接近。林德（PE 35×）是质量最高的工业气体龙头。'),
   ('有壁垒', '林德（工业气体全球第一）、康宁（特种玻璃）、Hexcel（航空碳纤维）、ATI 与 Carpenter（高温合金）、Victrex（PEEK）、圣戈班。'),
   ('增长空间', 'MP Materials（营收 +191%，美国唯一稀土矿，依赖政府订单）、Lynas（+87%）；高温合金（ATI 营收 +26%、Carpenter）受益航空发动机。'),
   ('回避', 'Lynas（PE 66×，利润来自低基数）、阿科玛（PE 101×）；MP Materials 仍亏损。'),
  ],
  rules=[
   '同一风险合并计：MP Materials、Lynas 同属稀土（与中国北方稀土逻辑相反，受益于中国出口管制）；ATI、Carpenter 同属高温合金（与航空航天主题重复）。',
   '材料多为周期股，悲观情景按 25–30% 盈利折扣。',
   '共同外部风险：稀土出口管制、关税、能源价格（欧洲化工）。',
  ],
  footer='数据为 Yahoo Finance 2026-12-04 收盘，价位来自本站程序化倍数模型。本报告仅供研究参考，不构成个人投资建议。'),
 'frontier': dict(
  summary=[
   ('适合买', '16 家里没有一家达到 2:1。谷歌赔率 1.92、2:1 价约 284 美元即现价，但它是前沿主题里的大盘股，见 AI 赛道。美敦力（PE 18×、0.55）、波士顿科学（PE 19×、0.32）是脑机接口相关的大型器械公司，靠主业赚钱。'),
   ('有壁垒', '美敦力（脑深部刺激）、IBM 与谷歌（量子计算路线图）、Quantinuum（离子阱）、Keysight（测试测量）、Novonesis（工业酶）。'),
   ('增长空间', '量子计算公司营收增速最高（IonQ +336%、Quantinuum +233%），但规模很小且多数亏损；Keysight（营收 +40%、盈利 +112%）是量子与 AI 测试的“卖铲人”。'),
   ('回避', 'Rigetti、D-Wave、QUBT（亏损、题材定价）；Ginkgo（亏损，营收 −6%）。'),
  ],
  rules=[
   '前沿主题只放极少的主动额度：纯量子公司收入规模小，股价由题材驱动，波动极大。',
   '同一风险合并计：IonQ、Rigetti、D-Wave、Quantinuum、QUBT 同属量子计算；Ginkgo、Twist 同属合成生物。',
   '先看主业：美敦力、IBM、谷歌的前沿业务只占很小比例，按主业估值。',
  ],
  footer='Neuralink 未上市；Amyris 上市状态待核。数据为 Yahoo Finance 2026-12-04 收盘，价位来自本站程序化倍数模型。本报告仅供研究参考，不构成个人投资建议。'),
}
