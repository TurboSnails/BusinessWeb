# 精准肿瘤 / 个体化抗癌产业链研究（2026-12-05）

> 2026-12-31 回填，不改原结论和评级。定制抗癌疫苗上市申请，美国药监局 12-22 已受理，2027-06-28 前决定。H.R. 2290 在 12-29 签署，第 203 条把检验费按 PAMA 降价推迟：2027 年不降，每年最多 15% 的降幅从 2028 年起。结果页见题材页催化剂。

- 价格：2026-12-04 美股收盘（Yahoo / yfinance 1.8.0，2026-12-05 抓取）。原始数据：`public/research/precision-oncology-2026-12-05/yfinance-2026-12-05.json`
- 财务：截至 2026-09-30 单季；指引与事件来自公司 8-K / 10-Q 和行业媒体，未逐份核读原件的标「待核」
- 主题页：产业格局「精准肿瘤」页签（`/industry-landscape?tab=onco`，数据 `public/industry/precision-oncology.json`），含中国市场章节
- 公司库：本轮新增 9 家美股研究页（`src/data/companyCore.ts` 的 `oncologyCompanies` + `src/data/details/health.ts`），站内路径 `/research-notes/us/<代码>`
- 起因：用户与 Codex 的讨论（德鲁肯米勒重仓 NTRA → 个性化抗癌产业链）。本文核对了其中的数字，并纠正几处事实；同日经五方圆桌复核（第 7 节），第 4、5 节为复核后的版本
- 性质：研究笔记，情景价是研究假设，不是目标价，不构成投资建议

## 1. 对 Codex 结论的核对

| Codex 说法 | 核对结果 |
| --- | --- |
| NTRA 2022–2025 营收 8.20 / 10.83 / 16.97 / 23.06 亿 | 与供应商年报数据一致 |
| 2026 指引中值 30.2 亿，Q4 隐含 +14.4–19.0% | 一致：指引 $30.05–30.35 亿，前三季合计 $22.44 亿 |
| 剔除以前期间补记后 Q3 有机增速约 42% | 是推算值，公司未披露：($794.0M − $32.3M) ÷ ($592.2M − $55.1M) ≈ 41.8%。补记 Q2 $52.3M、Q3 $32.3M、2025Q3 $55.1M 见 8-K 脚注；2025Q4 补记金额未披露 |
| Moderna/默沙东三期结果 2026 年 10 月公布 | 有误：INTerpath-001 顶线结果 2026-08-19 公布（RFS、DMFS 均达到终点） |
| Tempus 与 Moderna/默沙东 10 月 7 日达成合作 | 日期未核实：Q3 财报（11-02）披露了这项合作，媒体 8 月已报道 Tempus 被选为测序伙伴 |
| 2029 年 60 亿目标「12 月 3 日再次确认」 | 目标首次在 Q3 财报（11 月初）提出，之后在会议上重申；没有找到 12/3 的投资者日 |
| Signatera CDx 2026-05-15 获 FDA 批准 | 正确（Tecentriq 膀胱癌术后，首个获批作伴随诊断的血液 MRD 检测） |
| Personalis 收购 12-01 完成 | 正确（付现约 $6 亿 + 约 $9 亿股票） |
| BioNTech 个体化疫苗项目失败 | 正确：2026-08-28 终止结直肠癌二期（总生存不利），胰腺癌试验继续 |
| 遗漏 | NTRA 的 SBC 约占营收 14%，TTM FCF 仅约 $0.3 亿；11-06 财报后因 CEO 交接与费用指引上调约 $1.1 亿，单日跌 14%；对 Guardant 虚假广告判决 $2.925 亿仍在上诉 |
| 遗漏 | 雅培 2026-03 完成收购 Exact Sciences（含 Oncodetect MRD），MRD 赛道已有大药械公司进入 |
| 遗漏 | CAI 的 Q3 经营现金流为 −$22M、FCF −$40M。「连续六个季度调整后 EBITDA 为正」不等于现金流为正 |

