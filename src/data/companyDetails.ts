// 按“最终返回标准”补全的公司深度内容（来自 Notion 各公司研究页）。
// key 为 “市场:代码”，如 'us:PEP'。字段覆盖 companies.ts 中的同名字段；未覆盖的字段保持原值。
// 情景价、概率与期望收益均为研究假设，不是目标价，也不是历史回测胜率。
import type { Company, Market } from './companies'
import { parseDetails, mergeDetails } from './detailParser'
import { scenarioAmount } from './scenarioPrice'
import { applyFinancialLines } from './financialOverrides'

const manual: Record<string, Partial<Company>> = {
  'us:PEP': {
    headline: '观察：2026Q3 已披露，全年核心 EPS 指引下调；旧估值与加仓条件须重估',
    certainty: '中低（Q3 北美饮料销量降幅收窄，但核心利润率仍下滑、全年盈利指引下调；旧价格与情景未重新认证）',
    duration: '2027 年增长尚待重新取证；不能沿用 Q2 时点的 4%–6% 增长判断',
    ratioNote: '旧情景使用 2026-09-28 价格和 Q2 时点盈利假设；Q3 指引下调后，旧赔率与加权回报不作为当前判断。',
    asOf: '财报核验 2026-10-13；2026Q3 报告期截至 2026-09-05、披露 2026-10-08，来源 PepsiCo/SEC 8-K Exhibit 99.1。最新行情、供应商TTM及共识单列时间；旧价格仅为存档，旧三情景暂停沿用、尚未重估。',
    metrics: [
      ['最新财报 / 核验日', '2026Q3（截至 2026-09-05）；2026-10-08 披露，2026-10-13 核验'],
      ['Q3 收入 / 有机增速', '252.74 亿美元（+5.6%）/ +3.1%'],
      ['Q3 核心 EPS / 利润率', '$2.34（+2%）/ 16.9%（同比 −35bp）'],
      ['FY26 最新核心 EPS 指引', '+2.5%–3.5%；此前为 +5%–7% 的低端'],
      ['供应商盈利预测 / 核验时间', 'Yahoo MCP，2026-10-13T09:23:21Z：0y EPS 8.39678 USD、+1y EPS 8.66273 USD（23名分析师）；供应商财年标签待与研究模型桥接，不是管理层指引'],
      ['供应商+1y预测30日变化', '8.97539 → 8.66273 USD，约 −3.48%；同一+1y标签的供应商历史快照比较，非分析者重新估值'],
      ['盈利预测原始证据', 'research/data-refresh-2026-10-13/mcp/retry-get_earnings_estimates-PEP.json'],
      ['价格锚点', '$128.50（9/28 收盘；9/29 盘前 126.96）'],
      ['旧 52 周区间', '126.72–171.48（2026-09-28/29 时点，待刷新）'],
      ['旧 TTM PE / 动态 PE', '16.84× / FY26E 15.02×、FY27E 14.34×（Q3 后待重算）'],
      ['PEG', '全年盈利指引已下调，旧 FY26/FY27 共识与 PEG 待更新'],
      ['旧股息率 / Beta', '4.61%（$5.92）/ 0.36（2026-09-28/29 时点）'],
      ['旧负债 / 资产', '80.1%，债务约 532 亿美元（Q2 研究输入，Q3 待重算）'],
      ['旧 TTM FCF vs 年返还', '约 92.8 亿 vs 约 89 亿（Q2 研究输入；全年返还指引 Q3 仍为 89 亿）'],
      ['旧 Bear / Base / Bull', '$115 / $139 / $158（历史研究假设，Q3 后待重估）'],
    ],
    thesis: [
      '2026Q3 已于 10 月 8 日披露；本页于 10 月 13 日核验，不再把该日期列为下一财报',
      'Q3 收入 252.74 亿美元、同比 +5.6%，有机收入 +3.1%；核心 EPS $2.34、同比 +2%',
      '国际业务 Q3 收入增长：EMEA +8%、亚太食品 +10%、拉美食品 +14%；这些是已披露季度结果',
      '本轮已取回最新报价与供应商共识，时间在指标表分列；Q3 后的旧情景未重新认证，不宣称当前位于六年估值最低或已达到买入赔率',
    ],
    growth: [
      'FY26 核心 EPS 增长指引下调至 +2.5%–3.5%，核心固定汇率 EPS 下调至 +1%–2%；供应商+1y EPS已取回8.66273，需与原FY27模型假设桥接',
      'Q3 GAAP EPS 增长 +17%，核心 EPS 仅 +2%，不同会计口径不能混用；旧 TTM EPS +39% 不再作为当前读数',
      'Q3 北美饮料销量 −2%，北美食品销量和收入大致持平；全公司核心营业利润率 16.9%、同比 −35bp，盈利修复尚未完成',
      '结构性逆风：GLP-1 减重药普及和健康化趋势对零食与含糖饮料的长期需求构成压力',
    ],
    moat: [
      '饮料 + 零食双主业的罕见组合，Frito-Lay 在北美咸味零食约 60% 份额',
      '品牌矩阵（Pepsi、Lay\'s、Gatorade、Quaker、Doritos、Mountain Dew）；北美装瓶已全部收回，对渠道与定价有直接控制',
      '规模采购与分销密度；但护城河正被北美需求走弱与健康化趋势侵蚀',
    ],
    scenarios: [
      { name: '悲观', prob: '25%', assumption: 'FY27E EPS 8.65（低于共识）：北美销量继续下滑、利润率未修复、去杠杆压力', multiple: '13.3×', price: scenarioAmount(115, 'USD'), change: '−10%', trigger: '北美饮料销量连续第五个季度负增长；核心营业利润率跌破 16%' },
      { name: '基准', prob: '50%', assumption: 'FY27E EPS 8.96（共识）', multiple: '15.5×', price: scenarioAmount(139, 'USD'), change: '+8%', trigger: '北美企稳、国际维持双位数、核心 EPS +4%~6% 兑现' },
      { name: '乐观', prob: '25%', assumption: 'FY27E EPS 9.30', multiple: '17.0×', price: scenarioAmount(158, 'USD'), change: '+23%', trigger: '北美销量转正 + 利润率修复 + 利率回落带动高息股重估' },
    ],
    discipline: {
      zone: '旧研究区间 $116–124 基于 FY27E EPS 8.96；Q3 指引下调后暂停沿用，待依据新报价和盈利假设重新认证',
      add: '截至 2026-10-13，Q3 已公布：饮料销量降幅收窄，但核心利润率下滑、全年盈利指引下调，旧加仓条件未满足；等待下一次官方披露并重估',
      trim: '接近乐观情景 $158，或北美销量继续恶化、股息被削减、盈亏比跌破 1:1',
      invalid: '北美饮料销量连续下滑超过四个季度；核心营业利润率跌破 16%；股息/回购因现金流恶化被削减；净债务/EBITDA 显著恶化',
      position: '适合作为防御性高息底仓；杠杆较重（负债/资产 80.1%），不建议给最大仓位',
    },
    bullBear: {
      bull: 'Q3 有机收入增长加快至 +3.1%，北美饮料量降幅收窄；国际业务仍增长，全年返还股东指引维持 89 亿美元',
      bear: 'Q3 核心营业利润率同比下滑 35bp，全年核心 EPS 指引下调；旧负债、现金流覆盖与估值输入待 Q3 重算',
      verdict: '继续观察；2026-10-13 核验发现原“全年指引维持”前提不成立，暂停沿用旧买入区间与回报判断',
    },
    pitfalls: [
      '一手来源：https://www.sec.gov/Archives/edgar/data/77476/000007747626000050/q320268-kxexhibit991.htm；披露日 2026-10-08，checkedAt 2026-10-13',
      '本轮刷新 Q3 已披露经营结果与日历；三情景仍为历史研究假设，未重做盈利预测、价格或 TTM 计算',
      'TTM EPS +39% 是低基数假象，切勿引用“利润暴增 39%”',
      '动态 PE 用 S&P Global 非 GAAP 调整口径，TTM PE 为 GAAP 口径，两者不可直接相减',
      '价格与共识来自第三方（stockanalysis、westock），需核实交易所记录；分析师目标价均值 155（+20.6%），最低 124',
    ],
    calendar: ['2026Q3 已于 2026-10-08 披露（10-13 核验）；下一财报日期以 PepsiCo IR 新公告为准，尚未确认', '持续跟踪：10 年期美债利率与股息率的相对吸引力；旧 5.18% 未重新核验，撤回“当前”表述'],
    aiNote: '未见可单独核验的 AI 收入或利润贡献，不作为买入理由',
  },

  'us:GIS': {
    headline: '观察（深度价值型）：基准赔率未达到2:1，但到 2027 年底没有增长，回报主要来自 7.25% 股息与估值修复',
    certainty: '中低（增长为负 + 剩余商誉减值风险；下行有 7.25% 股息和低估值托底）',
    duration: '不能：公司自己指引 FY2027 调整后 EPS −10%~−13%，FY2028E 仅 +2.5%，到 2027 年底没有增长',
    ratioNote: '纯价格基准/悲观0.13:1、乐观/悲观1.22:1。沿用页内含息总回报：基准13.8%/22.4%=0.62:1，乐观40.3%/22.4%=1.80:1；累计股息及持有期尚未统一认证，不能与价格赔率混排',
    metrics: [
      ['价格锚点', '$33.66（9/29 盘中）'],
      ['52 周区间 / YTD', '31.21–48.26 / −24.1%'],
      ['TTM PE', '不适用（TTM GAAP 亏损，FY26 Q4 计提约 28 亿非现金费用）'],
      ['动态 PE', 'FY27E 10.92×、FY28E 10.65×（非 GAAP，18 位分析师）'],
      ['PEG', '不适用（FY27 增速为负）'],
      ['股息率 / FCF 收益率', '7.25%（$2.46）/ 9.84%'],
      ['PB / Beta', '2.41× / −0.03'],
      ['负债率', '71.3%（总资产 325.5 亿，权益 93.3 亿）'],
      ['Bear / Base / Bull', '$25.5 / $34.7 / $43.6（含股息总回报 −22.4% / +13.8% / +40.3%）'],
      ['Base / Bear 赔率', '0.13:1（纯价格）；0.62:1（沿用旧页含息回报，未认证）'],
      ['Bull / Bear 赔率', '1.22:1（纯价格）；1.80:1（沿用旧页含息回报，未认证）'],
    ],
    thesis: [
      '10.9× 动态 PE、7.25% 股息率、9.8% FCF 收益率、YTD 已跌 24%，坏消息定价较充分',
      '成本节省是唯一正面变量：FY2027 至少 7.5 亿，到 FY2030 累计 30 亿，作用是抵消投入成本通胀，不是推动增长',
      'FY2027 Q1 调整后 EPS $0.75 超预期 $0.72；北美餐饮有机 +4%、国际有机 +4%',
    ],
    growth: [
      'FY2026A 收入 184.2 亿（−5.5%）、调整后 EPS $3.55（−16%）；FY2027E 收入 176.9 亿（−4.0%）、EPS $3.08（−13.2%）；FY2028E $3.16（+2.5%）',
      'FY2027 指引：有机净销售 −1.5%~+0.5%，调整后营业利润固定汇率 −13%~−8%，调整后 EPS $3.00–3.20',
      '北美宠物（Blue Buffalo）是最大问题资产：量 −6%，靠 +7% 提价维持收入持平，“以价补量”不可持续',
    ],
    moat: [
      '品牌与货架位（中）：Cheerios、Pillsbury、Nature Valley 品类份额领先，但处于长期份额流失通道（北美零售有机 −3%）',
      '规模与供应链（中）：HMM 生产力项目是真实能力',
      '正在瓦解的部分：Blue Buffalo（80 亿美元收购）已减值 15 亿商誉，公司 10-Q 点名 Blue Buffalo 与 Progresso 品牌仍有覆盖度下降风险',
    ],
    scenarios: [
      { name: '熊市', prob: '30%', assumption: '宠物/品牌再度减值、销量继续下滑、股息削减一半；FY28 EPS $2.85', multiple: '9×', price: scenarioAmount(25.5, 'USD'), change: '−24.2%（含股息 −22.4%）', trigger: '有机销售连续三个季度低于 −2%；股息削减；核心品牌再减记' },
      { name: '基准', prob: '50%', assumption: '成本节省兑现、有机销售持平、宠物见底、股息维持；FY28 EPS $3.15', multiple: '11×', price: scenarioAmount(34.7, 'USD'), change: '+2.9%（含股息 +13.8%）', trigger: '成本节省进度 ≥7.5 亿，连续两个季度无新增减值' },
      { name: '牛市', prob: '20%', assumption: '有机销售回正、宠物企稳、倍率修复；FY28 EPS $3.35', multiple: '13×', price: scenarioAmount(43.6, 'USD'), change: '+29.4%（含股息 +40.3%）', trigger: '北美宠物有机销售连续两个季度回到 0% 以上' },
    ],
    discipline: {
      zone: '$30–33（对应 FY27E PE 9.7–10.7×，股息率 7.4%–8.2%）；现价 33.66 略高于区间上沿',
      add: '① 北美宠物有机销售连续两个季度回到 0% 以上；② FY2027 成本节省进度确认 ≥7.5 亿；③ 连续两个季度无新增减值',
      trim: '股息被削减或冻结；北美宠物再度计提减值；净债务/EBITDA 升至 4.0× 以上',
      invalid: '有机净销售连续三个季度低于 −2%（品牌力加速瓦解）；股息削减；核心品牌（Cheerios/Blue Buffalo）再减记',
      position: '现价不建仓；跌入 30–33 可分两批建小仓位（组合 2%–3%），定位“高息防御 + 估值修复”，不作为成长持仓',
    },
    bullBear: {
      bull: '低估值 + 7.25% 股息 + 9.8% FCF 收益率，成本节省 30 亿计划提供利润缓冲，坏消息已定价较充分',
      bear: '没有增长；派息率约 79%、FCF 覆盖约 74%，缓冲很薄；北美宠物量 −6% 且仍有商誉与品牌减值空间',
      verdict: '大概率拿到股息、小概率估值修复、中概率继续阴跌；原1.80:1是乐观含息口径，基准纯价格仅0.13:1，不能称接近门槛，现价先观察',
    },
    pitfalls: [
      '2026-10-05算术复核：Base标题误用了Bull含息回报；原三价及股息假设保留，模型仍未认证。',
      'TTM PE 不可用；GAAP 与非 GAAP 分列，FY2026 Q4 有 28 亿非现金减值',
      '财年 5 月底止，与日历季度不对齐；westock 第三方季度标签错位，一律采用公司官方口径',
      '[MISSING] 北美宠物分部剩余商誉与品牌无形资产的账面余额（需查 10-K 附注）',
      '[MISSING] 净债务/EBITDA 的官方口径，本页为估算（约 3.2–3.5×）',
    ],
    calendar: ['FY2027 Q2 财报：北美宠物有机销售、成本节省进度、有无新增减值', '关注股息是否被削减及派息率变化'],
    aiNote: '未见可单独核验的 AI 利润贡献，AI 为非核心变量',
  },

  'us:SPGI': {
    headline: '条件关注：评级发行周期 + 指数资产挂钩费 + 数据服务结合，回调后 Base/Bear 2.20×，是金融板块唯一满足约 2:1 赔率的标的',
    certainty: '中（前提是债券发行和指数资产增长不显著减速）',
    duration: '经常性数据与指数收入可延续；评级交易收入受发债窗口影响，不能永久化',
    ratioNote: 'Base 上行 ÷ Bear 下行 = 2.20×（$352 / $513 / $608 相对 $402.44）',
    metrics: [
      ['价格锚点', '$402.44（2026-09-22 收盘）'],
      ['PE / PB', '24.49× / 3.77×'],
      ['Q2 收入 / 净利润', '$4.146bn / $1.217bn'],
      ['收入同比 / 净利润同比', '+10.4% / +13.5%'],
      ['Bear / Base / Bull', '$352 / $513 / $608'],
      ['Base / Bear 赔率', '2.20×'],
    ],
    thesis: [
      '评级、指数、数据结构最均衡；Q2 收入 +10.4%、净利润 +13.5%',
      'Base：正常化 EPS $19.00 × 27× PE = $513；回购应以每股 EPS 增长而非绝对金额验证',
    ],
    growth: ['评级交易收入受发债窗口影响，不能永久化；需分开判断 Mobility 口径和内生收入', '指数资产挂钩费和数据业务是更稳定的增长来源'],
    scenarios: [
      { name: '悲观', assumption: '发债与指数资产增长显著减速，估值压缩', price: scenarioAmount(352, 'USD'), change: '−12.5%', trigger: '债券发行量和评级交易收入明显下降' },
      { name: '基准', assumption: '正常化 EPS $19.00', multiple: '27×', price: scenarioAmount(513, 'USD'), change: '+27.5%', trigger: '发行与指数挂钩费维持，回购推高每股价值' },
      { name: '乐观', assumption: '发行周期与数据业务同时超预期', price: scenarioAmount(608, 'USD'), change: '+51.1%', trigger: '数据业务增长加速 + 发行景气延续' },
    ],
    discipline: {
      zone: '现价赔率已成立（Base/Bear 2.20×），条件是发行和指数资产增长不显著减速',
      add: '债券发行、评级交易收入和指数资产挂钩费持续验证；数据业务增长与回购后的每股价值同步提升',
      invalid: '发行和指数资产增长显著减速；Mobility 口径下滑；回购后资产负债表恶化',
    },
    calendar: ['债券发行量与评级交易收入', '指数资产挂钩费', '数据业务增长与回购后的资产负债表'],
    pitfalls: ['评级交易收入受发债窗口影响，不能永久化', '来源：westock-data quote（2026-09-22）与 finance（2026Q2）；SPGI 2026Q2 业绩公告（2026-07-28）'],
  },

  'us:ZTS': {
    headline: '条件关注：第2批 18 家里唯一在“盈利不再下修、需求触底”前提下达到约 2:1 的标的，但不能把估值腰斩直接等同于底部',
    certainty: '中低（严格依赖美国伴侣动物需求、皮肤科和寄生虫药停止下修）',
    duration: '取决于 2027 年是否恢复中个位数增长；FY2026 指引有机增长 −3%~−1%',
    ratioNote: 'Base 上行 +31.4% ÷ Bear 下行 10.6% = 2.97:1',
    metrics: [
      ['价格锚点', '$71.33（2026-09-22 最近收盘）'],
      ['2026Q2', '营收 $24.68 亿；有机 −1%；Adjusted EPS $1.87；CFO $6.55 亿；FCF $5.38 亿'],
      ['FY2026 指引', '收入 $91.2–93.2 亿；有机 −3%~−1%；Adjusted EPS $6.15–6.25'],
      ['Bear / Base / Bull', '$63.8 / $93.8 / $122.4'],
      ['Base / Bear 赔率', '2.97:1'],
    ],
    thesis: ['估值已被腰斩，Base 上行 31.4%', '诊断 +12%、畜牧 +11% 提供部分对冲'],
    growth: ['美国伴侣动物收入 −11%、皮肤科组合 −16%，诊断和畜牧仅部分对冲', '杠杆抬高 ROE，不能只看高回报率'],
    scenarios: [
      { name: '悲观', assumption: '正常化 EPS $5.80；美国宠物就诊、净价和份额继续恶化', multiple: '11×', price: scenarioAmount(63.8, 'USD'), change: '−10.6%', trigger: '美国伴侣动物收入继续下滑，皮肤科组合被竞争者侵蚀' },
      { name: '基准', assumption: '正常化 EPS $6.25；指引守住、2027 恢复中个位数增长', multiple: '15×', price: scenarioAmount(93.8, 'USD'), change: '+31.4%', trigger: '指引兑现，宠物就诊量环比稳定' },
      { name: '乐观', assumption: '正常化 EPS $6.80；伴侣动物恢复，诊断/畜牧及新品接力', multiple: '18×', price: scenarioAmount(122.4, 'USD'), change: '+71.6%', trigger: '伴侣动物恢复 + 新品放量' },
    ],
    discipline: {
      zone: '首次介入条件：美国伴侣动物收入、宠物就诊量与皮肤科/寄生虫药至少有一个季度环比稳定；否则 Bear 仍可能下移',
      add: '下一季度：美国业务、Apoquel/Simparica、净价实现、诊断和畜牧增长、经营利润率、净杠杆同步验证',
      invalid: '消费者继续压缩宠物医疗支出，同时竞争者侵蚀高毛利皮肤科组合（最可能失速路径）',
    },
    calendar: ['下季度验证：美国业务、Apoquel/Simparica、净价、诊断和畜牧、经营利润率、净杠杆'],
    aiNote: 'AI 可支持兽医诊断、研发与客户服务，但不能替代诊疗量、产品份额和净价',
    pitfalls: ['来源：Zoetis 2026Q2 业绩公告/10-Q 及全年指引；价格截至 2026-09-22'],
  },

  'us:MCK': {
    rating: '观察',
    headline: '观察：经营面强（药品分销寡头 + 肿瘤网络 + GLP-1 通道，指引连续上调），但按 Notion 页自己的情景价复算，Base/Bear 只有 0.51×，不是页面写的 1.79×',
    certainty: '中（指引连续上调；关键是 H2 加速投入能否在 FY2028 兑现、Wellverse 分拆是否顺利）',
    duration: '至少到 FY2028；FY2027 调整后 EPS 指引 $44.20–45.00（+13%~15%）',
    ratioNote: '已回查 Notion 原页（2026-09-22 版）：页面同时写 Base +11.7%、Bear −22.8% 和 Base/Bear = 1.79×，两者矛盾；11.7 ÷ 22.8 = 0.51×。我试过 (Base−Bear)/(现价−Bear)=1.51、Bull 口径=1.67，都不是 1.79，原页数字无法复现。本页以可复算的 0.51× 为准（按 9/29 收盘 $864.82 复算：Base +14.5% ÷ Bear −20.9% = 0.69×）。原页未改，需用户确认 1.79× 的出处',
    metrics: [
      ['价格锚点', '$886.47（2026-09-22 收盘）；约 19.8× 远期'],
      ['Q1 营收', '$105.38bn（+8%）'],
      ['Q1 EPS', 'GAAP $5.15（−18%，含 MedSurg 赎回重估 $293m）/ 调整后 $9.93（+20%）'],
      ['GLP-1 分销', '$15bn（+24%，占营收约 14%）'],
      ['TTM FCF', '约 $6.1bn；FY2027 指引 FCF $4.5–4.9bn，回购约 $5bn'],
      ['Bear / Base / Bull', '$684 / $990 / $1,225'],
      ['Base / Bear 赔率', '0.51×（按 $886.47 复算；Notion 原页写 1.79×，矛盾，见口径说明）；按 9/29 收盘 $864.82 为 0.69×'],
    ],
    thesis: [
      '北美药品营收 $86.77bn（+5%），调整后营业利润 $894m（+19%）；>95% 品牌药为 fee-for-service，降价不伤利润',
      '肿瘤与多专科营收 $14.22bn（+33%）、营业利润 $405m（+41%）；剔除 Core Ventures 后 +24%/+15%',
      'FY2027 指引上调 $0.40；7 月股息上调 15% 至 $0.94/股（连续第 10 年上调）',
    ],
    scenarios: [
      { name: '悲观', assumption: '正常化 EPS $36.00：品牌药降价加速、GLP-1 季度波动破坏全年指引、Wellverse 分拆执行风险、CVS 合同不确定', multiple: '19.0×', price: scenarioAmount(684, 'USD'), change: '−22.8%', trigger: 'GLP-1 分销增速骤降；品牌药降价超预期' },
      { name: '基准', assumption: '正常化 EPS $45.00：FY27 指引兑现、H2 投入在 FY28 见回报、分拆顺利', multiple: '22.0×', price: scenarioAmount(990, 'USD'), change: '+11.7%', trigger: '调整后 EPS 中值 $44.60 兑现' },
      { name: '乐观', assumption: '正常化 EPS $49.00：肿瘤维持 20%+ 增长、Precision Medicine 整合顺利、GLP-1 超预期、FY28 EPS +15%', multiple: '25.0×', price: scenarioAmount(1225, 'USD', { fmt: { group: true } }), change: '+38.2%', trigger: '肿瘤与多专科维持 20%+，FY28 EPS 增长 15%+' },
    ],
    discipline: {
      zone: '复算赔率 0.51×，未达约 2:1；按页内 Base $990、Bear $684，价格降到约 $786 以下才达到 2:1（(990−P)/(P−684)=2），或 FY28 指引确认后上调 Base 再评估',
      add: 'FY27 H2 加速投入兑现为 FY28 回报、Wellverse 分拆顺利、GLP-1 分销季度波动不破坏全年指引',
      invalid: 'GLP-1 分销增速骤降；品牌药降价超预期；分拆分散管理层精力，投入回报推迟至 FY2029',
    },
    bullBear: {
      bull: '药品分销寡头（约占美国市场 1/3）+ 肿瘤网络规模化 + GLP-1 分销通道，指引连续上调，回购纪律强',
      bear: 'GLP-1 分销单季 $15bn 占营收 14%，增速骤降直接拖累；品牌药降价；Wellverse 分拆执行风险',
      verdict: '复算赔率 0.51× 未达 2:1；经营面好，价格降到约 $786 以下或 FY28 指引确认后再评估',
    },
    pitfalls: ['赔率已回查 Notion 原页：页面写 1.79×，但页内 Base +11.7%、Bear −22.8% 复算为 0.51×，原页数字复现不出 1.79×；本页以 0.51× 为准，原页未改，需用户确认 1.79× 出处。“最接近 2:1”的说法作废', 'Q1 GAAP EPS −18% 主因 MedSurg 少数股权赎回重估 $293m（一次性会计项），调整后才是经营口径', 'FY2026 Q2 有 $51m US Oncology 股权出售收益的高基数，同比可比性需注意'],
    calendar: ['FY2027 Q2（约 11 月初）：调整后 EPS 同比可比性、H2 加速投入对利润率的压制、GLP-1 分销收入的季度波动'],
  },

  'us:REGN': {
    headline: '条件关注：买的是 Dupixent 持续放量 + 平台研发能力，能否在 EYLEA 系列承压时仍维持高质量、低杠杆的复利；Base/Bear 1.65:1 未达 2:1',
    certainty: '中',
    duration: '取决于 Dupixent 延续高增长与眼科底部（EYLEA 系列合计）是否出现',
    ratioNote: 'Base 上行 20.3% ÷ Bear 下行 12.3% = 1.65:1',
    metrics: [
      ['价格锚点', '$798.17（2026-09-21 收盘）'],
      ['2026Q2 总收入', '约 $4.291B（+17%）'],
      ['EPS', 'GAAP $12.23 / Non-GAAP $14.29（含 acquired IPR&D 等）'],
      ['Dupixent 全球净销售', '$5.998B（+38%，由 Sanofi 记录）'],
      ['EYLEA 美国', 'HD $596M（+52%）；传统 $412M（−45%）；系列合计 $1.008B（−12%）'],
      ['Bear / Base / Bull', '$700 / $960 / $1,296'],
      ['Base / Bear 赔率', '1.65:1'],
    ],
    thesis: ['Dupixent 是高质量核心增长引擎；Sanofi Development Balance 已在 Q2 全额偿还，Q3 起合作收入不再被冲减', '资本结构强（方向性结论；未将二手“净现金”精确数额作为模型事实）'],
    scenarios: [
      { name: '悲观', assumption: '正常化 EPS $56.0：EYLEA 系列净价/份额恶化，眼科侵蚀快于新产品贡献', multiple: '12.5×', price: scenarioAmount(700, 'USD'), change: '−12.3%', trigger: 'EYLEA HD 无法守住净价和份额' },
      { name: '基准', assumption: '正常化 EPS $60.0：Dupixent 延续高增长，EYLEA HD 部分对冲传统 EYLEA 下滑，协同收入恢复完整确认', multiple: '16.0×', price: scenarioAmount(960, 'USD'), change: '+20.3%', trigger: 'Dupixent 高增 + 眼科合计降幅收窄' },
      { name: '乐观', assumption: '正常化 EPS $72.0：Dupixent、管线与新适应症兑现，眼科合计销售稳定', multiple: '18.0×', price: scenarioAmount(1296, 'USD', { fmt: { group: true } }), change: '+62.4%', trigger: '眼科合计企稳 + 管线兑现' },
    ],
    discipline: {
      zone: '约 $760 以下，或眼科合计降幅收窄、Dupixent 延续高增，使 Base/Bear 升至约 2:1',
      add: '下一季度：Dupixent 全球销售与 REGN 合作收入；EYLEA 2mg→HD 转化和净价；生物类似药侵蚀；协同收入释放；自由现金流',
      invalid: 'EYLEA HD 无法守住净价和份额，导致眼科合计下滑快于 Dupixent 利润分成及新管线贡献（最可能失速路径）',
    },
    pitfalls: ['判断眼科底部必须看系列合计、患者转换与净价，不能只看 EYLEA HD 增速', 'GAAP 与 Non-GAAP EPS 差异包含 acquired IPR&D 等，需与经常性利润分开'],
    calendar: ['Dupixent 全球销售、EYLEA 2mg→HD 转化和净价、生物类似药侵蚀、自由现金流'],
    aiNote: 'AI 可提升抗体筛选、试验设计和患者分层效率，但不消除眼科生物类似药、竞争或支付压力',
  },

  'us:AXP': {
    headline: '高质量观察：会员制卡费增长与信用表现为同批最优，但估值已反映较多质量溢价，不构成 2:1 首次介入赔率',
    certainty: '中高（经营质量高；不确定性在估值与拨备释放）',
    duration: '卡费与消费驱动的高质量收入可延续；2026 全年 EPS 指引 $17.30–17.90',
    ratioNote: 'Base 上行约 2.8% ÷ Bear 下行约 25.5% ≈ 0.11×',
    metrics: [
      ['价格锚点', '$308.09（2026-09-22 收盘）'],
      ['Q2 收入 / EPS / 净利润', '$19.637bn / $4.53 / $3.110bn'],
      ['净核销率 / CET1', '2.0% / 10.4%（目标区间 10–11%）'],
      ['收入 / 费用同比', '+10% / +12%'],
      ['Bear / Base / Bull', '$229.4 / $316.8 / $400.0'],
      ['Base / Bear 赔率', '0.11×'],
    ],
    thesis: ['会员制卡费、消费与净利息收入带来高质量收入；2.0% 核销率显著优于同业 COF', 'Base：正常化 EPS $17.60 × 18.0× PE = $316.8'],
    scenarios: [
      { name: '悲观', assumption: '信用成本回归、白金卡权益投入拖累利润率', price: scenarioAmount(229.4, 'USD'), change: '−25.5%', trigger: '核销率上升、费用增速持续高于收入' },
      { name: '基准', assumption: '正常化 EPS $17.60', multiple: '18.0×', price: scenarioAmount(316.8, 'USD'), change: '+2.8%', trigger: '指引 EPS $17.30–17.90 兑现' },
      { name: '乐观', assumption: '卡费增长加速、权益成本趋稳', price: scenarioAmount(400, 'USD', { fmt: { dp: 1 } }), change: '+29.8%', trigger: '卡费增速加速 + 拨备保持低位' },
    ],
    discipline: {
      zone: '笔记中的买入价位 $310、分段止盈 $340–375；研究页给出的现价赔率不成立，待价格回落或权益成本趋稳',
      add: '卡费增速和白金卡升级后权益成本趋稳；核销率维持低位',
      invalid: '费用增速持续高于收入；核销率明显上行；CET1 跌出 10–11% 目标区间',
    },
    pitfalls: ['Q2 拨备 $1.1bn 低于去年，包含准备金释放，不能作为稳态利润来源', '价格为非一手金融数据，需以交易所最终数据核验；一手来源：AXP 2026Q2 8-K（2026-07-24）'],
    calendar: ['卡费增速与白金卡权益成本', '核销率与全年 EPS $17.30–17.90 指引的可持续性', '回购、分红后 CET1 能否维持在 10–11%'],
  },

  'us:CB': {
    headline: '优先跟踪：以主动缩量维护承保纪律，承保质量在同批最稳；现价距 Base 空间有限，仍未满足约 2:1',
    certainty: '中高（承保纪律最可持续；不确定性在软市场与长尾责任险准备金）',
    duration: '取决于软市场持续时间；北美商业险缩量能否被国际、个人险与寿险增长补偿',
    ratioNote: 'Base 上行约 4.2% ÷ Bear 下行约 24.6% ≈ 0.17×',
    metrics: [
      ['价格锚点', '$334.09（2026-09-22 收盘）'],
      ['PE / PB', '11.84× / 1.71×'],
      ['核心经营 EPS / 核心 ROTE', '$7.26 / 21.2%'],
      ['P&C 综合成本率', '83.8%'],
      ['Bear / Base / Bull', '$252 / $348 / $442'],
      ['Base / Bear 赔率', '0.17×'],
      ['算术复核日期', '2026-10-05；沿用 2026-09-22 价格与旧情景，不含股息；模型未重新认证'],
    ],
    thesis: ['北美大账户和 E&S 财产险主动收缩，短期牺牲保费，不能误读为承保竞争力下降', 'Base：正常化 EPS $29 × 12× PE = $348'],
    scenarios: [
      { name: '悲观', assumption: '软市场深化、准备金压力', price: scenarioAmount(252, 'USD'), change: '−24.6%', trigger: '综合成本率明显上升；长尾责任险准备金不足' },
      { name: '基准', assumption: '正常化 EPS $29', multiple: '12×', price: scenarioAmount(348, 'USD'), change: '+4.2%', trigger: '价格纪律维持，缩量被其他业务补偿' },
      { name: '乐观', assumption: '价格环境好转，国际与个人险增长', price: scenarioAmount(442, 'USD'), change: '+32.3%', trigger: '软市场结束 + 国际业务增长加速' },
    ],
    discipline: {
      zone: '笔记中的买入价位 $341、年增速超过 15% 就暂时卖出；研究页判断现价空间有限，需等待更好的价格',
      add: '软市场下价格纪律与长尾责任险准备金得到验证',
      invalid: '北美商业险缩量未被其他业务补偿；综合成本率恶化；准备金不足',
    },
    pitfalls: ['2026-10-05 算术复核：(348−334.09)/(334.09−252) = 0.1694；旧 0.32× 撤回。笔记 $341 买入价未获估值认证，旧三价达到 2:1 的数学门槛为 $284（并非合理价值认证）', '一手来源：Chubb 2026Q2 业绩新闻稿（2026-07-21）；行情为非一手数据，需核验'],
    calendar: ['软市场下的价格纪律', '长尾责任险准备金', '北美商业险缩量是否被国际、个人险和寿险补偿'],
  },

  'us:HAS': {
    headline: '观察：可选消费本轮研究中质地最好的一家，盈利趋势向上，但价格已部分反映万智牌增长，杠杆与单一 IP 集中度高',
    certainty: '中（可见度较好；减分项是杠杆与单一 IP）',
    duration: '万智牌增长可支撑至 2027 年底并大概率延续；但 FY2027 共识增速降至 +5.8%，2026Q4 起面临 Marvel Super Heroes 高基数',
    ratioNote: '按原三价复算：乐观/悲观约1.70:1；基准/悲观约0.54:1，未达 2:1。加权期望 +9.0%，正收益情景概率 75%（研究假设）',
    metrics: [
      ['价格锚点', '$88.17（2026-09-29 盘中）'],
      ['52 周区间', '69.50–106.98；年初至今约 +10%'],
      ['TTM PE / PB', '15.97× / 17.65×（权益被历史减值削薄）'],
      ['动态 PE', 'FY26E 14.33×、FY27E 13.55×；EV/EBITDA 约 10.0–10.3×'],
      ['PEG', '1.29（FY26 增速 11.10%）/ 2.46（FY27 增速 5.83%）'],
      ['股息率 / Beta', '3.17%（$2.80）/ 0.47'],
      ['FCF', 'FY2026E 9.70 亿，FCF 收益率约 7.8%；股息占 FCF 约 41%'],
      ['Bear / Base / Bull', '$70 / $98 / $119'],
      ['Base / Bear 赔率', '0.54:1（按原三价复算，不含股息）'],
      ['Bull / Bear 赔率', '1.70:1（原1.67为百分比舍入）'],
    ],
    thesis: [
      'Q2 净收入 11.394 亿（+16%）；Wizards & Digital Gaming 6.64 亿（+27%），万智牌 +32%、单季收入首破 5 亿，营业利润率 41%',
      '全年指引上调：固定汇率收入 +5%~7%，调整后营业利润率 25%–26%，调整后 EBITDA 14.5–15.0 亿',
      '上半年经营现金流 6.04 亿（同比 +近 4 亿）；新增塞尔达传说多年授权（2027 年推出周边）',
    ],
    growth: [
      'TTM 收入 +17.0%；FY2026E EPS +11.10%，FY2027E +5.83%',
      '万智牌自 2009 年收入年复合 >17%，17 年中 15 年正增长；专业店约 70%、大众零售约 20%、国际约 10% 三条渠道同时增长',
      '利润率结构性顺风：数字游戏投入 2026 见顶、2028 年前至少削减 25%',
    ],
    moat: ['万智牌 30+ 年集换式卡牌特许经营，玩家基数与专业店生态形成网络效应，Universes Beyond 联名持续扩容受众', 'IP 组合（D&D、Monopoly、Transformers 等）与顶级授权（Disney、Nintendo）', '裂缝：Consumer Products 在关税下经营亏损，营业利润 >95% 来自 Wizards，护城河集中在单一 IP'],
    scenarios: [
      { name: '悲观', prob: '25%', assumption: 'FY27E EPS 5.60（较共识 −14%）：万智牌增速降至个位数、关税侵蚀、娱乐拖累', multiple: '12.5×', price: scenarioAmount(70, 'USD'), change: '−21%', trigger: 'Q3/Q4 万智牌同比降至个位数；Consumer Products 全年经营亏损扩大；杠杆恶化' },
      { name: '基准', prob: '50%', assumption: 'FY27E EPS 6.51（共识）', multiple: '15×', price: scenarioAmount(98, 'USD'), change: '+11%', trigger: '万智牌维持双位数增长、数字投入削减兑现' },
      { name: '乐观', prob: '25%', assumption: 'FY27E EPS 7.20：万智牌延续 >17% 复利、塞尔达授权贡献', multiple: '16.5×', price: scenarioAmount(119, 'USD'), change: '+35%', trigger: '万智牌 2027 加速；Consumer Products 利润率回到 8%+' },
    ],
    discipline: {
      zone: '$78–84（FY27E EPS 6.51 的 12.0–12.9×）；现价 88.17 略高于区间',
      add: 'Q3 财报（约 2026-10-22）万智牌维持双位数增长 + Consumer Products 亏损收窄或转正 + 全年指引不下调，且价格落入买入区',
      trim: '接近乐观情景 $119、万智牌增速跌破双位数、或盈亏比跌破 1:1',
      invalid: '万智牌同比增速跌至个位数或负增长；Consumer Products 全年经营亏损扩大；数字游戏再次大额减值；净债务/EBITDA 恶化且回购暂停',
      position: '高杠杆（负债/资产 87.9%）+ 单一 IP 依赖，即使介入也控制在中等仓位，不作重仓核心',
    },
    bullBear: {
      bull: '收入与利润趋势向上，万智牌 17 年 >17% 复利，H1 经营现金流大增，Beta 0.47 防御，分析师 Strong Buy',
      bear: '权益仅 7.05 亿、负债/资产 87.9%；营业利润 >95% 来自 Wizards；FY2027 增速换挡，PEG 升至 2.46；Consumer Products 亏损',
      verdict: '盈利趋势符合前置条件，但基准赔率0.54:1不足（乐观约1.70:1）、杠杆高，观察，等价格入区与 Q3 验证',
    },
    pitfalls: ['2026-10-05纠正指标标题与口径：基准(98−88.17)/(88.17−70)=0.5410；不重估旧未来情景', 'FY2025 GAAP 净利亏损 3.224 亿（大额减值），GAAP 增速序列失真，情景一律用非 GAAP 调整后 EPS', 'PB 17.65× 不是估值泡沫，是权益被历史大额减值削薄的结果，须与债务一起看', 'Q2 调整后 EPS −2% 源于 5,600 万数字游戏组合减值（一次性、非现金）'],
    calendar: ['Q3 财报约 2026-10-22：万智牌增速、Consumer Products 经营亏损、指引', '净债务与去杠杆进度、自由现金流'],
    aiNote: '公司成立 AI 工作室，但未见可单独核验的 AI 收入或利润贡献，AI 为非核心变量',
  },

  'us:PHM': {
    headline: '观察优先：房屋建造四家中经营质量与估值最优、最接近介入条件，但盈利趋势尚未转为上行，乐观/悲观约1.91:1，基准/悲观约0.61:1；基准未达2:1',
    certainty: '中高（订单与毛利率先行改善，资产负债表最稳健；仍受利率周期压制）',
    duration: '当前增速为负（TTM EPS −26.8%，FY26E −11.5%）；FY2027E EPS 11.03（+9.0%），BTO 转型若兑现可延续到 2027 年后',
    ratioNote: '乐观 42% ÷ 悲观 22% ≈ 1.91:1；基准 13% ÷ 22% ≈ 0.59:1。加权期望 +9.8%（四家最高），正收益情景概率 70%（研究假设）',
    metrics: [
      ['价格锚点', '$118.07（2026-09-29 盘中）'],
      ['52 周区间', '108.49–144.50（距低点约 8.8%）'],
      ['TTM PE / PB', '12.15× / 1.73×'],
      ['动态 PE', 'FY26E 11.67×、FY27E 10.70×（四家最低）'],
      ['PEG', '不适用（当期为负）；次年恢复口径 1.30'],
      ['股息率', '0.88%（$1.04）'],
      ['2026Q2', '净利 4.72 亿，EPS 2.48（−18%）；交付 6,997 套（−8%）；毛利率 25.0%（环比 +60bp）'],
      ['净新订单 / 社区数', '7,536 套（+6%，四家唯一正增长）/ 1,074（+8%）'],
      ['债务 / 总资本', '12.3%（四家最低）；现金 14 亿'],
      ['Bear / Base / Bull', '$92 / $134 / $168'],
      ['Base / Bear 赔率', '0.59:1（基准）/ 1.91:1（乐观口径）'],
    ],
    thesis: [
      '净新订单 +6%、未交付订单 +2%，盈利可见度最好；毛利率环比改善、激励率环比下降至 10.4%',
      'FY2026E FCF 14.4 亿，股息与回购有覆盖；当季回购 3.7 亿，上半年累计回购约 3% 股本',
      '运营转型：建造订单（BTO）占新订单 45%（上年 39%），目标 60%；完工现房库存降至每社区 1.3 套',
    ],
    moat: ['多元化买家结构（首次置业 39%、改善型 36%、活跃成人 25%）；Del Webb 活跃成人品牌', 'BTO 模式带来定价权与低现房库存；严格土地承销使毛利率结构性高于同行；行业本身仍属低壁垒强周期'],
    scenarios: [
      { name: '悲观', prob: '30%', assumption: 'FY27E EPS 8.60（较共识 −22%）：订单转负、毛利率跌回 23% 以下、激励回升', multiple: '10.5×', price: scenarioAmount(92, 'USD'), change: '−22%', trigger: '利率维持 ≥7.5%；社区数增长停滞；BTO 转型拖累交付量' },
      { name: '基准', prob: '45%', assumption: 'FY27E EPS 11.03（共识）', multiple: '12×', price: scenarioAmount(134, 'USD'), change: '+13%', trigger: '交付量守住 2.85 万套以上、毛利率维持 24.5%–25%' },
      { name: '乐观', prob: '25%', assumption: 'FY27E EPS 12.60：毛利率回到 26%、BTO 达 60%、份额提升', multiple: '13.5×', price: scenarioAmount(168, 'USD'), change: '+42%', trigger: '利率回落至 6% 以下、活跃成人业务继续双位数增长' },
    ],
    discipline: {
      zone: '$104–112（FY27E EPS 11.03 的 9.4–10.2×）；现价 118.07 略高于区间上沿',
      add: '价格落入买入区 + 2026Q3 财报（约 2026-10-22）净新订单继续同比正增长 + 毛利率不低于 24.5%，满足后小仓位分批',
      trim: '接近乐观情景 $168、订单同比转负、或盈亏比跌破 1:1',
      invalid: '净新订单同比转负；毛利率跌破 24%；交付目标被下调；债务/总资本显著上升',
      position: '若介入可作住宅建造板块首选代表，但仍属周期股，仓位应低于确定性成长股',
    },
    bullBear: {
      bull: '订单与毛利率先行改善，资产负债表最优，估值最低（动态 PE 11.67×），唯一获 Buy 共识',
      bear: '当前盈利仍在下行，30 年房贷利率约 7.24%–7.34%，基准情景盈亏比仅 0.59:1；强周期股低 PE 可能是盈利顶部信号',
      verdict: '本批中最接近介入条件的一家，但盈亏比未达标且盈利趋势未上行，观察优先，不下买入结论',
    },
    pitfalls: ['四家 FY2026 共识 EPS 增速全部为负，当期 PEG 为负不适用；“次年恢复口径 PEG”是周期反弹口径，不是成长股 PEG', 'TTM PE 为 GAAP、动态 PE 为非 GAAP 调整口径，两者不可直接相减', '价格与共识来自 stockanalysis（第三方，需核实）；经营数据以公司 2026Q2 公告为准'],
    calendar: ['Q3 财报约 2026-10-22：净新订单、毛利率、BTO 占比、社区数、激励率', '30 年房贷利率：若 2027 上半年回落至 6.0%–6.5%，基准情景兑现概率上升'],
    aiNote: '未见可单独核验的 AI 净利润贡献，AI 为非核心变量',
  },

  'us:KMB': { next: ['Kenvue 已于 2026-11-02 并入：等合并后首份完整季报核对股数、利息与整合费用，再重建估值；旧独立买入区未认证'] },

  'cn:603596': {
    headline: '逢低增持：买的是“国产线控制动/EMB 卡位 + 底盘平台化”的期权，价格是 18 倍 PE 的零部件估值；现价不追高，等回调分批',
    certainty: '中（订单可见度高，但毛利率与扣非质量偏弱；业务模式 B+、行业前景 A−、财务稳健性 B−、增长质量 B−）',
    duration: '可持续但是“减速的可持续”：一致预期 2026–2028 归母 CAGR 约 23%，低于 2022–2025 的 23–35%，依赖毛利率企稳 + 墨西哥扭亏',
    ratioNote: '盈亏比 = 中性 +17.0% ÷ 悲观 20.4% ≈ 0.83:1，低于本站约 2:1 的门槛，所以“逢低增持”只在 23–26 元核心区成立（按 33.4/22.7 元的中性/悲观价算，约 26 元以下盈亏比才 ≥2:1），现价 28.54 元不满足。12 个月情景：悲观 −20.4% / 中性 +17.0% / 乐观 +48.2% / 极乐观 +95.1%；概率 20% / 45% / 28% / 7%，加权目标约 33.6 元（+17.7%）',
    scenarios: [
      { name: '悲观', prob: '20%', assumption: '价格战加剧、毛利率跌破 18.5%、墨西哥扭亏延后、EMB 交付不及 10 亿；2027E 归母 17.0 亿', multiple: '12×', price: scenarioAmount(22.7, 'CNY'), change: '−20.4%', trigger: '单季毛利率连续两季 <18.5%' },
      { name: '中性', prob: '45%', assumption: '毛利率企稳 19.5%、EMB/转向放量、墨西哥盈亏平衡；2027E 归母 20.0 亿', multiple: '15×', price: scenarioAmount(33.4, 'CNY'), change: '+17.0%', trigger: '毛利率不再下行，扣非与营收增速差收敛' },
      { name: '乐观', prob: '28%', assumption: 'EMB 规模交付、机器人丝杠量产、海外订单加速；2027E 归母 20.0 亿', multiple: '19×', price: scenarioAmount(42.3, 'CNY'), change: '+48.2%', trigger: 'EMB 形成 10 亿级收入' },
      { name: '极乐观', prob: '7%', assumption: '机器人业务形成实质收入、估值框架切换至“运动控制平台”', multiple: '25×', price: scenarioAmount(55.7, 'CNY'), change: '+95.1%', trigger: '机器人业务大规模兑现' },
    ],
    discipline: {
      zone: '买入 23.0–29.5 元（核心加码区 23–26 元，完成 60–70% 建仓）；重仓区 20–23 元；现价 28.54 处于“可接受但非最优”，可建底仓 20–30%，不追高不满仓',
      add: '毛利率 >19.5% 且不再下行；扣非与营收增速差收敛至 −3pct 内；跌破 21.5 元而基本面无恶化则分批加仓',
      trim: '首次减仓 35–38 元（减 1/3）；主要卖出 38–45 元（累计减至 1/3 仓）；>45 元清仓',
      invalid: '单季毛利率连续两季 <18.5% → 无条件减半仓；2026 全年归母 <14.5 亿 → 清仓观望；跌破 21.5 元且伴随基本面恶化 → 止损离场',
      position: '拟 10 转 4.2 股，除权后区间同步调整（买入 14.1–20.8 元、卖出 24.6–31.7 元）；请以市值/净利润为决策锚，不用股价/EPS',
    },
    bullBear: {
      bull: '国产线控制动/EMB 卡位（全球首家全干式 EMB 量产 + ASIL-D），订单储备在研 912 项、年化新定点 52.9 亿，PE 历史低位（近 5 年 7.4% 分位）',
      bear: '毛利率 23% → 19.45% 下滑；扣非落后营收 7.5pct；DCF 约 27.8 元几乎等于现价，不是深度低估；同业亚太股份更便宜（PE 12.95×）且扣非更干净',
      verdict: '溢价是否合理取决于 EMB 能否兑现；价格 23–26 元才有 20–30% 安全边际，现价先观察',
    },
    pitfalls: ['PE 历史分位为第三方口径（亿牛网/理杏仁），与 neodata 统一口径差异 10–20pct，需核实原文', '内生增速为广发证券测算，非一手来源；一致预期来自 41/29 家机构（2026E/2027E）', '2025 年控股股东减持套现约 2.91 亿（需核实公告原文）；中报拟 10 转 4.2 与 A+H 赴港 IPO（拟融资约 28 亿）带来摊薄'],
    calendar: ['逐季跟踪：单季毛利率、扣非 vs 营收增速差、智能电控占比、墨西哥子公司净利率、EMB 累计交付与定点', '2027-07-01 L3 法规落地；2026-10 下旬三季报'],
  },
}

