"""专题研究笔记覆盖层：emit.py 生成 src/data/futureTrendsSectorPicks.ts 时套在程序化结果上，重跑流水线会原样复现。
口径同 scripts/review-hk-valuation-2026-10-20.py 的 NOTE_OVERRIDES：
- 键为排序里的代码（与 catalog 一致）；同一代码出现在多个赛道时都套用。只对某一组生效时写成「代码@组」，
  组名为中国组的赛道 id（robot、semi…）或海外组的 us:赛道 id（us:robot、us:adas…），优先于不带组的键。
- scen：笔记的 (悲观, 基准, 乐观) 情景价，币种为 sym 对应的行情币种；赔率、上下行、距门槛按本次行情现价重算。
  scen=None 表示笔记不估值：只改评级与说明，不给买入价。
- zone：笔记写明的 2:1 研究门槛（=(基准+2×悲观)÷3，按笔记取整）。
- sym：用哪个行情算赔率（腾讯代码，如 hk00981；海外组用 Yahoo 代码）；缺省为程序化排序的主行情。
- alt：A 股不追价、只给 H 股门槛的公司（三花），sym 指 H 股，情景只对 H 股成立。
- reason：笔记给出的事实与评级理由，接在程序化说明后面；risk / level / pick 为逐字段覆盖。
- NEW：笔记新增、catalog 里没有（或没有代码）的公司，行情来自 EXTRA_SYMS。
新笔记出来时在这里改；评级只认笔记（docs/research/*.md 及同名 .verify.md），不要手改生成文件。"""

NOTE_DATE = '2026-12-06'
NOTES = {
    'robot': ('docs/research/intelligent-robots-2026-12-06.md', '智能机器人研究笔记'),
    'semi': ('docs/research/china-semiconductor-2026-12-06.md', '中国半导体研究笔记'),
    'biotech': ('docs/research/china-biotech-global-2026-12-06.md', '创新药研究笔记'),
    'adas': ('docs/research/autonomous-driving-2026-12-06.md', '智能驾驶研究笔记'),
}
TRIG = '价格到门槛后复评，见专题笔记验证日历'
CAP = '≤1.5%（笔记单只上限）'

