## 前沿文献与开源项目复查轮（2026-12-06，L-130 至 L-137）

**用户原话（2026-12-06）**：「研究中里面很多策略，你去搜索下所有前沿文档跟开源项目，研究里面所有的策略，你也可以结合里面的文档进行优化然后回测，看是否有效。」

本轮按策略族分给 8 个子 agent，每人负责「研究中」（`src/pages/StrategyLab.data.ts` 的 `LAB_STUDIES`）里自己那一族的**每一项**研究。先读 `docs/research/agent-kit/common-brief.md`（共用任务书，硬性流程照旧），本文件是在它之上的补充；两者冲突时以本文件为准。

### 与共用任务书不同 / 追加的地方

1. **逐项前沿检索（新增交付物 `FRONTIER.md`）**：对分到你名下的**每一项**研究，先读它的旧研究目录（SPEC / RESULTS / LITERATURE，路径在卡片组件或 LEDGER 行里能找到）弄清当时测了什么、为什么不通过，再用 WebSearch / WebFetch 检索：
   - **前沿论文**：优先 2021–2026 年的顶刊与工作论文（JF / JFE / RFS / JFQA / RF / MS / FAJ / JPM、SSRN、NBER、arXiv q-fin），以及该方向的经典原始文献与发表后复查（McLean-Pontiff 2016、Hou-Xue-Zhang 2020、Jensen-Kelly-Pedersen 2023 等）；
   - **开源项目与公开策略库**：GitHub 实现（例如 hugo2046/QuantsPlaybook 的券商研报复现、microsoft/qlib、Quantpedia 免费策略、Allocate Smartly 公开描述、Alpha Architect / Robeco / AQR / Man 公开研究、聚宽 / 掘金 / 优矿社区公开策略、Keller 的 DAA / BAA / HAA 论文等），记仓库名 / 链接、它怎么改进这一类策略、它的回测有没有前视 / 幸存者 / 成本缺失问题。
   - 每项一小节：旧研究要点（一两句）→ 找到的前沿改进（作者、年份、出处、核心做法、样本外 / 发表后表现）→ 开源实现 → **能否在本站数据上测**（能 / 数据缺什么 / 冷却期内不能测 / 已经测过的同义改法）→ 优先级。最后一张总表：研究 id、最值得试的改进、本轮是否回测、理由。
   - 只引用你真正打开读过的来源；读不到全文的标「只读摘要」。不得编造论文或数字。
2. **确认候选**：从 `FRONTIER.md` 里挑**最有文献支撑、和旧写法真正不同**的 ≤ 2 个改法写进 SPEC（每个选进攻型或防守型，按 `docs/research/OFFENSE-OR-DEFENSE-2026-11-30.md`）；其余能测的改法放「探索网格」（标「探索，不能采用」），**本族每一项研究尽量至少有一个探索格子**，测不了的在 FRONTIER.md 写清楚原因。
   - 和旧研究「换个参数」等价的改法，若在 LEDGER 规则 3 冷却期内，只能写进 FRONTIER.md 不能算。
   - 优先选：发表后仍有效的、跨市场 / 跨时期被独立复现过的、机制清楚的。
3. **登记号**：你的登记号在 manager 给你的任务里（L-130 至 L-137 各一个），不要用别的号。研究目录名 `<主题>-frontier-2026-12-06`。
4. **页面接入方式已变**：`LAB_STUDIES` 现在在 `src/pages/StrategyLab.data.ts`（条目不含 Component），组件映射在 `src/pages/StrategyLab.tsx` 的 `studyComponents`。仍然**不要改**这些共享文件；`INTEGRATION.md` 里写：LAB_STUDIES 条目（放在哪个 id 前后）、studyComponents 一行与 import、strategy-summary 条目、research-map 改动、siteUpdates 一条、LEDGER 行全文。卡片里要有一节「前沿文献与开源项目怎么说」，按研究逐项列一句话（数据从 `FRONTIER.md` 摘要到 json）。
5. **省 token**：大文件用 `sed -n` / `grep` 读片段；长回测在后台跑；不要重复跑全量测试，只跑 typecheck、lint 和自己的测试文件。worktree 没有 node_modules 时软链主仓库的：`ln -s /Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/node_modules node_modules`。
6. **一口气做完**：不要中途停下来问；做不完的部分写进 RESULTS.md「未完成」一节，照样提交并回复。
7. **预注册提交**不要 push（manager 统一推）；commit 前不需要 pull。

### 回复 manager（≤ 300 字）

登记号、本族覆盖了几项研究 / 检索到几个可测改法 / 回测了几个、确认候选与类型、结论等级、关键数字（候选 vs 对照的年化 / 回撤 / 夏普，2015 年起段）、探索里最有意思的一格（标探索）、两个 commit 哈希、分支名、`INTEGRATION.md` 路径、manager 必须知道的问题。
