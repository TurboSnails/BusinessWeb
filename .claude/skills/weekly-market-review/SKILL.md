---
name: weekly-market-review
description: 写 BusinessWeb 博客的「每周行情讲解」：并行深挖站内美股、A 股港股、跨资产、新闻日程与现行规则五个维度的数据，结合本周新闻写成给未来投资做指引的周报，交另一个没参与写稿的 Claude 子 agent 审查后发布到博客目录。用户提到每周行情、周报、行情讲解、本周复盘写博客、weekly market review 时使用。
---

# 每周行情讲解

目标：每周一篇博客，回答三个问题——**这周发生了什么、站内规则现在怎么说、接下来要盯什么**。它是给站长自己的投资指引，不是荐股，也不预测点位。

## 何时写、覆盖哪一周

- 默认周末或周一写，覆盖刚结束的交易周（周一至周五；美股收盘晚一天到站）。
- 先确定**周区间**和**各市场最新数据日**（A 股/港股/美股各一行），全文只用这些日期；数据日早于周五的，正文写明「截至某日」。
- slug：`weekly-market-review-YYYY-MM-DD`（用该周周五日期）。若同周已发过，改为修订（更新 `updatedAt`），不要重复发。
- **标题必须写清年份、周区间与本周主题**（格式见 article-template.md）。
- **AI 题材是固定专题**，篇幅约占三分之一，额外派两个子代理：站内 AI 产业链数据（ai-data.md）与 AI 新闻核实（ai-news.md），任务模板见 agent-briefs.md。
- **读者是外行**：全文用大白话、1,500–2,200 字（用户 2026-12 起要求）。收集资料可以很专业，成稿不行。
- **子 agent 一律用 Claude，不用 Codex**（用户 2026-12-26 定）。可以整条派出去：三路只读收集（美股+跨资产+规则、A 股+港股+新闻、AI）→ 一路写稿 → 另一路没参与写稿的逐句核对；主会话只做交叉核对、改稿和发布。
- 用户已授权：写完、审查改完后**直接发布**，不用再等确认。

## 流程

1. **定范围**：周区间、上一篇周报（`src/content/blog/manifest.json` 里最近一条 `weekly-market-review-*`），读它的「下周要盯什么」，本篇开头要逐条回看兑现情况。
2. **并行收集**（5 个研究子代理，先加载 `subagent-routing`，一般用标准档 + medium；brief 自带全部背景，因为它们看不到对话）。各自只读、不改文件，产出写到 `/tmp/weekly/<维度>.md`，结构统一为「关键结论 5 条（带数字与数据日）/ 分维度明细（文件+字段）/ 数据缺口」。维度与要读的文件见 [references/data-map.md](references/data-map.md)，可直接套用的任务说明见 [references/agent-briefs.md](references/agent-briefs.md)：
   - `us.md` 美股与美国宏观
   - `cn-hk.md` A 股与港股
   - `cross.md` 跨资产与主题（贵金属、汇率利率、比特币、转债、AI 产业链、预测市场、前推）
   - `news.md` 本周新闻（站内 `finance-news/week.json` 为主，WebSearch 核实 3–5 个宏观事件并附来源）与下周日程
   - `rules.md` 现行规则读数（综合策略、月度四条规则、作者模拟组合、A/B/C 档策略前推、策略失效监测）
   - `ai-data.md` 站内 AI 产业链数据（Token、算力与存储价格、AI 个股与板块、站内 AI 评级、模拟组合 AI 席位）
   - `ai-news.md` 本周 AI 新闻与核实、叙事归纳、AI 日程
3. **交叉核对**（自己做，不派）：同一数字在两份报告里不一致时回到数据文件核对；`status=partial` 或缺数据的读数必须在正文标注；网上说法与站内数据冲突的列入「不确定」。拿不准的结论派一个只读的 Claude 子 agent 独立再查一遍。
4. **写稿**：按 [references/article-template.md](references/article-template.md) 的结构写，文件 `src/content/blog/posts/<slug>.md`，并在 `src/content/blog/manifest.json` 加条目（`category: "投资"`，`tags` 含 `周报`；`status: "published"`；`publishedAt` 为实际发布日）。正文 1,500–2,200 字。
5. **独立审查**：派一个没参与写稿的 Claude 子 agent（只读），按 [references/review-checklist.md](references/review-checklist.md) 逐条核对数字与数据文件、口径、措辞合规，报告写到 `/tmp/weekly/review.md`。逐条处理：改正、或在回复里说明不改的理由。数字类问题一律回到数据文件核对后再改。
6. **发布**：`node scripts/generate-blog-catalog.mjs`（或 `npm run build` 自动生成），跑 `npx vitest run src/features/blog src/pages/Blog` 与 `npm run typecheck`；提交只含文章与 manifest（生成文件若被跟踪也一起），推 `main`，按 AGENTS.md 核对 `git ls-remote origin main deploy` 与线上 `/blog/<slug>` 实际打开。
7. **收尾**：把这次发现的数据缺口或口径问题记到回复里；若数据地图有变（文件改名、新数据集），更新 `references/data-map.md`。

## 写作约束（必须遵守）

- **只写事实、站内规则读数和条件化判断**。可以写「如果 X 发生，规则会 Y」；不写「建议买入/卖出某标的」，不给目标价，不预测点位。文末固定免责声明。
- 每个数字带数据日期或区间；涨跌幅写清是周涨跌、月初至今还是年初至今；百分比与百分点分清。
- 规则读数照站内原文口径（档位名、股票比例、验证中/前推中的状态），不另造指标；「验证中」「前推待判定」的规则不能写成已验证。
- 区分**回测**与**前推**：前推只有几天/几期的，不下结论。
- 不出现个人金额、本机账本或计划内容（站点公开）；作者模拟组合可以写比例。
- 不确定的写进「不确定与数据缺口」，不硬下结论。
- 语言：中文，大白话短句，先说结论；不用英文缩写、规则编号和行话，非用不可时当场解释。写法清单见 article-template.md。
