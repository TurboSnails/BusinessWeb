# 基本面量化 v2：A 股基本面量化工作台

写于 2026-12-05。用户要求「做个专业级的基本面量化功能」，并授权自主决定、持续交付。本文是实施规格与数据契约，供 dev_team 各执行者共用。

## 1. 现状与差距

- `/invest/fundamental-quant` 目前是静态方法手册（书籍、11 个因子定义、3 张策略草案），页面自己写着「尚未接入真实筛选与回测」。
- `research-py/factorlab` 已有专业级研究基建：A 股含退市股的日线、按公告日生效的点时财报（`fin_pit.parquet`）、点时行业 / ST / 股本；15 轮因子挖掘，每次评估自动记账（`research-py/factor-ledger/cn.jsonl`，含月度收益序列 `factor-ledger/series/cn/*.csv`）；锁箱 2023-11-01 至 2026-11-30；L-038 / L-043 候选待锁箱确认。
- `/invest/factor-lab` 页面展示的是研究过程（数据、试验次数、锁箱进度），不提供「今天按这些规则，全市场哪些股票排在前面、它们历史上表现如何」。

**差距**：没有一个能用的基本面量化工具。v2 把研究基建变成工具，四块：

| 页签 | 回答的问题 | 数据 |
|---|---|---|
| 选股器 `?tab=screen`（默认） | 按某套事先写定的规则，今天全 A 股哪些股票排在前面？每只股票在各基本面维度处于什么位置？ | `public/data/fundamental-quant/screen-cn.json` |
| 因子证据 `?tab=evidence` | 每个因子在历史上（探索区）有没有排序能力、只做多能不能赚到超额、稳不稳？ | `evidence-cn.json` |
| 策略回测 `?tab=strategies` | 每套组合规则（预设）历史净值、回撤、换手、扣成本后如何？ | `evidence-cn.json`（同一份，预设部分） |
| 前推跟踪 `?tab=forward` | 从 2026-11 起每月冻结的选股结果，之后实际表现如何？ | `forward-cn.json` |
| 方法手册 `?tab=handbook` | 因子口径、书籍、验证纪律 | 现有 `content.ts`，保留 |

## 2. 不可违反的纪律

1. **不新增试验**：选股器的规则与因子证据全部使用登记簿里**已有**的因子定义（注册表里的同名函数，源码不改）和已有的探索区评估记录。页面不允许用户调权重后显示回测（那会变成无记账的挖掘）。用户在选股器里可以自由筛选、排序，但筛选结果没有回测数字。
2. **不在锁箱期做任何因子与收益的关联**：快照只计算单个调仓日的截面因子值（用到该日及以前的价格与已公告财报；vol_60d、turnover_vol_20d 这类量价成分确实用到锁箱期日收益，这只是取值，不做 IC、分组收益或净值）。`fq_site` 不得调用 `evaluate`/`backtest` 的评估入口（测试断言），选股器不得加「近 N 月涨幅」之类的列。快照日 2026-11-30 在锁箱区间内，数据层取不到，只能 raw 读取（DESIGN 第八节承认的代码拦不住的旁路），所以必须记 data_access。L-038/L-043 候选已按哈希冻结，快照不影响确认、不消耗锁箱预算。8 个预设同时前推，事后不得把表现最好的「升格」。前推跟踪只计算快照日**之后**的收益。快照脚本每次运行在 `factor-ledger/cn.jsonl` 追加一条 `event: "data_access"` 记录（用途、as-of、读取的文件与快照哈希、`returns_computed: false`）。
3. **证据只来自探索区（70% 证券、2005-01 至 2023-09）**；有验证区（另 30%）记录的一并展示。页面必须写明区间与「70% 证券」口径，必须写明各因子当前判定（第 1 关未过 / 锁箱待确认 / 前推中），不能把探索区数字说成「已验证收益」。
4. **主口径**与 factorlab 一致：剔除市值最小 30% 后，选前 20%，市值加权，对同一股票池市值加权；同时给等权口径。
5. 不改 `fin_pit.parquet`、`shares_pit.parquet`（L-038 冻结）。行情增量只用 `factorlab.sources.cn_update`。
6. 金融业（点时申万一级「银行、非银金融」及旧版「金融服务」）：预设计算原样使用注册因子（只有毛利 / 资产对金融业为空），不额外屏蔽；展示列里毛利 / 资产、应计等不适用的因子对金融业显示为空。选股器标「金融业」但默认显示（第 7 节）。亏损公司的 EP 为负，不当作便宜；PE 显示为「亏损」。缺失值不补零。
7. 页面不给交易指令。选股器结果的说明是「规则排序，用于缩小研究范围；不是买入建议」。

## 3. 因子与预设

### 3.1 单因子（选股器列、因子证据）

