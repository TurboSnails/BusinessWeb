# R17「看得见成本和锁定期的主力」：进度与待办（2026-12-08 换电脑时写）

用户原话（2026-12-08）：「这些探索你可以先记录，然后再找找相关更好的策略，再跟其他 agent 讨论下，然后找到靠谱的进行回测。」

**还没看过任何收益**：本轮至今只做了文献和数据下载，没有把披露数据和价格拼接，没有算过事件后收益。规则冻结（PLAN.md）之前也不要算。

## 已完成
- [x] R16 用户追加（户数增 5% 卖出）结果已记入 `zhuli-orderflow-2026-12-08/RESULTS.md`、LEDGER L-143、研究页卡片。
- [x] 文献笔记 `LIT.md`：机构调研证据最强（Cheng et al. 2019 CAR；So-Wang-Zhang JFQA 每月 70–100bp，待核），定增（Lin et al. 2019 倒挂解禁、Liu-Lu-Tian 2025 大股东参与）次之；北向逐日持股 2024-08 起停披露，放弃。第 3 节 8 条候选。
- [x] 讨论组简报 `panel/BRIEF.md`（三方：事件驱动交易员 / 怀疑派量化 / 公司治理与监管，沿用 R16 的格式与晋级关卡；本轮判定最多 3 条）。
- [x] 下载代码 `research-py/factorlab/sources/cn_disclose.py` + 单测 `tests/test_sources_cn_disclose.py`（13 条通过）。

## 数据状态（`research-py/factor-data/cn/`，不进 git）

| 数据 | 文件 | 状态 |
|---|---|---|
| 定增 / 增发 | `seo.parquet` | 已 build：5957 行、3075 只，发行日 2010-12 至 2026-11 |
| 员工持股计划公告 | `esop_ann.parquet`（+ `raw/disclose/esop_text/` 6798 份公告正文缓存） | 已 build：34298 行、1746 只，2014-07 起；成本价 / 买入均价靠 `esop-parse` 从正文解析，**解析结果未核对** |
| 股权激励 | `incentive_ann.parquet`（2006-07 起）、`incentive_plan.parquet`（16129 个计划）、`incentive_event.parquet` | 已 build；注意 `incentive_event` 只从 2023-08 起，探索区用不上，要用 `incentive_ann` / `incentive_plan` |
| 机构调研明细 | `raw/disclose/jgdy/s1/`（周窗口缓存） | **没下完**：781 周里已存 451 周（2012-07 至 2022-05），之后的周和部分「服务器繁忙」失败的周待补；还没 build |
| 十大流通股东 | `raw/disclose/top10/` | **没下完**：92 期里下到 2009-06（20 期）；本轮优先级最低，可以不等 |
| `DATA.md` | — | **没写**（数据 agent 中途停了） |

baostock 5 分钟线（R16 的 H4 聪明钱 / 尾盘拉抬报告项）：2026-12-08 09:14 起被 baostock 判「黑名单用户」，已停掉全部 min5 进程，停在 459 只。几天后再试（`scripts/cn_flow_min5.sh`，可续传），或换数据源。只影响 R16 报告项。

## 换到公司电脑后
1. `git pull`；`cd research-py && uv sync`。
2. 数据二选一：
   - **拷包（推荐）**：本机已打好 `~/factor-data-2026-12-08.tar`（2.2 GB，含上面已 build 的 parquet 与 min5）和 `~/factor-data-raw-disclose-2026-12-08.tar`（232 MB，机构调研 / 十大流通股东 / 股东户数 / 龙虎榜的下载缓存，续传用）。拷过去后：
     ```bash
     uv run python -m factorlab.datapack unpack ~/factor-data-2026-12-08.tar
     tar -xf ~/factor-data-raw-disclose-2026-12-08.tar -C factor-data
     ```
   - 从零下载：见 `research-py/README.md`「在另一台电脑上」B 路，再跑下面第 3 步全部子命令。
3. 续传机构调研并 build（东方财富限速，单开一个进程、不要和 top10 并行，约 1 小时）：
   ```bash
   uv run python -m factorlab.sources.cn_disclose jgdy --is-source 1 --workers 4
   uv run python -m factorlab.sources.cn_disclose jgdy-build
   ```
   十大流通股东可放后台慢慢下（约 8–10 小时）：`uv run python -m factorlab.sources.cn_disclose top10 --workers 2`，完了 `top10-build`。

## 待办（按顺序）
- [x] 2026-12-08 下午（本机从零重下数据）：DATA.md、LIT 第 6 节、三方两轮讨论、PLAN 冻结（7ec3abd28）、H2 / H3 探索 + 验证 + 第二实现 + 报告项、RESULTS（H1 部分待补）、LEDGER L-144、研究页卡片 `lab-zhuli-footprint`。
- [ ] **H1 待补**：机构调研明细下完（接口单查询最多约 100 页，已改为超限的周按天拆分）→ `jgdy-build` → 数据核对（`date_check.py jgdy`、滞后分布）→ `R17_run.py explore count H1` → `explore main H1` → `validate main H1` → `explore report H1` → `replicate.py` 加 H1 → 更新 RESULTS / LEDGER / 卡片。
- [x] 写 `DATA.md`：各数据集字段、起止、每年行数与覆盖、公告日字段是否可靠（每个数据集抽 5 条与巨潮公告人工核对日期），员工持股成本价解析抽查 20 条。
- [x] 补文献缺口（LIT.md 第 5 节）：互动易 / 调研记录表的实际披露时滞（决定 t+1 能否跟）、So-Wang-Zhang 年份与样本期、注册制后定增预案效应。
- [x] 三方讨论两轮（`panel/R1-*.md`、`R2-*.md`），取交集定出最多 3 条判定假设。候选倾向：机构调研异常增多（公告日对齐）、大股东参与的大折价定增预案、定增价格倒挂临近解禁；员工持股成本锚、股权激励只报告。
- [x] 冻结 `PLAN.md`（看收益前；冻结前 `git pull --rebase`，提交即推），登记簿记 L-144 起。
- [ ] 回测：复用 `research-py/factorlab/events.py`（t+1 开盘、涨停买不进、同日市值 × 20 日涨幅对照、扣成本、NW t）；先探索区，过第 1 关再跑一次验证区；附日历时间组合对影子组合；附探索网格。第二实现复现。
- [ ] 写 `RESULTS.md`、LEDGER、研究页卡片（不通过放「研究中」，通过放「通过检验」页）。
