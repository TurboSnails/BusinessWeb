# D：研究脚本重复实现审计（本地）

审计日 2026-12-29。别的会话还在加研究和登记条目，份数会继续变。复跑：`research-py/.venv/bin/python -I openspec/changes/add-research-kernel/research/D-audit.py`（约 3 分钟，只写 `D-functions.csv`）。第 3 节的整份研究重跑不在脚本里，是在临时目录副本里手工做的。

## 结论

- **真错有两类。** 一是最大回撤漏掉起点 1（首期起就亏时回撤算浅），涉及 14 份研究的脚本和共用内核 `research-py/factorlab/backtest.py:168`；二是一处 Holm 把 p=0 当成 1（`short-term-repo-2026-12-25/repo186.py:147`，现有结果里没有 p=0，未触发）。
- **已复算的研究里，没有一条判定改变。** 发现一个已发表的错数：`divergent-cn-select-2026-11-30/RESULTS.md:93`「沪深 300 + 同一趋势开关」最大回撤写 −33.4%，补上起点后是 −37.8%（探索项，不参与判定）。
- **还有一部分没复算**（清单见 3.2），对它们不能下「结论不变」。
- Holm 单调化：函数定义 78 份里没有发现缺单调化。夏普周期、年化天数、NW 滞后：函数公式没发现算错；每份研究的周期是否配它的数据频率、NW 滞后是否符合预注册，**未逐一核实**。
- 一对回测与前推实际对拍（L-042），三个市场共 1,472 个市场月，选股和权重零差异。

## 1. 盘点

范围：`docs/research/**/*.py` 与 `research-py/{engines,replications,factorlab}`，2,336 个文件，约 33.8 万行，ast 解析失败 0。按函数名归类，不含 `test_*`。「写法」= 去掉函数名、文档串、类型标注、局部变量改名后的不同函数体。

| 类别 | 份数 | 不同写法 | 所在文件 |
|---|---:|---:|---:|
| 读数（read / load / fetch） | 578 | 448 | 497 |
| 读数统计汇总（stats / metrics / summary） | 341 | 337 | 305 |
| 成交与成本模拟 | 220 | 214 | 195 |
| sha256 | 102 | 52 | 98 |
| 最大回撤 | 80 | 64 | 75 |
| Holm | 78 | 59 | 78 |
| 年化 | 42 | 30 | 41 |
| 夏普 | 36 | 32 | 36 |
| Newey-West / HAC | 30 | 29 | 30 |
| 自助法 | 29 | 29 | 28 |

JS / mjs（`scripts/`、`docs/research`、`research-py`，正则抽函数，801 个文件 8,805 个函数）：读数 480/445，sha256 85/55，stats 66/61，成本模拟 44/43，夏普 26/10，回撤 17/15，年化 10/10，Holm 7/4，自助 7/6，NW 5/5（份数/写法）。JS 侧只做了盘点，**没有对拍**。

局限：只按函数名认。写在 `main()`、`run()`、`analyze()` 里的内联统计不计入份数（回撤另有静态扫描，见 3.3）。

## 2. 行为对拍

做法：ast 抽出单个函数和它引用的同文件常量、小函数，在禁用 `open` 和非白名单 import 的命名空间里执行；不 import、不运行研究脚本。输入含首期 −30%、并列 p、全 0、单元素、起点不为 1 的净值。逐条结果在 `D-functions.csv`。空值输入**没有单独对拍**。

| 类别 | 一致 | 口径不同 | 真错 | 未测 |
|---|---:|---:|---:|---:|
| Holm（78） | 73 | 2 | 1 | 2 |
| 最大回撤（80） | 57 | 9 | 5 | 9 |
| 年化（42） | 27 | 0 | 0 | 15 |
| 夏普（36） | 21 | 7 | 0 | 8 |
| NW（31） | 16 | 1 | 0 | 14 |
| stats 类里的回撤（346） | 14 | 4 | 5 | 323（大多不含回撤） |

精确计数以脚本输出为准（并发新增文件会让数字小幅变化）。

口径差异（不算错）：

- Holm 2 份返回「是否拒绝」而非校正 p：`cn-timing-frontier-2026-12-06/run.py:311`（α=0.10）、`short-term-scan-2026-12-23/judge.py:22`（α=0.05），与逐步拒绝一致。
- 夏普：5 份用「超额均值 ÷ 总收益标准差」（`ah-rotation`、`etf-hk-cross-frontier` 的主实现与第二实现，`hk-timing`）；2 份用 ddof=0（`hk-short-south` run.py:287、diag.py:239）。年化倍数见到 √12、√244、√252。是否都写进了预注册，未核实。
- 回撤：返回正数或百分数，定义相同。
- NW：`reliability-audit-2026-12-05/run.py:155` 滞后协方差除以 n−k，其余除以 n。
- 29 个 NW 定义我另外目读过：都是 Bartlett 权重、无小样本修正；`heat_more`、`nasdaq_semis_heat` 走 statsmodels。未测的 14 个多数是入参结构特殊（日历位置、字典、回归）。