德鲁肯米勒：Duquesne 2026Q3 13F 原件（2026-11-16 提交）显示持有 NTRA 3,160,666 股、市值 $13.06 亿、占申报组合 29.2%，较 Q2 减持 25,640 股（−0.8%）。季末隐含价格约 $413，现价 $306.53，季末以来下跌约 25%。13F 滞后 45 天，也不含空头和宏观头寸，四季度有没有卖出要等 2027 年 2 月中旬的下一份 13F。他是宏观交易者，进出很快，持仓只能当作研究线索，不能当买入理由。

## 2. 产业链：价值在哪里、谁拿得到

个体化抗癌不是一个行业，而是一条按患者走的流程。每个环节的收费方式不同，风险也不同：

| 环节 | 解决什么 | 每位患者收入量级 | 代表公司 | 主要风险 |
| --- | --- | --- | --- | --- |
| 上游测序与工具 | 仪器、试剂、合成 | 间接（按样本耗材） | ILMN、PACB、TMO、DHR（Aldevron 质粒/mRNA 原料）、TWST | 科研预算、罗氏 SBX 等新平台竞争 |
| 组织 / 液体全谱分析（用药选择） | 有哪些突变，适合什么药 | 一次 $3,000–5,000 | TEM、CAI、GH（Guardant360）、罗氏 Foundation Medicine、NEO | 价格竞争、报销 |
| MRD / 复发监测 | 有没有残留，有没有复发，药有没有效 | 每次约 $1,000–1,300，一年多次，持续多年 | NTRA（龙头）、GH Reveal、TEM（Personalis）、ABT（Exact Oncodetect）、NEO RaDaR、ADPT clonoSEQ（血液）、BLLN、CAI、VCYT | 进入者扎堆、Medicare 定价、证据要求 |
| 早筛 | 健康人群有没有癌 | 每次 $500–1,000，年度或定期 | GH Shield、ABT（Cologuard）、GRAL Galleri、NTRA | 指南、支付、FDA |
| 数据与 AI | 临床-基因组数据授权给药企 | 按合同 | TEM、CAI、罗氏 Flatiron、RXRX / SDGR（AI 制药） | 收入波动、大客户集中 |
| 个体化疗法 | 为单个患者设计、制造药物 | $10 万以上 / 疗程 | MRNA + MRK（intismeran）、BNTX + 基因泰克（autogene cevumeran）、IOVA（Amtagvi TIL）、CAR-T（GILD、BMY 等） | 临床成败、制造成本、支付 |

三个判断：

1. **单位价值最大的在药，最稳的在监测。** 一个疗程的药是检测费的几十倍，但要承担临床风险；MRD 是唯一「同一位患者反复付费、持续多年」的环节，所以 NTRA 的商业模式最好。
2. **「AI 定制抗癌药」对检测公司是小增量。** intismeran 用于术后 IIB–IV 期黑色素瘤：美国约 2–2.5 万合格患者/年 × 30–50% 渗透 × $2–4k ≈ 测序 0.15–0.5 亿美元/年（圆桌修正，原估 1–3 亿偏高，那要等 2028 年后 NSCLC 等适应症获批）；疗效监测约 0.3–0.9 亿美元/年，不到 NTRA 2029 年目标的 2%。上市申请预计 2026 年底提交，批准可能在 2027 年。Tempus 拿到的是一个小切片，Natera 要等疗效监测成为标准流程才有增量。2029 年以前，这些公司的估值仍由 MRD 渗透率、早筛和数据授权决定，不由定制药决定。
3. **MRD 正在从一家独大走向拥挤。** 2026 年已有雅培、Tempus（收购 Personalis）、Guardant、NeoGenomics、BillionToOne（12/15 上市）、Caris 进场。NTRA 的护城河是证据积累、Medicare 覆盖和伴随诊断，短期稳固；长期价格会受竞争压力。

## 3. 怎么研究这类公司（四道检查）

1. **证据**：有没有改变治疗决策的随机或前瞻研究？FDA 批准的伴随诊断最硬（Signatera CDx）。
2. **支付**：Medicare 覆盖哪些癌种和场景？ASP 是升还是降？Signatera 实收 ASP 约 $1,290，还在升，靠的是未付费比例下降；管理层称 2029 年目标不需要高于 $1,450，2028 年后合同单价倾向持平或下降。Shield 商保之后会降。
3. **重复量**：检测量增速、单患者年检测次数、营收是否靠以前期间补记撑起来。
4. **现金与稀释**：GAAP 而非调整后口径，SBC 算作真实成本，看 FCF、可转债和收购付现。