type Details = Record<string, Partial<Company>>
// 冻结生成器产出的文本源先套财务覆盖层（financialOverrides.ts），再解析：重跑生成器不会丢掉新财报数字
const text = (source: string): Details => parseDetails(applyFinancialLines(source))

// 各市场的详情来源与合并顺序（后者覆盖前者同名字段）。本轮逐家原件复核优先于历史手写与批量文本，
// 避免旧情景和价位重新覆盖；手写 manual 位于批量文本之后、港股/ADR 原件复核之前，与拆分前的全局合并顺序一致。
// 每个市场只下载自己的详情文件：美股批量文本约 250KB（gzip），不再随 A 股、港股等页面加载。
const sources: Record<Market, () => Promise<Details[]>> = {
  us: async () => {
    const [health, finance, consumer, staples, it, casino, profiles, itCore, ndxToSp500] = await Promise.all([
      import('./details/health'), import('./details/finance'), import('./details/consumer'), import('./details/staples'),
      import('./details/it'), import('./details/casino'), import('./details/profiles'), import('./details/itCore'), import('./details/ndxToSp500'),
    ])
    return [text(health.healthDetails), text(finance.financeDetails), text(consumer.consumerDetails), text(staples.staplesDetails), text(it.itDetails),
      text(casino.casinoDetails), text(profiles.profileDetails), text(itCore.itCoreDetails), text(ndxToSp500.ndxToSp500Details), manual]
  },
  cn: async () => {
    const [cn, profiles] = await Promise.all([import('./details/cn'), import('./details/profiles')])
    return [text(cn.cnDetails), text(profiles.profileDetails), manual]
  },
  hk: async () => {
    const [extra, hk, valuation] = await Promise.all([import('./details/extra'), import('./details/hk'), import('./details/hkValuation')])
    // 2026-10-20 估值初稿覆盖层（scripts/review-hk-valuation-2026-10-20.py）：覆盖评级、结论、情景与口径，事实复核内容保留
    return [text(extra.extraDetails), manual, text(hk.hkDetails), text(valuation.hkValuationDetails)]
  },
  adr: async () => {
    const [extra, adr, sofi, valuation] = await Promise.all([import('./details/extra'), import('./details/adr'), import('./details/sofi'), import('./details/adrValuation')])
    // 2026-10-20 估值初稿覆盖层（scripts/review-adr-valuation-2026-10-20.py）；SOFI 保留完整研究，不在覆盖层内
    return [text(extra.extraDetails), manual, text(adr.adrDetails), text(sofi.sofiDetails), text(valuation.adrValuationDetails)]
  },
  ndx: async () => [text((await import('./details/ndx')).ndxDetails), manual],
}

/** 某市场的公司深度内容，key 为“市场:代码”；只含该市场的条目 */
export const loadCompanyDetails = async (market: Market): Promise<Details> => {
  const merged = mergeDetails(...await sources[market]())
  return Object.fromEntries(Object.entries(merged).filter(([key]) => key.startsWith(market + ':')))
}