NOTE_OVERRIDES = {
    # ---------------- 机器人（docs/research/intelligent-robots-2026-12-06.md 第 4 节、第 7 节） ----------------
    '300124': dict(note='robot', tier='高质量不追价', scen=(41.1, 56.6, 75.2), zone=46.3,
                   reason='经营现金流 −77%；专题笔记按 2027E 净利 62/64/68 亿 × 18/24/30× 得 41.1 / 56.6 / 75.2 元，门槛 ≤46.3 元。',
                   level=dict(cap='≤0.75%')),
    '601100': dict(note='robot', tier='不追价', scen=(52.5, 81.1, 110.4), zone=62.1,
                   reason='2026-09 起向美国头部人形客户交付丝杠（转引），机器人收入不到 1%；专题笔记情景 52.5 / 81.1 / 110.4 元，门槛 ≤62.1 元。',
                   level=dict(cap='≤0.5%')),
    '9880.HK': dict(note='robot', tier='高风险观察', scen=(27.6, 63.3, 128.9), zone=39.5,
                    reason='专题笔记按 2027E 营收 × 市销率 3/5/8× 给出 HK$27.6 / 63.3 / 128.9，未计净现金与后续配股。',
                   level=dict(cap='≤0.5%')),
    '002050': dict(note='robot', tier='不追价', sym='hk02050', alt='H 股 2050.HK', scen=(15.6, 22.7, 35.0), zone=18.0,
                   reason='特斯拉和三花都没有公开确认 Optimus 执行器供货，2026H1 机电执行器收入为零（转引，待核半年报）。专题笔记：A 股不追价；H 股按 2027E 净利 × 13/18/24× 得 HK$15.6 / 22.7 / 35.0，条件关注，门槛 ≤HK$18.0。',
                   risk='机器人执行器收入尚未出现（转引）；A 股 2026E PE 约 33×，H 股约 17×，同一家公司买 H 股更便宜。',
                   level=dict(cap='≤1.0%，H 股分 2 批', trigger='H 股到门槛，且执行器收入在定期报告中出现')),
    '601689': dict(note='robot', tier='不追价', scen=(28.8, 43.5, 66.2), zone=33.7,
                   reason='前三季度归母 −15%；专题笔记按 2027E 净利 25/27/30 亿 × 20/28/35× 得 28.8 / 43.5 / 66.2 元（乐观另加 100 亿元机器人期权），门槛 ≤33.7 元。'),
    '002472': dict(note='robot', tier='观察', scen=(25.4, 40.9, 56.5), zone=30.6,
                   reason='PE(TTM) 约 27×，现价约等于专题笔记基准（情景 25.4 / 40.9 / 56.5 元，2027E 净利 13.5/14.5/16 亿 × 16/24/30×），环动科技分拆上市已终止（转引），门槛 ≤30.6 元。'),
    '688836': dict(note='robot', tier='回避', scen=(111, 198, 356), zone=140,
                   reason='2026-08-19 科创板上市；12-04 PE(TTM) 约 512×，现价约为专题笔记乐观价（356 元）的 2 倍；情景 111 / 198 / 356 元，门槛 ≤140 元。'),
    '688017': dict(note='robot', tier='回避', scen=(76, 164, 306), zone=105,
                   reason='12-04 PE(TTM) 约 334×，毛利率降到 32.7%；专题笔记情景 76 / 164 / 306 元，门槛 ≤105 元。'),
    '2432.HK': dict(note='robot', tier='高风险观察', scen=(6.4, 13.3, 25.5), zone=8.7,
                    reason='专题笔记情景 HK$6.4 / 13.3 / 25.5，2:1 研究门槛 ≤HK$8.7。'),
    '002747': dict(note='robot', reason='H 股 2715.HK 已于 2026-03-09 上市；12-04 A 股 ¥27.70、H 股 HK$12.62，H 股约为 A 股的 39%（专题笔记未估值）。'),
    '003021': dict(note='robot', reason='H 股 2692.HK 已于 2026-03-09 上市；12-04 A 股 ¥88.93、H 股 HK$28.50，H 股约为 A 股的 27%（专题笔记未估值）。'),
    # 海外组
    '6954.T': dict(note='robot', tier='观察', scen=(3460, 5709, 8174), zone=4210,
                   reason='专题笔记按 FY3/28 净利 × 16/22/28× 得 ¥3,460 / 5,709 / 8,174（未计净现金），门槛 ≤¥4,210。'),
    '6506.T': dict(note='robot', tier='观察', scen=(2159, 3809, 5551), zone=2709,
                   reason='营业利润指引下调；专题笔记情景 ¥2,159 / 3,809 / 5,551，门槛 ≤¥2,709。'),
    '6324.T': dict(note='robot', tier='不追价', scen=(2218, 3802, 6337), zone=2746,
                   reason='人形订单约 ¥12 亿/季（北美客户）；专题笔记情景 ¥2,218 / 3,802 / 6,337，门槛 ≤¥2,746。'),
    'SYM': dict(note='robot', tier='观察', scen=(19.7, 31.4, 51.0), zone=23.6,
                reason='FY26 营收 28.0 亿美元（+25%），首个 GAAP 盈利年；专题笔记按 EV/S 3/5/8× 加现金得 US$19.7 / 31.4 / 51.0，门槛 ≤US$23.6。',
                   level=dict(cap='≤0.5%')),
    'TSLA@us:robot': dict(note='robot', tier='事件观察',
                 reason='专题笔记不估值：Optimus 收入为 0，2027 年底前没有对外收入，现价主要反映 Robotaxi 与 Optimus 的远期故事。'),
    'NVDA@us:robot': dict(note='robot', reason='专题笔记只作参考、不评级：机器人收入占比太低，股价由数据中心周期决定。'),
    'TER@us:robot': dict(note='robot', reason='专题笔记只作参考、不评级：UR / MiR 机器人只占收入约 8%。'),
    'ABBN.SW@us:robot': dict(note='robot', reason='ABB 机器人业务正在出售给软银（53.75 亿美元）；2026-11-04 中国安全审查禁止收购其中国业务，双方在研究分拆（转引，待核）。机器人业务已不应作为 ABB 的估值驱动。'),

    # ---------------- 半导体（docs/research/china-semiconductor-2026-12-06.md 第 4、5、7 节） ----------------
    '002371': dict(note='semi', tier='高质量不追价', scen=(273, 554, 802), zone=367,
                   reason='前三季度营收 314.7 亿（+15.3%）、归母 53.9 亿（+5.1%），Q3 营收仅 +1.3%；专题笔记 2027E EPS 14.57 元 × 25/38/50× 得 273 / 554 / 802 元，门槛 ≤367 元，且合同负债同比不转负。',
                   level=dict(cap='≤0.8%', trigger='≤367 元，且合同负债同比不转负')),
    '688012': dict(note='semi', tier='不追价', scen=(100, 193, 313), zone=131,
                   reason='前三季度归母 41.3 亿中约 19.4 亿为股权投资收益，扣非 16.2 亿；专题笔记用市销率 6/10/15× 得 100 / 193 / 313 元，门槛 ≤131 元。'),
    '688072': dict(note='semi', tier='不追价', scen=(122, 255, 428), zone=167,
                   reason='H1 归母 +1324% 主要来自公允价值收益，前三季度归母 24.3 亿中约 16 亿为公允价值收益；专题笔记按主业 2027E EPS 约 5.1 元得 122 / 255 / 428 元，现价高于乐观价，门槛 ≤167 元。',
                   level=dict(cap='0%，笔记列为不碰')),
    '688019': dict(note='semi', tier='高质量不追价', scen=(112, 234, 358), zone=153,
                   reason='前三季度营收 24.5 亿（+35.4%）、归母 13.7 亿（Q3 疑含非经常收益，待核）；专题笔记主业 EPS 口径 112 / 234 / 358 元，门槛 ≤153 元，且 2026 年报扣非归母 ≥8 亿元。',
                   level=dict(cap='≤0.5%', trigger='≤153 元，且 2026 年报扣非归母 ≥8 亿元')),
    '301269': dict(note='semi', tier='不追价', scen=(35, 70, 121), zone=47,
                   reason='前三季度营收 9.6 亿（+19.3%）、归母 0.27 亿；专题笔记市销率 12/22/35× 得 35 / 70 / 121 元，门槛 ≤47 元。',
                   level=dict(cap='0%，笔记列为不碰')),
    '688981 / 0981.HK': dict(note='semi', tier='条件关注', sym='hk00981', scen=(30.3, 63.2, 101.1), zone=41.3,
                             reason='评级只指 H 股（0981.HK）；A 股相对 H 股溢价约 199%，A 股回避。Q3 收入 31.9 亿美元、毛利率 29.9%、利用率 97.3%；N+3 已用于麒麟 9030，密度明显低于台积电、三星 5nm。专题笔记 H 股 PB 1.2/2.5/4.0× 得 HK$30.3 / 63.2 / 101.1，门槛 ≤HK$41.3 且 Q4 毛利率 ≥26%。',
                             level=dict(cap='≤1.0%，分 2 批', trigger='H 股 ≤HK$41.3，且 2027-02 公布的 Q4 毛利率 ≥26%、Q1 指引利用率 ≥90%')),
    '688120': dict(note='semi', tier='不追价', scen=(96, 180, 264), zone=124,
                   reason='前三季度归母 10.0 亿（+26.6%）；专题笔记 2027E EPS 4.00 元得 96 / 180 / 264 元，门槛 ≤124 元。',
                   level=dict(cap='≤0.3%')),
    '600584': dict(note='semi', tier='不追价', scen=(26, 49, 72), zone=34,
                   reason='前三季度营收 309.5 亿（+8%）、归母 16.2 亿（+69.6%）；专题笔记 2027E EPS 1.63 元得 26 / 49 / 72 元，门槛 ≤34 元。'),
    '688347 / 1347.HK': dict(note='semi', tier='观察', sym='hk01347', scen=(30, 60, 105), zone=40,
                             reason='评级只指 H 股（1347.HK）；A 股 PE 约 273×、相对 H 股溢价约 222%，A 股回避。Q3 收入 9.871 亿美元（含首季并表的华力微）、毛利率 24.6%、利用率 102.9%。专题笔记 H 股 PB 1.0/2.0/3.5× 得 HK$30 / 60 / 105，门槛 ≤HK$40。'),
    '688126': dict(note='semi', tier='不追价', scen=(9.1, 15.5, 25.2), zone=11.3,
                   reason='前三季度营收 36.4 亿（+37.7%）、归母 −7.28 亿；专题笔记 PB 1.5/2.5/4.0× 得 9.1 / 15.5 / 25.2 元，门槛 ≤11.3 元。',
                   level=dict(cap='0%，笔记列为不碰')),
    # ---------------- 创新药（docs/research/china-biotech-global-2026-12-06.md 第 4、5、7 节及 .verify.md） ----------------
    'ONC / 6160.HK / 688235': dict(note='biotech', tier='高质量不追价', sym='usONC', scen=(209, 384, 570), zone=267,
        reason='Q3 总营收 18.90 亿美元、GAAP 净利 3.85 亿美元（SEC 8-K 已核），泽布替尼美国单季约 10 亿美元；全年营收指引 69–70 亿美元。专题笔记按 2027E 每 ADS EPS $9.5 / $12.8 / $15 × 22 / 30 / 38 倍得每 ADS US$209 / 384 / 570，现价高于基准，门槛 ≤US$267（约 HK$161 / A 股 ¥154）；A 股相对 H 股溢价约 34%，不买 A 股。',
        risk='质量最好但价格在 52 周高点附近、高于基准；泽布替尼美国增速是估值主变量，2027 年营收指引低于 +15% 时基准下修约 15%；医保谈判与专利。',
        level=dict(cap='≤1.5%', trigger='ONC ≤US$267（H 股 ≤HK$161），更可能出现在 2027-02 Q4 财报后的回调')),
    '600276 / 1276.HK': dict(note='biotech', tier='观察', sym='hk01276', scen=(33, 53, 77.5), zone=39.6,
        reason='前三季度营收 244.1 亿元（+5.3%）、归母 69.2 亿元，Q3 营收 +20.6%；前三季度收到合作款 43.4 亿元（以 BMS 首付 6 亿美元为主），授权收入约占营收 11.4%。评级只看 H 股：专题笔记 2027E 净利 85 / 100 / 115 亿元 × 22 / 30 / 38 倍，H 股折合 HK$33 / 53 / 77.5，门槛 ≤HK$39.6；A 股相对 H 股溢价约 25%，A 股不成立。',
        risk='产品销售约 +2.5%，增长靠授权；净现金未核实；集采与医保谈判。',
        level=dict(cap='≤0.75%，分 2 批', trigger='只买 H 股：≤HK$39.6，且 2026 年报产品销售增速不低于 0%')),
    '1801.HK': dict(note='biotech', tier='观察', scen=(54, 92, 139), zone=66.7,
        reason='H1 总收入 86.2 亿元（+45%）、IFRS 净利 12.5 亿元，授权约占 5%；玛仕度肽已进 2026 年医保目录（2027-01-01 执行）。专题笔记按 2027E 营收 230 亿元 × PS 3.5 / 6 / 9 倍得 HK$54 / 92 / 139，门槛 ≤HK$66.7。',
        risk='2026E、2027E 营收为笔记推算，没有一致预期；医保降价换量要看 2027 年 Q1；净现金未核实。'),
    '9926.HK': dict(note='biotech', tier='事件观察', scen=(50, 95, 150), zone=65,
        reason='依沃西单抗 EGFR 突变肺癌上市申请被 FDA 拒绝（Summit 2026-11-15 披露，理由是总生存期无统计学显著改善）；11-30 全球 III 期 HARMONi-3 鳞癌队列 PFS HR 0.70。专题笔记粗估（非 rNPV）HK$50 / 95 / 150：悲观为拒信后低点附近，乐观为 52 周高点；门槛 ≤HK$65。',
        risk='H1 仍亏 4.24 亿元；FDA 要求统计学显著的 OS，以中国数据为主的申请被拒（「数据地域集中」是否为拒信理由未核实）；HARMONi-3 非鳞队列 2027 年上半年读出，结果不论好坏都要重估。',
        pick=dict(pe='亏损'), level=dict(cap='≤0.5%，彩票仓', trigger='非鳞队列读出前、股价 ≤HK$65 才考虑；读出后重估')),
    '6990.HK': dict(note='biotech', tier='不追价', scen=(220, 330, 550), zone=257,
        reason='H1 收入 9.78 亿元（产品 6.57 亿元）、盈利 3.88 亿元（含授权）；默沙东 sac-TMT 子宫内膜癌获 FDA 优先审评，PDUFA 2027-06-15。专题笔记按 2028E 营收 45 / 67 / 110 亿元 × 约 10 倍 PS 粗估 HK$220 / 330 / 550（未含分成费 rNPV），门槛 ≤HK$257。',
        risk='约 40 倍 2026 年销售额；PDUFA 拒信会让中国 ADC 出海逻辑受重创，股价回到悲观情景。'),
    'LEGN': dict(note='biotech', tier='条件关注', sym='usLEGN', scen=(13.1, 25.5, 41), zone=17.2,
        reason='Carvykti Q3 净销售约 7.10 亿美元（美国 4.72 亿、同比 +19%，SEC 6-K 已核）；前三季度净利约 3,060 万美元，Q3 单季 GAAP 净利 5,170 万美元未核实。专题笔记 2027E 营收 14 / 16.5 / 18 亿美元 × EV/S 1.2 / 2.5 / 4 倍加净现金得 US$13.1 / 25.5 / 41，门槛 ≤US$17.2。',
        risk='美国销售「环比持平」是笔记说法，未核实；两个条件都满足才买：价格 ≤US$17.2，且 2027-02 Q4 显示 Carvykti 美国销售环比回升。',
        level=dict(cap='≤0.75%，分 2 批', trigger='≤US$17.2，且 Q4 Carvykti 美国销售环比回升', invalid='Carvykti 美国销售连续两季环比下降')),
    '3692.HK': dict(note='biotech', tier='观察', scen=(21.3, 35.3, 51), zone=26.0,
        reason='H1 盈利 42.6 亿元（营收 +11.7%）；10-19 与罗氏签 ADC 合作（首付 4 亿美元，未核实），Q4 利润会有一次性跳升。专题笔记 2027E 净利 55 / 65 / 75 亿元 × 20 / 28 / 35 倍得 HK$21.3 / 35.3 / 51，门槛 ≤HK$26.0。',
        risk='授权收入未单列、净现金未核实；Q4 一次性授权收入不能当持续利润；仿制药集采。'),
    '2269.HK': dict(note='biotech', tier='事件观察', scen=(17.2, 40.8, 60), zone=25.1,
        reason='BIOSECURE 已于 2025-12-18 成为法律，OMB 首批「受关注生物技术公司」名单须在 2026-12-18 前公布。专题笔记 2027E 净利 50 / 65 / 75 亿元 × 12 / 22 / 28 倍得 HK$17.2 / 40.8 / 60（悲观假设被列入名单），门槛 ≤HK$25.1；名单公布前不动。',
        risk='OMB 名单（12-18）是单一最大政策节点；FAR 修订与存量合同宽限期的具体日期未核实。',
        level=dict(cap='0%，12-18 名单公布前不动', trigger='2026-12-18 OMB 名单公布后再按情景复评')),
    'HCM / 0013.HK': dict(note='biotech', tier='观察', sym='usHCM', scen=(11.0, 15.5, 20.3), zone=12.5,
        reason='H1 净利 1,590 万美元；归母 −96% 是相对 2025 年 H1 出售上海和黄药业的一次性收益而言，不是主业崩塌。现金约 13.7 亿美元（转引）托底，EV/S 约 2.2×。专题笔记 EV/S 1.2 / 2.5 / 4 倍加净现金得每 ADS US$11.0 / 15.5 / 20.3，门槛 ≤US$12.5（约 HK$19.6）。',
        risk='H1 营收持平，增长弱；现金托底但没有增长催化。'),
    '688506': dict(note='biotech', tier='事件观察', scen=None,
        reason='6 月国内获批鼻咽癌，iza-bren 获 FDA 突破性疗法；美国 BLA 未提交，III 期以中国为主。专题笔记不估值：A 股约 1,094 亿元市值押单一资产。',
        level=dict(buy='不设买入价（专题笔记不估值）', gap='—', stop='—', takeProfit='—', cap='0%，等触发',
                   trigger='含非中国患者的全球 III 期数据，或美国 BLA 提交后再评估')),
    '1093.HK': dict(note='biotech', tier='观察', scen=(5.7, 9.2, 12.8), zone=6.9,
        reason='H1 利润 60.9 亿元含阿斯利康首付款约 57 亿元（转引）。专题笔记按核心净利 33 / 40 / 48 亿元 × 11 / 15 / 18 倍，加净现金和 BD 管线 0 / 100 / 200 亿元，得 HK$5.7 / 9.2 / 12.8，门槛 ≤HK$6.9；净现金约 200 亿元未核实。',
        risk='利润跳升依赖授权一次性收入：2026E EPS 因此偏高，不能当持续利润乘 PE；仿制药集采。站内港股估值覆盖层已同步为观察。',
        level=dict(cap='≤0.5%', trigger='≤HK$6.9，且年报披露的净现金 ≥150 亿元')),

    # ---------------- 智能驾驶海外组（docs/research/autonomous-driving-2026-12-06.md） ----------------
    'TSLA@us:adas': dict(note='adas', tier='不追价', scen=(120, 210, 520), zone=150,
        reason='Q3 GAAP 净利 7.87 亿美元、营业利润 7.18 亿美元（−56%），Q3 FCF +15 亿美元；分部粗算：核心汽车、储能、服务约 $70/股，FSD/Robotaxi 按 2030 年 EBIT 假设折回，得 US$120 / 210 / 520，现价接近乐观情景（Robotaxi 全面成功），门槛 ≤US$150。'),
    'MBLY': dict(note='adas', tier='条件关注', scen=(3.8, 5.6, 8.5), zone=4.4,
        reason='全年营收指引 19.95–20.20 亿美元（+5–7%），H1 2026 计提 37.88 亿美元商誉减值（具体季度未披露），前三季度经营现金流 +3.03 亿美元、现金及有价证券约 15 亿美元；专题笔记按 EV/S 0.8/1.5/2.5× 加现金得 US$3.8 / 5.6 / 8.5，门槛 ≤US$4.4。',
        risk='GAAP 亏损（全年 GAAP 营业亏损约 −41 亿美元为笔记作者估算，非公司指引）；调整后营业利润约一半来自以色列研发补贴，SBC 未扣；被中国与英伟达方案替代的风险仍在。',
        level=dict(cap='≤0.75%', trigger='价格到门槛，且 2027 年营收指引不低于 2026 年')),
}

