# 换电脑交接待办（2026-11-30）

用户要求暂停全部工作、写入待办，换电脑继续。本文件记录：在途的研究、要用户决定的事、上线后要看的自动任务、下一轮思路，以及并行研究用的工具。

## 一、在途研究（已暂停，进度都已合进 main）

| 编号 | 主题 | 进度 | 换电脑后怎么接 |
|---|---|---|---|
| **L-103** | 人民币组合放黄金（C1 股 60 / 国债 25 / 上海金 15；C2 股债金现金各 25 的永久组合；防守型） | 预注册冻结 **69ed41b7**；主实现 `run.py` → `results.json`、第二实现 `replicate.py` → `replication.json` 已算完并入库（dd9c6133）。**还没写** LITERATURE 收尾、RESULTS.md、export_ui、卡片组件 / 测试、INTEGRATION.md | 先核对 `replication.json` 与主实现一致，再按 SPEC 第 4 节结论规则逐条判（初看 C1 的 D1–D3、R1、R2、R5 为真，R3 / R4 / R6 与 C2 未核，**这不是结论**）；然后写 RESULTS、卡片、接入（若「历史未证伪」放「通过检验」页） |
| **L-102** | 人民币投资者在 A 股与美股之间按相对估值 / 动量分配 | 只写了取数草稿 `docs/research/cn-us-allocation-2026-11-30/fetch_inputs.py`；**没有 SPEC、没有提交过预注册、没算任何收益** | 从头开始：文献 → IDEAS → SPEC 单独提交 → 计算（任务书见 `agent-kit/common-brief.md` 与下面「下一轮」第 1 条原始需求） |
| **L-097** | 美股投资者情绪反向指标（AAII、Baker-Wurgler） | 预注册冻结 **6f00bb62**（已合进 main，`docs/research/sentiment-us-2026-11-30/`）；计算前子 agent 被 Anthropic 安全机制中止（Request ID req_011ChYKSWs5x7QKpah88pUXN），**没算任何收益** | 换个说法或换模型在新会话里继续；SPEC 已冻结，直接按 SPEC 计算即可 |

登记号已用到 **L-103**，下一个新研究从 **L-104** 开始。

## 二、等用户决定

1. **L-093 可转债双低轮动要不要建前推记录**（2018–2026 年化 12.40% 对中证转债 4.78%，回撤相近；未过 R1 两半，判「部分成立」；2023 年起仍每年多 4.5 个百分点。我建议建）。
2. ~~L-092 ETF 动量轮动前推~~：**建议已收回**——L-099 换池复核不成立（原池在 5,985 种组合里排第 1），通过检验页已加保留。
3. **朋友仓库的 Train 子站与 Telegram 择时提醒**仍用腾讯后复权（加法复权），2026 年沪深 300 择时 6 天、创业板择时 8 天牛熊判断与按比例复权相反。本站代码已修（d326c349），`train/notes-site/` 与 Worker 是从朋友仓库同步的、没动，需要用户转告朋友在上游改（改法见 `etf-adjust-audit-2026-11-30/INTEGRATION.md` 第 8.4 节）。

## 三、上线后要看的自动任务

| 任务 | 首次运行 | 看什么 |
|---|---|---|
| L-086 谷底回补 + 管理期货影子记录（`.github/workflows/refill-shadow.yml`） | 2026-12-01 UTC 23:45 | `public/data/refill-shadow/l086.json` 写入 2026-11 起点读数；工作流成功 |
| L-087 A 股跌停潮半仓前推（`.github/workflows/limitdown-forward.yml`） | 2026-12-01 北京 15:40 / 17:40 / 21:40 / 次日 07:30 | `public/data/limitdown-forward/l087.json` 有 12-01 读数、没有漏记；东财快照接口未被限流 |
| L-069 金银比 + VIX 白银前推 | 每个美股交易日 | 同前 |
| ETF 影子运行（比例复权新口径，d326c349 起） | 已自动跑过一次 | 新快照与旧快照无跳变；腾讯限流是否加重（加重就把只拆分不分红的 24 只移出多取名单，见 `etf-adjust-audit-2026-11-30/FIX-NOTES.md`） |
| 12 月锁箱解封 | 2026-12 | L-047（A 股跌停潮 2023-11 至 2026-11 留出段）读一次；factorlab 季度批次（L-038、L-043、L-045） |