全部是已注册因子，方向即注册方向。`display` 是给人看的原始量（由同一面板字段算，不另起口径）。

| key | 族 | 方向 | 显示 | 证据记录（cn.jsonl，mode=explore，family） |
|---|---|---|---|---|
| cn_ep_ttm | 价值 | + | PE(TTM) = 1/EP；EP ≤ 0 显示「亏损」 | R2-cn-value |
| cn_ep_ded_ttm | 价值 | + | 扣非 PE | R2-cn-value |
| cn_bp | 价值 | + | PB = 1/BP | R2-cn-value |
| cn_sp_ttm | 价值 | + | PS = 1/SP | R2-cn-value |
| cn_cfp_ttm | 价值 | + | 经营现金流收益率 % | R2-cn-value |
| cn_dy_ttm | 价值 / 股东回报 | + | 股息率 % | R12-cn |
| cn_roe_ttm | 盈利 | + | ROE % | R2-cn-profitability |
| cn_gpa_ttm | 盈利 | + | 毛利 / 总资产 % | R2-cn-profitability |
| cn_accruals | 质量 | − | 应计 / 平均总资产 % | R2-cn-quality |
| cn_asset_growth | 投资 | − | 总资产同比 % | R2-cn-investment |
| cn_np_growth_yoy | 成长 | + | 扣非单季同比 % | R2-cn-growth |
| cn_sue | 盈余惊喜 | + | SUE（标准差倍数） | R5-cn-surprise（另有 validate） |
| cn_sur | 盈余惊喜 | + | 营收惊喜 SUR | R5-cn-surprise（另有 validate） |

另算 **F8 分**（`r15._fscore8` 的同一实现，0–8，缺流动比率与负债项故为 8 项）作为质量参考列，不做证据。

「R2-cn-listed-only」族（只用当时上市股的对照）、R6 行业中性版本不作为主证据；R6 的 cn_ep_ttm / cn_bp 行业中性版可在证据页作为「行业中性对照」副行。

### 3.2 预设（选股器的排序规则 = 策略回测的对象）

| key | 名称 | 成分（已注册组合因子） | 状态（页面写明） |
|---|---|---|---|
| cn_multi4 | 惊喜 + 换手稳定 + 价值 | cn_sue、cn_sur、−turnover_vol_20d、cn_ep_ttm | L-043 预注册候选，锁箱确认待做；成分事后挑选 |
| cn_vqs | 价值 + 质量 + 惊喜 | cn_ep_ttm、cn_roe_ttm、cn_sue | R10 A 股对照，未进锁箱 |
| cn_pead2 | 盈余 + 营收惊喜 | cn_sue、cn_sur | R8 |
| cn_quality | 质量（QMJ 简化） | cn_roe_ttm、cn_gpa_ttm、−cn_accruals | R3 |
| cn_value_rev_lowvol | 价值 + 反转 + 低波 + 低换手 | cn_ep_ttm、rev_1m、−vol_60d、−turnover_20d | R3/R4：RankIC 最强的组合；第 1 关（等权）过，第 2 关不过 |
| cn_fscore_cheap | 便宜 + 基本面改善（Piotroski） | BP 前 40% 内按 F8 | R15 |
| cn_dy_ttm | 高股息 | 单因子 | R12 |
| cn_ep_ttm | 盈利收益率（低 PE） | 单因子 | R2 |

每个预设的「判定」从 `docs/research/factorlab/rounds/*.md` 与 `docs/research/factorlab-confirm-2026Q4/` 读出后**手写进导出脚本的常量表**（带来源文件名），不靠正则从 Markdown 里猜。

## 4. 数据契约

TypeScript 类型见 `src/features/fundamental-quant/types.ts`（契约以该文件为准，本节是说明）。三个文件都放 `public/data/fundamental-quant/`，用统一外壳（`scripts/dataset_envelope.py`，规则登记在 `scripts/lib/dataset-specs/`；不适用就在报告里说明为何不用）。

### 4.1 screen-cn.json

- `asof`：快照调仓日（月末最后一个交易日；首期 2026-11-30，若行情未补到则用最近交易日并在 `asofNote` 写明）。
- 股票池与 factorlab 默认 `UniverseSpec` 相同（上市满 120 个交易日、未退市、当日非停牌、流动性门槛等）；池外股票也导出，但 `flags` 标出原因，前端默认隐藏。
- 列式存储（`rows` 下每列一个等长数组），数值保留 4 位有效数字，体积目标 ≤ 1.2 MB（未压缩）。
- `pct[factor]`：该因子在**同行业（申万一级，点时）**内的百分位 0–100（已按方向取号，越高越好），行业内有效样本 < 5 用全市场百分位并在 `pctScope` 标出。
- `scores[preset]`：预设在股票池（剔除市值最小 30% 后）内的百分位 0–100；`top[preset]`：是否进入该预设前 20%（即策略实际会买的那一组）。
- `sizeTier`：0 = 市值最小 30%（主口径剔除），1 = 中间，2 = 市值最大 30%。