# 笔记新增、catalog 里没有代码的公司：按赛道追加；price 由 sym 的行情生成，其余字段为笔记内容
NEW = {
    'robot': [dict(
        sym='hk02590', note='robot', tier='条件关注', scen=(3.4, 8.4, 13.7), zone=5.1,
        pick=dict(name='极智嘉', code='2590.HK', moat='中', growth='中',
                  note='2025-07-09 港交所上市（发行价 HK$16.80），股本约 12.9 亿股；2026E 营收约 39 亿元（+25%，粗推），市销率约 1.7×。专题笔记按营收 × 1/2/3× 得 HK$3.4 / 8.4 / 13.7（不计现金），门槛 ≤HK$5.1。',
                  risk='法定口径小亏，H1 经营现金流为负；约 25 亿元净现金未核实，计入后情景为 HK$5.6 / 10.6 / 15.9。',
                  barrier='仓储物流机器人（货到人）规模化交付与软件调度', space='海外仓储自动化订单',
                  pe='亏损（法定口径小亏）', peg='不适用（亏损或利润负增长）', growthRate='2026E 营收约 +25%（粗推）'),
        level=dict(risk='高', buy='≤HK$5.1（专题笔记 2:1 研究门槛 =(基准+2×悲观)÷3，不计现金），分批', cap='≤0.5%',
                   trigger='价格到门槛且净现金在年报中核实', invalid='订单增速转负或经营现金流连续两期为负'))],
    'semi': [dict(
        sym='sh688825', note='semi', tier='不追价', scen=(15, 29.8, 51.1), zone=19.9,
        pick=dict(name='长鑫科技', code='688825', moat='高', growth='高',
                  note='2026-07-27 科创板上市（发行价 8.66 元），12-04 市值约 2.67 万亿元；前三季度归母 1,320 亿元，Q3 毛利率 89.5%。专题笔记按存储顶峰盈利倍数：2027E EPS 3.0 × 5 / 4.255 × 7 / 4.255 × 12 得 15 / 29.8 / 51.1 元，门槛 ≤19.9 元。',
                  risk='利润来自 DRAM 涨价，不是国产化本身；TrendForce 基准情形 2028 年一季度起全面下跌，悲观情形 2027 年四季度就开始下跌。',
                  barrier='国内唯一规模化 DRAM 厂', space='DRAM 国产替代与 AI 服务器内存',
                  pe='2026E 14.9×', peg='不适用（周期顶部盈利）', growthRate='Q3 营收 +613%（同比）'),
        level=dict(risk='高', buy='≤19.9 元（专题笔记 2:1 研究门槛 =(基准+2×悲观)÷3），不追价', cap='0%，等触发',
                   trigger='DRAM 合约价走势与 2027-07-27 解禁后复评', invalid='DRAM 合约价在 2027 年中以前转跌'))],
}