估值方法：亏损检测公司不能用 PE。本文用「2028E 营收 × 2027 年底 EV/S ± 净现金 ÷ 2027 年底稀释股本」，并用 EV/EBITDA 或 NOPAT 交叉验证。Base 倍数按增速和毛利率给：20% 以上增速、65–70% 毛利率的约 8–9×；Bear 倍数参考 2022 年行业低谷（3–5×）。

## 4. 估值与评级（价格 2026-12-04，已按圆桌复核修订）

| 代码 | 环节 | 市值 | 2026E 营收（增速） | EV/S 2027E | GAAP 盈利 / FCF | Bear / Base / Bull | 赔率 | 2:1 研究门槛 | 评级 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| NTRA | MRD 龙头 | $445 亿 | $30.2 亿（+31%） | 11.8× | 亏损 / 约 0 | 115 / 211 / 331（原 152 / 277 / 403） | 不适用（现价约为 Bull 的 93%） | ≤$147（原 $194） | 高质量不追价 |
| TEM | 检测 + 数据 | $126 亿（已含新发股） | $16.0 亿（+25%） | 约 7× | 亏损 / 约 0 | 27 / 57 / 103（原 34 / 69 / 108） | 不适用 | ≤$37（原 $46） | 观察 |
| GH | 液体活检 + 早筛 | $222 亿 | $13.7 亿（+39%） | 12.6× | 亏损 / −$2.1 亿 | 46 / 94 / 187（原 59 / 129 / 199） | 不适用 | ≤$62（原 $83） | 不追价 |
| CAI | 组织全谱 + 数据 | $51 亿 | $10.5 亿（+29%） | 3.8× | 2026 年接近盈亏平衡 / Q3 为负 | 12.0 / 23.9 / 36.3 | 1.08:1 | ≤$16.0 且 Q4 经营现金流回正 | 条件关注 |
| BLLN | 产前 + 肿瘤挑战者 | $50 亿 | $4.6 亿（+52%） | 7.9× | 盈利 / 正 | 59 / 111 / 172 | 0.15:1 | ≤$77 | 观察 |
| VCYT | 盈利型分子诊断 | $24 亿 | $5.9 亿（+14%） | EV/股东 FCF 约 18–20× | 盈利 / 扣 SBC 约 $1.0–1.2 亿 | 18.7 / 30.4 / 41.6（原 22.3 / 38.2 / 52.8） | 约 0.02:1 | ≤$22.6（原 $27.6） | 观察（原条件关注） |
| ADPT | 血液 MRD | $50 亿 | $3.1 亿（+11%） | 约 14× | 约盈亏平衡 | 10.8 / 23.3 / 38.6 | 不适用 | ≤$15 | 不追价 |
| GRAL | 多癌早筛 | $49 亿 | $1.7 亿 | — | 深度亏损 | 二元事件 | — | — | 事件观察（不估值） |
| IOVA | 个体化 TIL 疗法 | $33 亿 | $4.2 亿（+59%） | 约 5× | 亏损收窄 | 2.7 / 6.7 / 11.7 | 不适用 | ≤$4 | 高风险观察 |

已在公司库、本轮没有重估的：MRNA（现价 $253，市值约 $1,025 亿，旧页 Base $77，评级高风险观察）、ILMN（现价 $210.75，旧页 Base $234 / Bear $147，赔率约 0.36:1）、MRK、ABT、DHR、TMO、DGX、LH。BNTX（ADR，市值约 $243 亿，现金约 €137 亿 ≈ $159 亿，约占市值 65%）和罗氏 RHHBY 未入库。

修订依据（详见第 7 节）：

