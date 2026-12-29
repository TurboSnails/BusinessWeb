## 共用任务书（每个研究子 agent 都要遵守）

你在 BusinessWeb 仓库（React + Vite 投资研究站）的独立 git worktree 里做一项量化研究。主仓库路径由 manager 在任务卡里给出（Python 用主仓库的 `research-py/.venv/bin/python`）；worktree 里没有的未入库数据（data-raw/、research-py/data/processed/ 等）可以**只读**引用主仓库，不要写主仓库。

**2026-12-29 起用新流程**：先读 `docs/research/RESEARCH-WORKFLOW.md`，在 `research-py/` 下用 `python -m labkit` 立项、锁数据、检查、登记、冻结、计算、复算、判定。回撤、夏普、t 值、自助抽样、Holm 一律用 `labkit.metrics` / `labkit.inference`，不要再自己写一份。

用户要求（2026-11-30，原话要点）：看研究地图里还没做的、还能优化的，用发散性思维、**先读最可靠的论文**（顶刊/经典工作论文，注意发表后衰减 McLean & Pontiff 2016、数据挖掘 Harvey-Liu-Zhu 2016），找相关性和可靠度高的策略，再回测；用户追加「持续阅读各种论文、开源项目，发散各种思路，分别回测，**特别是最近是否有效**」——除论文外也要看相关开源项目（GitHub 上的实现、Quantpedia 免费策略库、Allocate Smartly 公开描述、聚宽 / 掘金等社区公开策略），注意它们的回测常有前视与幸存者偏差，要复核；**R6 近期有效门槛**必须写进 SPEC，2015 年起、2020 年起、2023 年起分段必报；论文发表后的样本单独报告（那是真正的样本外）。「进攻跟防守不一定同时拥有，一个有明显优势、另一个差不多也行」——门槛见 `docs/research/OFFENSE-OR-DEFENSE-2026-11-30.md`（必须读，按它写门槛）。

必读：`docs/research/LEDGER.md`（规则 1–6、锁箱表、L-060 至 L-078 行）、`src/features/strategy-lab/data/research-map.ts`、上面的攻守门槛、与你的方向相关的旧研究目录。美股综合策略类可直接复用 `docs/research/strategy-optimize-2026-11-30/modules.py`（`load()`、`run_portfolio`，统一月末口径，现行 v2.2 不借钱 = B）和 `docs/research/strategy-optimize-r2-2026-11-30/r2common.py`；页面卡片照 `src/features/strategy-lab/StrategyOptimizeR2Study.tsx` + `.test.tsx` + `data/strategy-optimize-r2.json` 的写法。

流程（硬性）：
1. **文献**：先用 WebSearch/WebFetch 读 3–6 篇最可靠的相关论文（记作者、年份、期刊、核心结论、样本外/发表后表现、已知失效），写进研究目录 `LITERATURE.md`。没有可靠文献支撑的点子不进确认候选，只能放探索。
2. **诊断**：看旧研究为什么不通过、本方向的擅长点在哪（进攻还是防守），写进 `IDEAS.md`。
3. **预注册**：`PLAN.md`（用到 factor-data 行情的叫 `PREREG.md`，`new` 会生成）写死数据、口径、≤ 2 个确认候选（每个选「进攻型」或「防守型」）、门槛（攻守门槛 O/D + R1–R5 的具体写法）、结论规则、探索网格。**在算任何候选收益之前**跑 `check`、`register`，单独 git commit（只提交 PLAN / IDEAS / LITERATURE、策略定义、输入锁与登记行；用 `register` 打印的命令），再 `freeze` 并提交冻结记录。之后不改 PLAN 与策略；确实写错了用 `amend --reason`。
4. **计算**：`labkit run`；第二实现 `replicate.py` 由没看过主实现的 agent 只读 PLAN 写成，`labkit replicate` 一致后才 `judge`、才导出页面数据。逐笔、盘中、账户类研究用 `--engine custom`，自带 `run.py`。不把受许可限制的月度序列（AQR 等）写盘。
5. **结果**：`RESULTS.md` 的门槛表由 `judge` 生成，人只补末尾「说明」；说明第一条直接回答「有没有比对照更好的写法、属于进攻还是防守」，然后逐条门槛表、探索网格（明确标「探索，不能采用」）、保留意见。照实写，不通过就写不通过。
6. **页面**：新建研究卡片组件 `src/features/strategy-lab/<Name>Study.tsx` + 测试 + `data/<name>.json`（导出脚本 `export_ui.py`）。卡片中文、面向普通读者、少术语，有一句话结论、主要数字表、门槛表、保留。
7. **不要改共享文件**：`src/pages/StrategyLab.tsx`、`strategy-summary.ts`、`research-map.ts`、`src/data/siteUpdates.ts`、`src/pages/VerifiedStrategies.tsx`、综合策略与说明书一律不动。`docs/research/LEDGER.md` 只许用 `labkit register` 加自己那一行，不手工插行、不动别人的行。把要加的内容（登记行的最终结论文字、LAB_STUDIES 条目：id/tab/组/标题、strategy-summary 条目、research-map 哪一行哪个市场加什么 cell、siteUpdates 一条、若通过：通过检验页签建议与「为什么不进综合策略」理由）写进研究目录 `INTEGRATION.md`，manager 统一合并。
8. **自检**：在 worktree 里跑 `npm run typecheck`、`npm run lint`、`npx vitest run <你的测试文件>`（worktree 没装依赖就先 `npm ci` 或把 node_modules 软链到主仓库的 node_modules）。最后 git commit 结果（commit 信息末尾加一行 `Co-Authored-By: <你的模型名> <noreply@anthropic.com>`）。**不要 push、不要合并到 main。**
9. 禁止：读锁箱（factorlab 各市场 2023-11-01 至 2026-11-30 的截面因子数据）、加杠杆、在冷却期内对同一数据做旧方法的参数变体、看了结果再改门槛。外部数据只用公开免费来源，不能转发的用 `lock --redistributable no`；临时文件只放自己新建的具名目录，删除时只删它，**禁止用通配符删共享临时目录**；不要在任何请求里放用户个人信息。

最后回复 manager（不超过 300 字）：登记号、确认候选与类型、结论等级、关键数字（候选 vs 对照的年化/回撤/夏普）、两个 commit 的哈希（预注册、结果）、分支名、INTEGRATION.md 路径、任何你认为 manager 必须知道的问题。