# 覆盖层需要、catalog 里没有的行情代码（build_cos.py 写进 syms.txt）
def find(code, group):
    """同一代码先找本组专用的「代码@组」，再找通用的键。返回 (键, 覆盖)。"""
    for k in (f'{code}@{group}', code):
        if k in NOTE_OVERRIDES: return k, NOTE_OVERRIDES[k]
    return None, None


EXTRA_SYMS = sorted({o['sym'] for o in NOTE_OVERRIDES.values() if o.get('sym', '')[:2] in ('sh', 'sz', 'hk', 'us')}
                    | {n['sym'] for l in NEW.values() for n in l})

# 评级排序：前五档为程序化评级，其余为笔记用词，插在语义相近的位置
TIER_ORDER = ['条件关注', '等回调', '高质量不追价', '观察', '高风险观察', '事件观察', '不追价', '回避追高', '回避', '证据不足']
GROWTH_ORDER = {'高': 0, '中': 1, '低': 2, '待核': 3}

CUR_PREFIX = {'CNY': '', 'HKD': 'HK$', 'USD': 'US$', 'JPY': '¥', 'CHF': 'CHF ', 'EUR': '€'}


def fmt(cur, v):
    """笔记价位按笔记精度显示：日元千分位取整，其余去掉多余的 0。"""
    if cur == 'JPY': return f'¥{v:,.0f}'
    s = f'{v:g}'
    return f'{s} 元' if cur == 'CNY' else f'{CUR_PREFIX.get(cur, cur + " ")}{s}'