- 倍数统一换算成「每单位长期 NOPAT 的倍数」（EV/S ÷ 长期营业利润率 × 0.79）后，原表对 NTRA、TEM、GH 偏松。诊断行业 GAAP 营业利润率的顶尖水平约 25%（Quest 约 14%、Labcorp 约 11%），雅培收购 Exact 约 7.2× 销售额且含控制权溢价。
- NTRA：Base 改用 7×，与 NOPAT 法约 $214、逆向 DCF 约 $187、Exact 收购倍数约 $180 交叉一致。逆向 DCF 显示现价要求 2030 年营收约 $83–90 亿且利润率 25%，超过公司 2029 年 $60 亿的路径。
- TEM：分部估值（数据约 30% × 9× + 检测约 70% × 3.5×）约 5.2×。股本按 SEC 原件核定为约 2.00 亿（A 类 1.774 亿 + B 类 0.050 亿 + 收购新发约 0.175 亿），2027 年底约 2.07 亿；净债务约 $12.4 亿。
- VCYT：TTM FCF 含补记收入、未扣 SBC，改按股东自由现金流估值后已不便宜。
- CAI：两套方法结论一致（估值分析师 12.2 / 23.4 / 35.2，R 1.05），保留原情景，但 TTM 盈利含 2025Q4 以前年度超额回款，建仓加现金流条件。

## 5. 如果是我，怎么投（圆桌复核后）

结论：**这是一个好赛道，但现价没有一家达到 2:1。** CAI 是唯一 Bear < 现价 < Base 的，其余龙头的现价都高于 Base。现在适合建观察清单、等价格，不适合建仓。

按用户的约束（最大回撤 25%、5 年以上、目标跑赢大盘且回撤更小、默认不加杠杆）。这组股票 52 周回撤都在 54–61%，而且同涨同跌，压力跌幅按 70% 算：

1. **仓位上限**：整个主题 ≤5% 总资产，最多吃掉约 3.5 个百分点的回撤；单票 ≤1.5%（原写 5–8% 和 2–3%，圆桌认为偏松）。
2. **稳健层**：优先罗氏 RHHBY。它是全链条最正宗的大盘股：Foundation Medicine 组织谱、Flatiron 数据、SBX 测序、与 BNTX 合作的个体化疫苗、Tecentriq 绑定 Signatera CDx。其次是 MRK（intismeran 50% + Keytruda，Keytruda 2028 年专利到期是对冲点）。ABT 只作诊断渠道代理，因为 Exact 占比低于约 10%。DHR 移出：Aldevron 占比太小，不算代理。RHHBY 不在公司库，买前需另做研究。
3. **弹性层**：
   - CAI：≤$16，且 2027-02 Q4 财报显示经营现金流回正，两个条件都满足才分 3 批买。
   - 等价格：NTRA ≤$147、TEM ≤$37、GH ≤$62、BLLN ≤$77、VCYT ≤$22.6。
   - 不碰或只当彩票：GRAL（FDA 二元事件）、IOVA、MRNA（价格远高于风险调整价值）。不做 MRNA 空 / BNTX 多的配对：用户默认不加杠杆，做空 MRNA 风险没有上限。
4. **排序**：现价性价比 CAI（有条件）> 其余都在等价格；生意质量 NTRA > GH > TEM > CAI。TEM 适合作为持续跟踪对象（Codex 的观点），但现价高于 Base。
5. **复评时点**：2027 年 2 月下旬 Q4 财报季后统一重算。

## 6. 证伪与验证日历

| 时间 | 事件 | 看什么 |
| --- | --- | --- |
| 2026-12-15 | BillionToOne Northstar Clear MRD 上市 | MRD 竞争加剧的第一批信号 |
| 2026 年底 | intismeran 上市申请是否提交；RESULTS Act 能否通过 | 后者决定 2027-01-01 起 PAMA 对约 775 项检测降价 15% 是否落地（ADLT 是否波及待核） |
| 2027 年 1–3 月 | NCCN 结直肠癌指南新版 | 是否推荐用 ctDNA 指导辅助治疗；一旦升级，龙头受益最多，是对本页 NTRA 偏空结论的最大反证 |
| 待公告 | GRAIL Galleri PMA 结论 | MCED 能否进入医保路径 |
| 待公告 | intismeran 上市申请与 FDA 时间表 | TEM 测序、NTRA 监测增量何时出现 |
| 2027-02 中旬 | Duquesne 2026Q4 13F | 只当参考 |
| 2027-02 下旬 | NTRA / TEM / GH / CAI Q4 财报与 2027 指引 | NTRA：Signatera 量与 ASP、费用率；TEM：首次含 Personalis 的指引；CAI：经营现金流是否回正 |
| 待公告 | Ninth Circuit 对 Guardant v. Natera 的判决 | 赔偿与禁令范围 |