未测的主因：函数依赖脚本顶层加载的数据或全局变量、参数是研究专属结构。bootstrap、成交成本、读数类不是纯函数，没做对拍。

## 3. 真错逐项

### 3.0 最小复现

回撤类（下表全部适用）：输入收益 `r = [-0.30, +0.05]`。错误写法 `nav = cumprod(1+r); (nav / maximum.accumulate(nav) - 1).min()` 得 `0.0`，应为 `-0.30`。已直接验证 `factorlab.backtest.perf_stats(pd.Series([-0.30, 0.05]))["maxdd"] == 0.0`。

只有当「从起点 1 算起的那段亏损」是全期最深回撤时，数字才会错；样本后段有更深回撤且峰值高于 1 时不受影响。

Holm：`rows = {A:{p_boot:0.0}, B:{p_boot:0.0}, C:{p_boot:0.0}}` → 校正值全为 `1.0`，应为 `0.0`。原因是 `z['p_boot'] or 1.`（`repo186.py:149,151`）。现存 `results.json` 的 p_boot 都大于 0（最小 0.0061），结论不受影响。

### 3.1 已复算（临时目录副本，只补起点 1，原样重跑两遍后比对）

| 研究 | 出错位置 | 复算差异 | 判定 |
|---|---|---|---|
| liquidity-defense-2026-11-28（`run.py`，回撤进 G2 门槛） | run.py:73 | results.json 0 项 | 不变 |
| theme-pe-cn-2026-11-28 | run_main.py:129、138 | 只有生成时间与耗时不同 | 不变（仍不通过） |
| bofa-css-2026-12-01（仅 run.py） | run.py:387 | 0 项 | 不变 |
| divergent-cn-select-2026-11-30 | run.py:137、463 | 3 项：E5 趋势开关回撤 −33.36% → −37.79%；C1_min12 回撤 −54.66% → −54.80% 及其差值 −11.63 → −11.64pp | 不变（两候选仍不通过） |
| erp-timing-cn-2026-11-28（诊断 `diag.py`） | diag.py:183 | 13 个蒙特卡洛通过率，变动 ≤ 0.25pp | 不变（判定来自 run.py，该处写法正确） |
| hk-short-south-2026-11-28（冻结前诊断 `diag.py`） | diag.py:235、403、432 | 64 项模拟比率，看到的变动 ≤ 0.2pp | 不变（run.py:278 有起点 1） |
| insider-buyback-cn-2026-11-28 | run.py:230 | results.json 与原版一致 | 不变 |

insider 一行的可信度略低：复算器的终端输出因缓冲丢失，这里按结果文件与时间推断两遍都跑完；旁证是其头条回撤峰值在 2015-06-12（样本 2010 起），起点 1 不起作用。

### 3.2 未复算（不能下「结论不变」）

| 位置 | 为什么没复算 | 补跑办法 / 影响面 |
|---|---|---|
| dead-cat-bounce-2026-11-28 `run_main.py:143,1073,1081`、`replication/run.py:962` | 原版已重跑且与存档一致；改后那遍单次约 24 分钟，为交报告停掉了 | 副本里改四处后 `python run_main.py`。头条「回撤 −48.36% → −50.64%」用哪条路径、是否受影响，未核实 |
| zhuli-orderflow R16 `R16_exit.py:158` | 复算器没传脚本要的 `mode` 参数，原版就没跑起来 | `PYTHONPATH=research-py python R16_exit.py explore`、`… validate`；只影响「用户追加、只报告」的组合回撤 |
| zhuli-footprint R17 `R17_run.py:279` | 同上 | `python R17_run.py explore main`、`… validate main`；报告里组合回撤 −47% 至 −83% |
| bofa-css `lev.py:36`、`opt.py:132` | 复算器只跑了 run.py | 各跑一次 |
| dead-cat-bounce-us `replication/check.py:197`、divergent-cn-timing `check.py:73` | 第二实现的核对脚本，未跑 | 影响是核对口径，不是主结果（主实现未在此扫描中报错） |
| etf-flow-signal `diag.py:145`、forward-review `power.py:245` | 诊断 / 检验力模拟，未跑 | 影响通过率一类数字 |
| `research-py/replications/liquidity_defense_2026_11_28.py:127` | 与主实现同样漏起点（两套实现一致地错），未单跑 | 主实现复算 0 差异 |
| `research-py/factorlab/backtest.py:168`（`perf_stats`，共用内核） | 未复算任何调用方 | 调用方含 `evaluate.py` 的 `bt_*_top_maxdd`、theme-pe 第二实现。首日通常只有成本时偏差很小，首日即大跌的子区间偏差大。**建议最先修** |

