# AI Token 与产业链页的数据维护

页面：`/invest/ai-token-economics`（`src/pages/AiTokenEconomics.tsx`），2026-12-05 起分八个页签（地址参数 `?tab=`）：总览 `overview`（四问答案卡、各维度读数、增速阶梯、危险组合核对）、Token 用量 `usage`、OpenRouter 开发者渠道 `openrouter`、Claude 与 OpenAI 对比 `rivals`（Ramp 逐日用量 / 份额与月度采用率）、价格与成本 `price`（Ramp 各期走势与逐日单价、官方标价、GPU 租价、利润杠杆假设模型、Epoch 历史）、中间层 `middle`（`seg=inference` 推理平台 / `seg=data` 数据平台）、AI 云 `cloud`、前沿实验室 `labs`。页底「数据与方法」（`MethodNotes.tsx`）所有页签共用：来源、口径陷阱、Ramp 局限、结论核对。各页签组件在 `src/features/ai-token-economics/tabs/`，页签 id 与旧 id 映射在 `tabIds.ts`（`inference`、`data`、`margin` 自动跳到新位置）。

- 页签间引用用 `nav.tsx` 的 `<TabLink tab section seg>`：渲染成真链接（`?tab=…#节 id`），普通点击在页内切换并滚到对应节；切页签后若面板顶部已滚出视口会回到面板顶部。
- 文案里的方向判断（「花费下降 / 仍在增长」「已出现 / 部分出现」等）由最新数据生成，不要写死；危险组合的判定阈值在 `DangerCheck.tsx`（`spendStatus` 等，有单元测试）。
- 2026-12-05 第二轮按两份独立评审（Kimi：内容；Claude：信息架构与交互）修改，改掉了：Ramp 最新一期花费为负却写「仍在涨」、「实付价」措辞（应为 Ramp 按标价估算）、跨口径的积压订单合计与「每 1 美元收入的资本开支」、实验室三季度利润前后矛盾、Databricks AI 占比混用不同日期等。数据都在 `src/features/ai-token-economics/`。

## 数据文件