整体失效条件：Medicare 下调 MRD 价格或收紧覆盖；MRD 检测量增速跌破 25%；行业出现以价换量的价格战（某家主动降价 20% 以上）。

## 7. 圆桌复核纪要（2026-12-05）

参与者各自独立出意见，共用同一价格锚点与数据文件；裁决按证据，不按票数。

| 参与者 | 立场 | 主要贡献 |
| --- | --- | --- |
| 事实核查员 | — | 回到 SEC 原件核实：Duquesne 13F 持股数；NTRA 补记金额与「42%」的推算来源；TEM 收购付现 $6 亿、新借款 $5 亿、换股比 0.2445；CAI 2025Q4 含以前年度超额回款；BLLN 补记是 $7.6M 不是 $76M；NTRA 单日跌幅 14% |
| 产业策略师 | 赛道长期偏多、现价观望；TEM 观望偏空；CAI 有条件偏多 | 个体化疫苗测序增量下修到 0.15–0.5 亿美元/年；MolDX 对跟随者门槛不高；NCCN 尚未推荐；稳健层改为 RHHBY + MRK；补充 Quest Haystack、Myriad、PAMA、MCED 医保法案 |
| 估值分析师 | 四家中只有 CAI 能算赔率 | 逆向 DCF；倍数统一换算后指出 NTRA/TEM/GH 偏松；NTRA Base 以 NOPAT 法为准；仓位改为主题 ≤5%、单票 ≤1.5% |
| 逆向投资人 | CAI 观望、VCYT 偏空到观望、NTRA 观望 | VCYT 的 FCF 含补记且未扣 SBC，属于价值陷阱风险；CAI「盈利」标签误导；NTRA 门槛不应因故事下调；否决 MRNA/BNTX 配对 |
| Codex（原报告作者） | 保留 TEM 为首选跟踪对象，撤回原 45/25/20/10 仓位 | 承认日期错误与遗漏；认为数据授权毛利约 72%、可重复授权，合并营收统一乘倍数会低估；同意 25% 回撤约束足以否决原权重；它自报的 NTRA $211.90、CAI $20.49 与数据文件不符，以收盘价 $306.53、$17.71 为准 |

主要分歧与裁决：

| 争议 | 双方证据 | 裁决 | 能消除分歧的变量 |
| --- | --- | --- | --- |
| TEM 股本 | 估值分析师：约 2.22 亿；事实核查员：Yahoo 已含新发股 | 10-Q 封面（10/29 A 类 1.774 亿 + B 类 0.050 亿）+ 新发约 0.175 亿 ≈ 2.00 亿，与 Yahoo 市值 ÷ 股价一致；估值分析师重复计入 | Q4 10-K 股本 |
| TEM 倍数 | Codex：数据业务应单独给高倍数；估值分析师：5× | 采用分部估值约 5.2×，吸收 Codex 的论点，但检测部分只给 3.5× | 数据授权续约率与回款（2027-02） |
| NTRA Base | 原笔记 EV/S 9× $277；NOPAT 法 $214；DCF $187 | 以 NOPAT 法为准，用 7×（$211）；9× 隐含 30% 以上利润率，缺乏行业先例 | NCCN 是否升级；Q4 费用指引 |
| VCYT 是否便宜 | 原笔记 EV/FCF 13×；逆向投资人：扣 SBC 与补记后约 25–30× | 取股东 FCF $1.0–1.2 亿、约 18–20×，评级降为观察 | Decipher 量是否达到下调后区间 |
| 稳健层 | 原笔记 ABT/DHR/MRK；产业策略师：RHHBY 最正宗 | 采纳 RHHBY + MRK，ABT 降为渠道代理，DHR 移出 | — |

## 来源