值得注意：`liquidity-defense` 的主实现与独立第二实现有同一个漏起点写法，「两套一致」没能发现它（LEDGER 规则 5 的实例）。

### 3.3 静态扫描说明

`D-audit.py` 另扫「`cumprod` 后直接 `maximum.accumulate` / `cummax` 且没补 1」的内联写法，24 处、20 个文件。其中 `short-term-hk-2026-12-25/l165.py:122`、`short-term-shareholder-filter-2026-12-26/risk242.py:134`、`short-term-us-2026-12-25/test_l166.py:124` 构造上首点很可能恒为 1，列**存疑**，不计入上面的 14 份。扫描认不出跨函数传入的净值；吃净值的回撤函数（如 full-rebacktest 的 `mdd(nav)`）我抽看的调用方都补了 1，未穷尽。

## 4. 回测与前推双份代码

JS 规则在 `scripts/lib/<同名>.mjs`，记录入口在 `scripts/*-forward-record.mjs`、`*-shadow*.mjs`。「对拍」指测试里拿研究产物或 Python 数字逐项比。

| 前推（编号） | 回测侧 | 测试（`scripts/`） | 靠什么保证一致 |
|---|---|---|---|
| ah-radar L-125 | `ah-radar-2026-12-02/simulate.mjs`（JS） | ah-radar-forward.test.mjs | 冻结面板副本须与现行一致；无 Python 版 |
| cbond 双低 L-093 | `cbond-double-low-2026-11-30/run.py` | cbond-forward.test.mjs | 只有 JS 单测，未见与 Python 对拍 |
| cbond BS 偏离 L-139 | L-137 `run.py` | cbond-bsdl-forward.test.mjs | BS 理论价与 scipy / run.bs_theory 对数；整套排序未对 |
| crypto L-039 | L-039 研究脚本 | crypto-forward-record.test.mjs | 账本哈希链；未见规则对拍 |
| ERP L-057 | `erp-timing-cn-2026-11-28/run.py` | erp-forward-record.test.mjs | 2026-10/11 的 z 与历史实现一致，冻结窗口逐字节 |
| ERP+RSRS L-140 | L-135 研究 | erp-rsrs-forward.test.mjs | 读 `check-python.json`、`check-formula.json` 对拍 |
| 金银比 L-069 | L-066 研究 | gsr-silver-forward.test.mjs | 只有 JS 单测 |
| L077-K2 L-141 | L-077 组合层 | l077k2-forward.test.mjs | 历史回放对 `check-formula.json` |
| 湍流 + 管理期货 L-138 | L-132 | turbulence-mf-forward.test.mjs | 历史回放 + `overlap.json` 亮灯月逐月 |
| 跌停潮 L-087 | L-047 研究 | limitdown-forward.test.mjs | 测抓数与记账；未见与 Python 回测对拍 |
| 低波择时 L-110 | L-110 目录 | lv-timing-forward.test.mjs | `check-formula.json`（起点不敏感性），状态机单测 |
| 补仓影子 L-086 | L-074 / L-078 | refill-shadow.test.mjs | 49 个信号月逐月一致，2020 回补段一致 |
| 晚周期 L-023 | `late-cycle-warning-2026-11-26` | late-cycle-shadow.test.mjs | 1991–2026 预警月完全一致 |
| 防御倾斜 | `defensive-tilt-2026-11-26` | defensive-tilt-shadow.test.mjs | 一个月与手算对，不对 Python |
| 板块轮动 L-037 | `sector-rotation-2026-11-26/run.py` | sector-rotation-shadow.test.mjs | 只引研究目录，未见逐期对拍 |
| 风格轮动 L-042 | `style-rotation-2026-11-28/run.py` | style-rotation-shadow.test.mjs | 原测试无逐期对拍；见下 |
| 波动率目标 | `vol-target-2026-11-25` | vol-target-shadow.test.mjs | 单日数值点核对 |

此表按测试文件里的引用与用例名归纳，没有逐个读完规则代码；「未见」不等于不存在。

**实测 L-042**：把回测的 Ken French 腿月收益合成月末价，喂给 JS `readingFor`，与 Python `weights()` 比。