def pct(x):
    return f'{x:+.0%}'


def gap_str(zone, P):
    g = zone / P - 1
    return '现价附近' if abs(g) < 0.03 else pct(g)


def note_tag(key, price_date):
    path, name = NOTES[key]
    return f'（{NOTE_DATE} {name}，价格 {price_date[5:]}）'


def apply(pick, level, ov, P, cur, price_date):
    """把一条覆盖套到程序化结果上（就地修改）。P 为 ov['sym'] 对应的现价，cur 为其币种。"""
    tag = note_tag(ov['note'], price_date)
    pick['note'] = (pick['note'] + ' ' if pick.get('note') else '') + ov['reason'].rstrip('。') + tag + '。'
    if ov.get('tier'): pick['tier'] = ov['tier']
    if ov.get('risk'): pick['risk'] = ov['risk']
    scen = ov.get('scen')
    if scen and P:
        bear, base, bull = scen
        pre = 'H 股 ' if ov.get('alt') else ''
        if base <= P:
            pick['upDown'] = f'{pre}基准<现价（专题笔记基准 {fmt(cur, base)}，{pct(base / P - 1)}）'; pick['ratio'] = '不成立'
        elif P <= bear:
            pick['upDown'] = f'{pre}现价低于专题笔记悲观价 {fmt(cur, bear)}'; pick['ratio'] = '不适用'
        else:
            pick['upDown'] = f'{pre}{base / P - 1:+.0%} / −{1 - bear / P:.0%}'; pick['ratio'] = f'{(base - P) / (P - bear):.2f}:1'
        pick['winRate'] = '—'; pick['expected'] = '—'
        zone = ov['zone']
        if ov.get('alt'):
            level.update(buy=f"A 股不设买入价（不追价）；{ov['alt']} ≤{fmt(cur, zone)}（专题笔记 2:1 研究门槛）", gap=f'H 股 {gap_str(zone, P)}',
                         stop='—', takeProfit=f'H 股 {fmt(cur, base)}（专题笔记基准价）', trigger=TRIG)
        else:
            level.update(buy=f'≤{fmt(cur, zone)}（专题笔记 2:1 研究门槛 =(基准+2×悲观)÷3），分批', gap=gap_str(zone, P), stop='—',
                         takeProfit=f'{fmt(cur, base)}（专题笔记基准价）', trigger=TRIG)
        # 仓位上限用笔记的单只上限（四份笔记均为卫星仓单只 ≤1.5%，个别公司在 level 里另写）；笔记评级为回避的不设仓位
        level['cap'] = '0%，等触发' if pick['tier'] == '回避' else CAP
    elif 'scen' in ov and scen is None:
        pick.update(upDown='—', ratio='不估值', winRate='—', expected='—')
    pick.update(ov.get('pick') or {})
    level.update(ov.get('level') or {})


def sort_picks(picks):
    picks.sort(key=lambda p: (TIER_ORDER.index(p['tier']), GROWTH_ORDER[p['growth']], GROWTH_ORDER[p['moat']]))