| 文件 | 内容 | 来源 | 频率 / 范围 | 怎么更新 |
| --- | --- | --- | --- | --- |
| `snapshots.json` | Ramp Tokenomics 表各期：当周对比 4 周前的用量、支出变化，OpenAI / Anthropic / 两家综合的每百万 Token 价格，各供应商支出与用量份额 | [Ramp AI Index](https://ramp.com/data/ai-index) | 不定期，每 6–14 天换一期；2026-10-11 起 | 自动（追加）；2026-10 的缺期由回填脚本从网页存档补齐，`archive` 字段是存档地址 |
| `ramp-token-daily.json` | 逐日（7 日滚动合计）Token 数与花费，OpenAI / Anthropic | Ramp 页面内嵌的 `tokenPrices` 图表数据，取自 [2026-10-21 的网页存档](https://web.archive.org/web/20261021125628/https://ramp.com/data/ai-index) | 逐日，2025-01-01 至 2026-10-11 | **冻结**：Ramp 在 2026-10-22 前后把这张图撤下，线上页面不再有 |
| `ramp-monthly.json` | 企业 AI 采用率（全部 / Anthropic / OpenAI / xAI / DeepSeek / Mistral）、AI 占企业非薪酬支出、付费企业人均 AI 支出（中位数、最高 10%、最高 1%） | Ramp 页面内嵌的图表数据 | 月度，2023-07 起 | 自动；Ramp 每月修订旧月份，整段换成最新一版 |
| `openrouter-weekly.json` | 每周处理的 Token 总量（含 / 不含 BYOK）与各开发商 Token（每周前 9 名 + 其他） | OpenRouter 排行榜接口 `model-rankings-chart`、`author-market-share`（滚动最近一年）；更早的来自[排行榜页面](https://openrouter.ai/rankings)的网页存档（2025-03、06、09、12，2026-03 五版） | 周度，2024-03-11 起 | 自动（追加，同周覆盖，旧周保留） |
| `price-trends.json` | 在某基准上达到某门槛的最便宜模型及其价格（输入输出 3:1 加权） | [Epoch AI](https://epoch.ai/data-insights/llm-inference-price-trends)，CC BY | 不定期，2021-11 至 2025-02 | 自动重取 CSV（Epoch 不更新就不变） |
| `revenue.json` | OpenAI、Anthropic 的年化收入与季度收入，每条带出处链接与来源类型 | 公司公告、招股书（经媒体报道）、主要媒体援引知情人士 | 不定期，2023 起 | **手工**：找到新的有出处数字时追加 |
| `industry.json` | 产业链公开数据：AI 云（AWS、Azure、Google Cloud、Oracle、CoreWeave、Nebius、阿里云）季度收入与同比、积压订单 / RPO、四大云与 Oracle、CoreWeave 季度资本开支及 2026 年指引；Snowflake 逐季产品收入、留存率、毛利率、RPO 与指引，Databricks 年化收入、AI 产品年化、估值；Fireworks、Baseten 等推理平台的年化收入、日处理量、融资与标价；GPU 租价指数；Google、豆包、OpenAI 的 Token 处理量与用户数；实验室利润、算力承诺与其他模型公司收入；管理层与媒体评论。每条带出处链接与来源类型 | 公司财报、电话会实录（部分为 Motley Fool 等第三方转写）、融资公告、招股书（经媒体报道）、主要媒体；Baseten 美元收入与 GPU 租价为第三方估算（图上虚线） | 季度 / 不定期，2024Q1 起 | **手工**：按下文「产业链数据」更新 |

`data.ts` 里的手工数据（Anthropic 招股书财务、官方价格变化、结论核对表）不随自动任务更新。

## 更新方式

| 方式 | 说明 |
| --- | --- |
| 自动 | `.github/workflows/ai-token-economics.yml` 每周一、四 UTC 06:00 运行 `scripts/ai-token-economics.mjs`。2026-10/11 的存档显示 Tokenomics 表在 10-22、10-28、11-11、11-19 换期，原来每月一次会漏期（10-23 当周就漏了）；OpenRouter 周一出上一周，周四再取一次修订值。 |
| 本地手动 | `npm run ai-token:update`，效果与 Action 相同。 |
| 页面手动 | 「刷新最新数据」调用 `/api/ai-token-economics`（本地 Vite 中间件、线上 Vercel 函数），只抓 Ramp Tokenomics，取到更新一期只在本次浏览中显示，**不写入文件**。 |
| 重建历史 | `node scripts/ai-token-backfill.mjs [--cache <目录>]`：从网页存档重新生成 `ramp-token-daily.json`、补 `snapshots.json` 的存档期、重建 `openrouter-weekly.json`。用到的存档时间戳写在脚本顶部。 |

代码：解析在 `server/ai-token-sources.mjs`（时间序列）与 `server/ramp-ai-index.mjs`（Tokenomics 表），只用 Node 内置模块；测试 `scripts/ai-token-economics.test.mjs`；页面换算在 `series.ts`（测试 `series.test.ts`）。

## 失败处理

- 四个来源（Ramp Tokenomics、Ramp 月度、OpenRouter、Epoch）互不影响：哪个抓取或解析失败，就跳过它、保留旧文件，其余照常写入并提交；脚本最后以非零状态退出，Action 在提交成功部分之后报红。
- 解析函数在结构对不上时抛错，不返回残缺数据；Ramp 月度序列变短时拒绝覆盖。
- 只在数据真的变了时写文件（`retrievedAt` 不算），没有新数据就不提交、不部署。
- Tokenomics 同一周：数字没变保留旧记录（含存档出处）；Ramp 修订了数字则换新数并写 `revisedAt`。
- 页面刷新失败：继续显示已保存数据，并提示。

## 口径提醒

- **Ramp 样本**：使用 Ramp 的美国企业，Token 数据更窄，只含用 Ramp Token 支出管理产品的企业。新客户接入会抬高用量和花费的绝对值（2025 年初每周花费只有几万美元），所以页面上的用量 / 花费图默认看近一年、以区间首日为 100；花费 ÷ 用量得到的单价不受样本扩张影响。花费按 API 标价折算，不一定是实际账单。
- `tokenUsage`、`tokenSpend` 覆盖 Ramp 样本内全部模型供应商；`price.combined` 与逐日数据只覆盖 OpenAI + Anthropic。逐日数据与 Tokenomics 表同一口径（已核对 2026-09-13、10-11 两期的三组价格到分），所以价格图在 2026-10-11 之后接上表里各期的点。
- 2026-10-23 当周 Ramp 修订过：10-28 的存档为综合价 0.59 / 0.77 美元，10-31 起为 0.56 / 0.76，取修订后的数。
- **OpenRouter**：开发者中转渠道，偏向低价和开源模型，不含 OpenAI、Anthropic 自家渠道。2024-09-09 之前的周只有 2025-03 / 06 两版旧存档，比后来的版本低 2%–15%（统计口径变过），图上画「换口径」线；2025-03 之前的存档图只有前若干名、没有「其他」，合计不是总量，没用。自 2026-08-31 起总量含「显著的 BYOK 流量」，`organic` 为不含的数。开发商份额只有每周前 9 名，不在前 9 名的周是缺口；2025-11-30 之前的份额按周日起算，之后按周一。每条记录的 `vintage` 写明来自哪版存档或哪天的接口。
- **Epoch AI**：数据只到 2025-02；每个点是当时达到门槛的最便宜模型（按发布日期），两点之间价格不变。
- **收入**：年化收入（run-rate）≠ 会计年度收入；Anthropic 按总额、OpenAI 按净额确认经云平台的销售，直接比较会高估 Anthropic。OpenAI 2026 年 9 月底有「接近 700 亿」（按 Anthropic 口径换算）与「约 500 亿」（自身口径）两种说法，只画后者。预测、目标、聚合网站估算不收。
- 2026-11-28 手工刷新：Anthropic 财务改用招股书数字（经雅虎财经等报道交叉核对，SEC 原文需带联系邮箱的 User-Agent 才能下载，未下载）；价格变化核对了 OpenAI、Anthropic 官方价格页；无法找到原文的对话内容已删除或仍标「对话所述」。

## 产业链数据（industry.json）

- 结构：`points`（实体 × 指标 × 日期 × 数值，`kind: "guidance"` 为指引，不进实际值走势）、`funding`（融资轮）、`pricing`（推理平台标价）、`commentary`（定性表述）。OpenRouter 的来源分组、各家绝对量、第一名轮换在 `openrouter.ts`（测试 `openrouter.test.ts`）；查询与换算在 `industry.ts`（同比、年化增速、Token 量折算为「万亿 / 月」、资本开支加总），测试 `industry.test.ts` 会检查每条都有 http 出处、日期合法、关键序列覆盖到最新季度。
- 季度数据按**日历季度**记，`date` 为季末日；微软（财年截至 6 月）、Oracle（5 月）、Snowflake（1 月）、阿里巴巴（3 月）在 `period` / `note` 写原财年季度。Oracle 按季末月份对应，最新一季是截至 8 月的季度。
- 页面上的增速、倍数、合计（积压订单合计、四大云资本开支同比、每百万 Token 收入等）都从数据算出；新增一季时追加 `points`，页面文字里的数字会跟着变。少数说明性文字写了具体年份与数（如「Oracle RPO 2025 年 8 月从 1,380 亿跳到 4,550 亿」），属于历史事实，不随更新变化。
- 更新节奏：每季财报季（1 月底、4 月底、7 月底、10 月底；Oracle 在 3、6、9、12 月中；Snowflake 在 2、5、8、11 月底）后补一季；未上市公司在有新融资或公告时补。
- 已知缺口：Oracle FY27Q2（截至 2026-11）待 12 月中发布；微软 2026Q3 资本开支有转写冲突（45.2 vs 5.2，取 45.2）；OpenAI 年化收入 9 月底有 500 亿（公司对投资者口径）与 680 亿（早先报道）两种说法，只画 500 亿；Baseten 没有公布美元收入。

## 考察过但没用的数据

- Ramp 页面的 `modelShareCurated`（各型号支出份额）：只有按州、行业、规模、融资状态切分的数，没有全部企业的合计，无法画总体走势。
- 2024-12 及更早的 OpenRouter 存档图：只有前若干名模型、没有「其他」，加起来不是总量。
- OpenAI / Anthropic 官方 API 标价的完整历史：工作量大且与「实付单价」不是一回事；页面用 Epoch（同等能力最低价）和 Ramp（实付均价）两条连续序列代替，近期标价变化仍在第五节手工列出。