## 四、本轮已完成（都已上线，详见研究中 / 通过检验页与 LEDGER）

- 共用门槛：`OFFENSE-OR-DEFENSE-2026-11-30.md`（攻守二选一 + R6 近期有效）。
- 不通过：L-079 美股日历、L-080 期权读数、L-081 因子股票部分、L-082 A 股货币信用、L-083 港股趋势、L-085 防守资产选择、L-088 规则换创业板（部分成立）、L-089 金丝雀配置、L-090 预测变量组合、L-091 卖期权收入、L-093 可转债双低（部分成立）、L-099 ETF 轮动换池、L-100 A/H 轮动、L-101 国内商品趋势。
- 通过检验页新增：L-092 A 股 ETF 动量轮动（已加「换池不成立」保留）、L-096 A 股五月卖出（证据偏弱）、L-098 港股高股息。
- 描述 / 审计：L-084 攻守重排、L-094 近期体检（7 有效、2 减弱、3 失效）、L-095 ETF 复权审计（生产脚本已修）。
- 前推记录：L-086、L-087 已建。

## 五、下一轮思路（未开始）

1. L-102 原始需求：沪深 300 全收益 vs 标普 500（人民币、含息）按相对 PE / PB / CAPE 或 12 个月动量 70/30 倾斜，对照各半、单持；注意 L-057 冷却、QDII 额度与溢价。
2. A 股行业 / 宽基 ETF 用 120–250 日回看的动量（L-099 发现非原池普遍是长回看更好）——属事后线索，需新数据或另起预注册并说明来源。
3. 国内商品趋势 1 个月回看（L-101 探索最好格，与 Ham 等 2019 一致）——同样只能另起预注册。
4. 港股 / A 股五月卖出在中证 500 / 1000 上的表现（L-096 只报告）、港股五月卖出半仓（L-083 探索）——可合并为一项多市场季节性确认。
5. 研究地图仍「还没做」的：组合有效赌注数与压力测试工具（工程）、站内已展示的 A 股资金数据（国家队、龙虎榜、北向，大概率只能描述）、按账户回撤减仓（CPPI）、财报电话会文本、美股内部人交易（SEC 接口要联系邮箱，需用户决定）。

## 六、并行研究工具（新电脑上直接用）

- `docs/research/agent-kit/common-brief.md`：每个研究子 agent 的共用任务书（文献 → 诊断 → 单独提交预注册 → 双实现 → RESULTS → 卡片 → INTEGRATION.md，不改共享文件）。派子 agent 时让它先读这个文件。
- `docs/research/agent-kit/integ.py`：把子 agent 的 INTEGRATION.md 自动接入 StrategyLab.tsx / strategy-summary.ts / siteUpdates.ts / LEDGER.md / research-map.ts。用法：写一个 spec JSON（`[{"L":"L-104","dir":"xxx-2026-12-01","pos":"after","anchor":"lab-某卡片","summary_after":"L-103","map":[[行号,"cn","fail","文字",null]]}]`），在仓库根目录 `python3 docs/research/agent-kit/integ.py spec.json`。通过的研究还要手工从 LAB_STUDIES 移到 `VerifiedStrategies.tsx`（加 MOVED 跳转与 `verified-overview.ts` 总览）。
- 推送前全套：`npm run typecheck && npm run lint && npm run test:scripts && npm test && npm run build`（MacroMasters / FutureTrends 测试在高负载下偶发超时，单独重跑会过）。
