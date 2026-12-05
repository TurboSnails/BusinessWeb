## 前推记录轮（2026-12-06，L-138 至 L-140）

**用户原话（2026-12-06）**：「把那三条探索建成前推记录」——指前沿复查轮里三格「探索，不能采用」的写法：

| 登记号 | 来源 | 写法 | 历史读数（样本内、看过结果后提出） |
|---|---|---|---|
| L-138 | L-132 探索 X4（`docs/research/vol-defense-frontier-2026-12-06/`） | 现行 v2.2（不借钱）+ 金融湍流（板块马氏距离进入最高 20%）时股票减半，减下来的仓位放管理期货 | 1987–2026-05 年化 11.21% / 回撤 −14.86% / 夏普 0.928，同窗口现行 10.26% / −20.06% |
| L-139 | L-137 探索 X4（`docs/research/cn-select-frontier-2026-12-06/`） | 可转债按 BS 模型偏离排名与双低排名取平均，挑最好的 N 只（N、调仓频率照原探索） | 2018–2026 年化 15.90% / 回撤 −22.97%，中证转债 4.78% / −21.85% |
| L-140 | L-135 探索 E9（`docs/research/cn-timing-frontier-2026-12-06/`） | 沪深 300：股债性价比（ERP）便宜时满仓，否则听光大 RSRS | 2008 年起 7.62% / −43.89%，2020 年起比持有多 0.56、2023 年起多 2.94 |

前推记录**不改任何线上规则、不进综合策略**，只是从现在起逐期记下「这条规则当时会怎么做、结果如何」，到期按事先写死的规则判定。前推不占规则 7 的历史回测预算，冷却期也不挡前推（LEDGER 规则 7 不计入项）。

### 照着做的现成样板（必须先读）

- A 股转债、逐月名单 + 逐日记账：`docs/research/cbond-forward-2026-11-30/`（SPEC、INTEGRATION、check_formula）、`scripts/lib/cbond-forward.mjs`、`scripts/cbond-forward-record.mjs`、`scripts/cbond-forward.test.mjs`、`.github/workflows/cbond-forward.yml`、`public/data/cbond-forward/l093.json`、`src/features/strategy-lab/CbondForwardRecord.tsx`。
- A 股指数逐日信号：`docs/research/limitdown-forward-2026-11-30/`、`lv-timing-forward`、`erp-forward-record` 对应的 scripts / workflow / public/data。
- 美股月度综合策略影子：`docs/research/refill-shadow-2026-11-30/`、`scripts/lib/refill-shadow.mjs`、`scripts/refill-shadow-record.mjs`、`.github/workflows/refill-shadow.yml`、`src/features/strategy-lab/RefillShadowRecord.tsx`。
- 监控页签登记：`src/features/strategy-lab/monitor/records.ts`（看 cbond / refill / limitdown 记录怎么写 verdict、cadence、reviews、rules、expected、evaluate）。
- 数据集登记与测试：`scripts/lib/dataset-specs/forward.mjs`、`scripts/dataset-specs-forward.test.mjs`、`scripts/forward-digest.test.mjs`。

### 硬性流程

1. **读来源研究**的 run.py / RESULTS.md，把探索格的**精确定义**抄下来（窗口长度、阈值、名单大小、成本、调仓日、数据口径）。前推版只允许为「实时能拿到数据」做必要的口径替换（例如历史用的序列没有实时更新），每一处替换写进 SPEC，并在已看过的历史窗口上量化替换造成的差异。
2. **实时数据源**：只用公开免费、能在 GitHub Actions（或本机刷新，若样板就是本机跑）里稳定取到的来源；受许可限制的序列（如 AQR）不写盘，管理期货这类要换成可交易代理（例如管理期货 ETF）时，SPEC 写清楚并在重叠期核对。先写 `--probe` 确认接口能用。
3. **SPEC.md**（预注册，写死）：规则、数据源、记录时点与时限（漏记规则、只追加）、起点（月度的第一份读数 2026-12-31 月末；日度的从 2026-12-07 收盘起）、判定时点（照样板：满 36 个月第一次判，「不确定」时满 60 个月最后一次）、判定门槛（照来源研究的攻守类型：L-138 对现行 v2.2 不借钱，防守型或进攻型由你按来源读数写定；L-139 对中证转债并另报已在前推的双低 L-093；L-140 对沪深 300 全收益并另报同平均仓位恒定持有）、预期分布（在已看过的历史上做滚动 36 个月回放，写「最可能的结局」）。**先单独 git commit SPEC + 核对脚本 + 输入清单**（commit 信息 `research(L-xxx): …前推预注册冻结（尚无前推数据）`），之后不改 SPEC，偏离写 CLARIFY。
4. **核对**：`check_formula.py`（Python 复现来源研究的那一格）与 JS 前推库在同一历史数据上逐期一致（名单 / 信号 / 净值），结果写 `check-formula.json`。
5. **实现**：`scripts/lib/<name>.mjs`（纯计算 + 记录维护 + 冻结检查）、`scripts/<name>-record.mjs`（抓取与写入，`--probe`）、`scripts/<name>.test.mjs`（node 测试，`npm run test:scripts` 能收集）、`.github/workflows/<name>.yml`（照样板：只在 main、并发组 `market-data-publish`、提交用 `scripts/git-push-retry.sh`、时间按北京时间写注释）、`public/data/<dir>/<file>.json` 初始文件（只有元数据和空记录，**不要写入任何前推读数**）。
6. **页面**：`src/features/strategy-lab/<Name>Record.tsx` + 测试（最新信号 / 持仓、逐期收益、判定读数），挂到来源研究卡片末尾（只改那张卡片组件本身，即 `VolDefenseFrontierStudy.tsx` / `CnSelectFrontierStudy.tsx` / `CnTimingFrontierStudy.tsx`）。
7. **不改共享文件**：`records.ts`、`StrategyLab.data.ts`、`StrategyLab.tsx`、`strategy-summary.ts`、`research-map.ts`、`siteUpdates.ts`、`LEDGER.md`、`dataset-specs/forward.mjs`、`docs/data-maintenance.md`。把要加的内容（records.ts 的 SourceKey / SOURCES / 记录对象全文、LEDGER 行全文、siteUpdates 一条、dataset-specs 条目、数据维护文档一行、来源研究在 strategy-summary 的 next 字段怎么改）写进研究目录 `INTEGRATION.md`。
8. **自检**：worktree 没有 node_modules 就 `ln -s /Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/node_modules node_modules`；跑 `npm run typecheck`、`npm run lint`、`npx vitest run <你的测试>`、`node --test scripts/<name>.test.mjs`、`node scripts/<name>-record.mjs --probe`。提交结果，commit 末尾加 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`。**不要 push、不要合并到 main、不要手动触发 workflow。**
9. 不加杠杆；不读锁箱；请求里不放用户个人信息；一口气做完，做不完的写进 INTEGRATION.md「未完成」。

### 回复 manager（≤ 250 字）

登记号、规则全文一句话、实时数据源与口径替换（及历史差异）、核对结果、判定门槛与预期结局、workflow 时间、两个 commit 哈希、分支名、INTEGRATION.md 路径、manager 必须知道的问题。