### 4.2 evidence-cn.json

每个单因子与预设一项：登记簿记录的 `trial_id`、区间、期数、平均股票池、覆盖率，以及

- 排序能力：RankIC 均值、NW t、正比例、ICIR；
- 只做多：主口径月超额与 NW t、等权口径月超额、前减后（等权）；
- 回测（引擎 `bt_*`，扣成本）：前 20% 市值加权 / 等权的年化、夏普、最大回撤、年化超额、换手；
- 验证区同名记录（如有）的同样数字；
- 判定 `verdict` 与 `verdictSource`；
- 月度序列（来自 series CSV）：`top_cap`、`univ_cap`、`top_ew`、`univ_ew`、`tmb_ew`、`rank_ic`。前端由此画累计净值、回撤、滚动 12 个月 RankIC、按年超额。

不导出锁箱或前推区的任何收益。

### 4.3 forward-cn.json

每月一个快照。选股日期用 `asof`，实际冻结时间用 `frozenAt`。每套预设保存按名次排序的代码及流通市值权重。首期因行情覆盖回退到 2026-11-26，实际冻结于 2026-12-05。后续使用完整交易月末。行业中性低 PE 自 2026-12 月末加入，首期名单保持原样。

`realized` 记录页面名单与股票池按市值加权、等权两种口径的模拟月收益。执行沿用次日开盘、停牌与涨跌停约束及默认成本。模拟下单须晚于截面日及锁箱结束日。只有 UTC 自然月结束后才补记上月结果。按北京时间判断名单在观察月开始前是否已冻结。跨月才冻结的名单标为回填复盘，该月不计入连续累计。对比目标换手时，须有相邻两期的同一预设名单，实际成交换手还取决于交易约束和调仓前权重。

`official` 单独展示预注册组合 cn_multi4 的等权月超额。导出核对原始预注册、候选身份及已有记账行。页面模拟结果不参与正式判定。已发布的快照、补记结果与正式记录只允许按顺序扩充，已写入的内容不得改写。

### 4.4 发布前后的一致性检查

- 从登记簿提取证据时固定探索和验证各自的试验编号、因子定义、参数、配置和数据快照。月度收益列必须连续完整。RankIC 缺失的月份仍保留分组收益，`nPeriods` 只统计有效 RankIC。图表会标记不足整年的首尾区间。
- 单独生成选股文件也会检查所有相关定义。按截面日截断价格、可用财报和回看窗口。写入前复查这次使用的行情、证券和财报文件版本，以及选股和前推文件是否在期间被替换。
- 浏览器按记录类型和键匹配研究身份，区分同名因子、预设和中性对照。数据损坏或判定不符时隔离对应文件。截面标为部分数据，或截至北京时间上月末的名单仍未发布时，页面会标明日期和历史用途。历史证据按静态档案处理。名单与同日截面排序或权重对不上时，前推页不借用截面资料。
- 排名分相同时沿用引擎名次，前 20% 的分母是该规则有效排名数。事后选取、等待确认、确认后证据不足和正式通过分别标记。横向比较使用一致的月份、数据快照、配置和月度基准。扣成本日频绝对回撤与未扣成本月频回撤分列。
- `src/features/fundamental-quant/publication.json` 随站点代码发布。只有复核了新研究身份与判定来源后，才在 `research-py/` 下运行 `.venv/bin/python -m factorlab.fq_publication > ../src/features/fundamental-quant/publication.json` 更新清单。此命令只读代码定义，不读取收益。用 `tests/test_fq_publication.py` 和前端 `integrity.test.ts` 核对代码、清单和三份公开文件。

## 5. 任务分工（dev_team）

| 任务 | 执行者 | 写入范围 |
|---|---|---|
| T1 数据导出 | Codex | `research-py/factorlab/fq_site.py`、`research-py/tests/test_fq_site.py`、`public/data/fundamental-quant/*.json`、`factor-ledger/cn.jsonl`（只追加 data_access 记录）、`scripts/lib/dataset-specs/` 中本数据集登记 |
| T2 选股器 + 页面外壳 | Cursor | `src/pages/FundamentalQuant.tsx`、`src/pages/FundamentalQuant.test.tsx`、`src/features/fundamental-quant/screen/**`、`src/features/fundamental-quant/data.ts`、`src/styles/fundamental-quant.css` |
| T3 证据 + 回测 + 前推 | Kimi | `src/features/fundamental-quant/evidence/**`、`src/features/fundamental-quant/strategies/**`、`src/features/fundamental-quant/forward/**` |
| T4 独立审查 | Claude | 只读；报告 |
| 集成、导航文案、更新说明、发布 | manager | `src/data/siteMap.ts` 文案、`src/data/siteUpdates.ts`、`src/utils/seo.ts`、本文件 |