| 市场 | 月数 | 区间 | R1 名单 / R2 权重不一致 |
|---|---:|---|---:|
| 美国 | 712 | 1964-07 至 2023-10 | 0 |
| 发达（除美） | 384 | 1991-11 至 2023-10 | 0 |
| 新兴 | 376 | 1992-07 至 2023-10 | 0 |

两边刻意不同、已在比对里对齐的地方：JS 只有 4 对，投资因子固定放大盘；JS 不扣成本，Python 扣 0.1%。本次只比选股规则，不比成交、成本、缺数据处理。

## 5. 最近 20 份 short-term / long-term 研究的公共骨架

按登记簿倒序取已出结果的 20 份（名单见脚本输出）。文件基本固定：`PLAN.md`、`RESULTS.md`、`studyNNN.py`、`test_NNN.py`、`results.json`、`trades.json.gz`；部分另有 `fetch / register / audit / render`。

平均每份脚本约 428 行（主计算 227、测试 105、独立复算 62、取数 20、登记发布 14）。代码行偏密，按逻辑量看比行数大。

| 每次重写的步骤 | 出现份数（/20，关键字检测） | 内核能否接手 |
|---|---:|---|
| sha256 输入指纹 | 18 | 能 |
| 写 results.json / 明细 gz | 16 | 能 |
| 读 gzip JSON 快照 | 13 | 能 |
| 过线门槛与观察判定 | 13 | 大部分能（门槛参数化） |
| Holm | 11 | 能 |
| 回撤与账户净值 | 11 | 能 |
| HAC / t / 自助 | 9 | 能 |
| 费用常数与成交 | 8 | 费率能；各市场成交规则仍要写 |
| 事件构造、对照配对 | 多数都有 | 只能给通用配对工具 |

**估计每份可少写 120–180 行（约 30–40%）**。依据：主计算 227 行里读数 / 指纹 / 落盘、统计与门槛、账户与回撤约 80–110 行；测试 105 行里约 30–50 行是在测这些通用件；登记发布约 10–14 行。这是按步骤出现率和读样本（如 `short-term-auction-us-2026-12-29/study391.py`）估的，没有实际改写验证。独立复算那部分不建议算作可省：让它复用内核会丢掉独立性。

## 6. LEDGER 规则 1–7：人工还是代码

| 规则 | 现状 |
|---|---|
| 1 先登记编号 | 人工。`scripts/short-term-reports.test.mjs` 只查已出结果的短线报告在登记簿里有行、标题目录一致，不查提交先后 |
| 2 确认候选 ≤ 2 | 人工 |
| 3 不通过后 90 天冷却 | 人工，无任何代码 |
| 4 锁箱只用一次 | 因子数据有代码（`factorlab/guard.py`、`lockbox.json`）；非因子数据人工 |
| 5 两套引擎不等于可靠 | 原则，无法强制 |
| 6 因子账本与预算 24 | 代码强制（`guard.py:306-328,466-500`：终身预算、每季一批、批内 Holm） |
| 7 季度确认预算与 Holm | 人工，无代码 |

### 最近 60 条（L-347 至 L-406，2026-12-28/29）

- **规则 7：没破。** 60 条全是「0 确认」。
- **规则 3：按字面没破，但约束实际没起作用。** 规则只对「不通过」生效，探索项只写「0/N 观察」，永远不触发。例证：同一批跨境 ETF 数据上 L-364 → 369 → 370 → 371 → 372 连续改写（L-369 0/4 之后接着做归因、扩基金、迟一天）；「阴缩阳放」标题的条目有 23 条（L-232 至 L-398，跨越不同事件与市场）。其中 370、372 是审计性质。是否算「参数变体」需用户或 manager 定义。

### 60 条之外顺带看到的（2026-12 全月）

- L-143、L-144（2026-12-08）各写「3 判定」，超过规则 2 的每份 2 个；A 股当月名额此前已由 L-135 用满（L-145 条目的说法），这两条没有「超预算」标注。它们自称探索区晋级筛选，**若「判定」不算「确认」则不违规**，登记簿没有写明。
- L-151（「5 组」）同样没有名额说明。
- 其余超额条目（L-130、132、134、136、137、145–148、150）都标了「超预算」。

给内核的建议（依据本节）：登记命令里机器可读地存「市场、数据区间、方法族、确认数、判定」，由命令算季度名额和冷却命中；「观察线未过」要不要进冷却，需要先定规则。

## 建议的修法顺序

1. 内核提供唯一的回撤函数（固定带起点 1），先修 `factorlab/backtest.py:168`，并加 `[-0.30, +0.05]` 回归测试。
2. 旧研究不改判定；`divergent-cn-select` 那一格回撤要不要勘误，由 manager 决定。
3. 补跑 3.2 清单。
4. Holm 用 `is None` 判空，不用 `or`。
