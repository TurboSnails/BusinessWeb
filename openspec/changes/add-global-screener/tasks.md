# 任务

全局顺序与依赖见总索引第 5 节。同一时间只有一个写入者；每个任务完成后由不同的执行者审查，验证以命令输出为准。任务编号 `SCR-n` 在总索引里引用。

## SCR-1 契约与 SEC 共用模块

- 允许写：`src/features/screener/types.ts`、`src/features/screener/__fixtures__/`、`scripts/lib/sec-facts.mjs`（新）、`scripts/lib/sec-facts.test.mjs`、`scripts/dcf-prefill.mjs`（只改为 import）、`scripts/lib/screener/fields.mjs`、`scripts/lib/dataset-specs.mjs`、`package.json` 的 `test:scripts` 列表
- 依赖：无（需用户先回答总索引问题 1、5、7）
- [ ] 1.1 按 design 第 4.1 节写 `types.ts` 与字段清单，加「两边键名一致」测试
- [ ] 1.2 把 `dcf-prefill.mjs` 的 SEC 解析抽到 `sec-facts.mjs`；用录制响应验证 `dcf-prefill` 输出逐字节不变
- [ ] 1.3 外壳登记 `screener/us-fundamentals.json`、`screener/us-quotes.json`
- 验收：`npm run test:scripts`、`npm run typecheck`、`npm run lint`

## SCR-2 美股财报管线

- 允许写：`scripts/screener-us.mjs`、`scripts/screener-us.test.mjs`、`scripts/lib/screener/**`、`scripts/fixtures/screener/**`、`scripts/fetch-sec-tickers.mjs`、`data-raw/sec-tickers/`、`public/data/screener/us-fundamentals.json`
- 依赖：SCR-1
- [ ] 2.1 股票池：SEC 交易所代码表全量保留 NYSE / Nasdaq / Cboe，标 `SHELL`
- [ ] 2.2 EDGAR 每日索引增量：只重取当天有 10-K / 10-Q / 20-F / 40-F / 6-K / 8-K（Item 2.02）的公司；缓存缺失时全量
- [ ] 2.3 TTM、增长、标记位；多类股合计；IFRS 科目映射
- [ ] 2.4 节流 5 次/秒、403 即停、整份失败不写文件
- [ ] 2.5 本机首跑（`SEC_USER_AGENT` 由用户在本机设置，代码不写联系方式），产出文件并做 design 第 5 节的原件核对 1～3
- 验收：`npm run test:scripts`；核对表作为附件放 `docs/research/screener-us-check-<日期>.md`

## SCR-3 美股行情与工作流

- 允许写：`scripts/screener-us-quotes.mjs`（或沿用 `portfolio-prices-yf.py` 写法的 Python 脚本）、对应测试、`.github/workflows/screener.yml`、`scripts/data-commit-gate.mjs`（加入工作流名单）、`scripts/data-freshness-check.mjs`、`scripts/lib/workflow-outputs.mjs`（如需）、`docs/data-maintenance.md`、`public/data/screener/us-quotes.json`
- 依赖：SCR-2
- [ ] 3.1 Yahoo 批量 + 东财后备，行级 `date` 按纽约交易日
- [ ] 3.2 工作流：纽约收盘后一次（Vercel Cron 准点派发 + GitHub 排程兜底，沿用 `cron-dispatch`），财报增量与行情同一次提交；接时间戳闸门
- [ ] 3.3 巡检加两项；`data-maintenance.md` 补「全市场选股」一节和部署预算表一行
- 验收：`npm run test:scripts`；手动触发一次工作流，核对产物日期与提交数

## SCR-4 选股器页面

- 允许写：`src/features/screener/**`、`src/pages/Screener.tsx`、`src/pages/Screener.test.tsx`、`src/App.tsx`、`src/data/siteMap.ts`、`src/data/siteMap.test.ts`、`src/components/SectionChrome.test.tsx`、`src/utils/seo.ts`、`scripts/prepare-pages.mjs`、`src/features/fundamental-quant/` 页首互链一处
- 依赖：SCR-1（可用夹具先做，不必等 SCR-3）
- [ ] 4.1 `metrics.ts` 价格派生指标与单测（含亏损、币种折算、过期）
- [ ] 4.2 条件解析与网址往返（`f`、`sort`、`cols`、`cmp`、`page`）及单测
- [ ] 4.3 结果表、选列、分页；比较视图；CSV 导出
- [ ] 4.4 路由、导航、SEO、Pages 静态入口
- [ ] 4.5 桌面 1440 与 390 宽实操验收（design 第 5 节），截图人工看
- 验收：`npm run typecheck`、`npm run test`（全量）、`npm run lint`、`npm run build`、`npm run build:pages`

## SCR-5 港股（V2，等问题 6）

- 允许写：`scripts/screener-hk.mjs`、`scripts/lib/screener/hk-*.mjs`、测试与夹具、`public/data/screener/hk-*.json`、`screener.yml`、`src/features/screener/`（市场切换与报告币种提示）
- 依赖：SCR-4
- [ ] 5.1 港交所股票池 → 港股通 + 恒生综合成分；东财 F10 财报；腾讯 / 东财行情
- [ ] 5.2 只重取披露易上当天有业绩公告的公司（与 `add-disclosure-feed` 的港股抓取共用解析）
- [ ] 5.3 随机 20 家与年报原件核对

## SCR-6 A 股（V3，等问题 1）

- 允许写：`scripts/screener-cn.mjs`、`scripts/lib/screener/cn-*.mjs`、测试、`public/data/screener/cn-*.json`、`screener.yml`、`src/features/screener/`
- 依赖：SCR-4
- [ ] 6.1 复用 `data-raw/kpl-disclosure/days/` 的当日估值快照与 `RPT_LICO_FN_CPD`
- [ ] 6.2 与 `screen-cn.json` 重叠字段（市值、PE、PB）抽 30 只交叉核对

## SCR-7 财务历史分片（V4，等问题 5）

- 允许写：`scripts/lib/screener/history-*.mjs`、`public/data/screener/history/<市场>/<分片>.json`、`src/features/screener/`
- 依赖：SCR-2、SCR-5、SCR-6
- [ ] 7.1 先在临时分支上量一周体积，再决定分片粒度（按公司或按主键哈希 256 片）