`types.ts` 由 manager 写定；改动需先问 manager。T2 的页面外壳从固定路径导入 T3 的 `EvidenceTab`、`StrategiesTab`、`ForwardTab`（manager 先放占位实现）。

## 6. 刷新

本机先用 `cn_update` 补行情，再用 `uv run python -m factorlab.fq_site all` 更新三份 JSON。按原有月初流程首次生成的名单属于回填。若要完整观察下月，需在本月末收盘、行情齐全后且北京时间跨月前冻结名单。UTC 月份结束后可单独执行 `uv run python -m factorlab.fq_site forward` 补记收益，保留原冻结时间。操作细节见 [数据维护](data-maintenance.md#基本面量化月度刷新)。

## 7. 评审后的裁决（2026-12-05，独立量化评审）

采纳：
- 锁箱表述改为「不做关联」（第 2 节第 2 条已改）。
- 选股器前 20% 逐条照抄引擎：股票池用 universe.py 默认规则；主口径剔除**流通市值**最小 30%，且在上市天数、流动性过滤之后（universe.py、backtest.py）；组合成分先在当日全部有价证券内 MAD + zscore（composite.py），再在股票池内做一次评估预处理；名额 = round_half_up(有效值个数 × 0.2)（`n_select`）；并列按 `sha256("tie:"+code)`（`select_top`）。`sizeTier` 按流通市值在股票池内分档。
- 金融业不默认隐藏（回测不排除金融业，价值预设前 20% 里有大量银行）。默认视图 = 主口径股票池（池内、非最小 30%），其他标记只做展示与可选过滤。
- cn_fscore_cheap 的 BP 前 40%：探索区在 70% 证券内排名，快照在全市场排名，写进 `selectionNote`。
- 行业内百分位只是展示量（因子不做中性化），页面写明。
- 判定（逐条核对 rounds）：cn_multi4 lockbox_pending（看等权，成分事后挑选，R8:97、PREREG-L043）；cn_vqs reference（R10:15,50）；cn_pead2 gate2_failed（R8:92）；cn_quality gate1_failed（R3:48、R4:85）；cn_value_rev_lowvol gate2_failed（R4:100）；cn_fscore_cheap not_incremental（R15:45,71）；cn_dy_ttm gate1_failed（R12:33）；cn_ep_ttm gate1_failed（R2:60）；单因子 cn_sue、cn_sur 为 L-038 K1、K2 → lockbox_pending（PREREG.md:9-10），其余 R2 单因子 gate1_failed。
- 用 cn_value_rev_lowvol 替换 cn_value_lowvol。
- 契约补字段：tmuEwT、pTmu、容量、verdictMetric、哈希、mcapFloat、amt20、rank、ILLIQUID / SIZE_CUT 标记、按因子的 pctScope、「股东回报」族；数值允许 null（登记簿早期 `tmu_ew_t_nw=0.0` 是缺失，导出 null）；只取 status=ok。
- 前推：cn_multi4 的正式结果原样读 `docs/research/factorlab-confirm-2026Q4/forward.json`（`official`），页面快照对其余预设标「非预注册，仅观察」。
- 新增三项：①**回撤现实检查**：所有预设前 20% 回测最大回撤约 −68% 至 −76%，远超用户 25% 的承受上限——策略页并排显示绝对回撤、超额回撤，以及 2017 年前后分段；②**当前前 20% 的暴露与重叠**：行业、市值档分布对比股票池，各预设两两重叠；前 20% 约数百只，另给「前 30 名」精简名单供研究；③前推调入 / 调出名单与目标换手（有相邻两期快照后）。

不采纳（本版）：把 cn_ep_ttm 行业 + 市值中性版升格为预设——快照要先补引擎行业缺口（R6 记录），本版只在证据页作对照行。

## 8. 第二批（2026-12-05 晚）

- 第 9 套预设 `cn_ep_ttm_neutral`「行业中性低 PE」：注册因子 cn_ep_ttm + 引擎 `neutralize='size+industry'`（R6 N1，引擎缺口已修），判定无增量；证据取 R6 N1 两条记录；前推自 2026-12 月末快照起（`since`），不改已冻结首期。前后端都按年-月判断起始期。
- 停牌推断改为「在市、当日无 K 线、回看窗口内有过 K 线」；北交所迁移的 3 个旧代码（832317、833874、833994）不再算在市。
- 选股器：站内研究页标记与「只看有研究的」、加入候选池；判定图例三页签共用。
- A 股个股页（/market-mood/stock）新增画像卡片：个股详情加载完成后才挂载，滚动到可见区域才读截面文件（无 IntersectionObserver 时用按钮）。