- Duquesne 2026Q3 13F 信息表：https://www.sec.gov/Archives/edgar/data/1536411/000153641126000011/form13f_20260930.xml
- Tempus 2026Q3 10-Q（股本封面）：https://www.sec.gov/Archives/edgar/data/1717115/000119312526442624/tem-20260930.htm
- Tempus 收购完成 8-K（换股比、贷款）：https://www.sec.gov/Archives/edgar/data/1717115/000119312526483808/d165481d8k.htm
- Caris 2025Q4 8-K：https://www.sec.gov/Archives/edgar/data/2019410/000201941026000011/cai_ex99-1.htm
- BillionToOne 2026Q3 10-Q：https://www.sec.gov/Archives/edgar/data/2070849/000207084926000082/blln-20260930.htm
- 罗氏 SBX：https://www.roche.com/media/releases/med-cor-2026-06-29
- Personalis 第 4 项 Medicare 覆盖：https://www.businesswire.com/news/home/20260520448802/en/
- NCCN 与 ctDNA（ACS Brief 2026-09-15）：https://www.facs.org/for-medical-professionals/news-publications/news-and-articles/acs-brief/september-15-2026-issue/ctdna-predicts-colon-cancer-recurrence-but-treatment-questions-remain/
- PAMA 降价：https://www.medtechdive.com/news/labcorp-quest-urge-results-act-passage-as-lab-payment-cuts-loom/873315/
- MCED 医保法案：https://preventcancer.org/news/prevent-cancer-foundation-celebrates-landmark-passage-of-mced-screening-coverage-act/

- Natera Q3 2026 8-K：https://www.sec.gov/Archives/edgar/data/0001604821/000160482126000032/ntra-20260930xex991.htm
- Natera 10-Q（诉讼）：https://www.sec.gov/Archives/edgar/data/0001604821/000162828026071145/ntra-20260930.htm
- Signatera CDx 获批：https://www.genomeweb.com/cancer/fda-approves-mrd-guided-use-genentechs-tecentriq-bladder-cancer-natera-signatera-cdx
- Natera 财报后下跌：https://www.tikr.com/blog/natera-sinks-14-as-ceo-steve-chapman-steps-down-despite-q3-beat-an-excellent-time-to-transition
- 2029 目标：https://quartr.com/events/natera-inc-ntra-q3-2026_3sL0wZPY
- Duquesne 13F 汇总（第三方）：https://www.insideredges.com/investor/stanley-druckenmiller-duquesne-family-office-llc 、https://finance.biggo.com/news/8f60d4c7-dd21-4fe1-b742-481d28fcfe37
- Tempus Q3 2026：https://www.sec.gov/Archives/edgar/data/0001717115/000119312526442619/tem-ex99_1.htm
- Tempus 完成收购 Personalis：https://www.sec.gov/Archives/edgar/data/0001717115/000119312526483808/d165481dex991.htm
- INTerpath-001 顶线：https://www.businesswire.com/news/home/20260819675697/en/
- BioNTech 终止 BNT122-01：https://www.fiercebiotech.com/biotech/biontech-genentech-personalized-cancer-vaccine-posts-worse-patient-survival-terminated-ph-2
- Guardant Q3 2026：https://www.sec.gov/Archives/edgar/data/0001576280/000157628026000043/gh-09302026xexhibit991.htm
- Caris Q3 2026：https://www.sec.gov/Archives/edgar/data/0002019410/000201941026000040/cai_ex99-1.htm
- BillionToOne Q3 2026：https://finviz.com/news/415856/billiontoone-reports-third-quarter-2026-results-and-raises-2026-revenue-guidance
- Veracyte Q3：https://finviz.com/news/416376/veracyte-matches-the-whisper-but-a-decipher-reset-and-a-soft-2027-preview-overshadow-the-quarter
- 雅培完成收购 Exact Sciences：https://www.nasdaq.com/press-release/abbott-completes-acquisition-exact-sciences-2026-03-23
- GRAIL FDA 咨询委员会：https://grail.com/press-releases/fda-advisory-committee-votes-in-favor-of-approval-of-grails-galleri-multi-cancer-early-detection-test/
- NHS-Galleri：https://ascopost.com/news/june-2026/annual-galleri-screening-reduced-stage-iv-cancer-diagnoses-but-missed-primary-endpoint-in-first-randomized-mced-trial/

本报告仅供研究参考，不构成个人投资建议。
