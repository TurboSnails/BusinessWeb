# 全市场选股与财务库：美股先行，再到港股、A 股

模式：标准。理由：新增数据脚本、GitHub Actions 工作流和外部数据源，新增页面与路由，涉及数据与前端两层；不涉及认证、支付、数据库和破坏性迁移。

状态：设计稿第 2 版（2026-12-19，任务 BW-MKT-01 返修第 1 轮），只有文档，尚未实现。三项升级的总索引、全局开发顺序、许可矩阵、用户决定与范围变化见 `docs/superpowers/specs/2026-12-19-market-data-upgrade-design.md`。同批另有 `upgrade-chart-workbench`、`add-disclosure-feed` 两个变更。

需求来源（调度者转述用户原话）：站点要往商业投资平台靠，对标理杏仁、Koyfin、Finviz；全市场选股和财务库要覆盖全市场，能自定义条件、能比较、能导出。

## Why

- A 股已有全市场选股器（`/invest/fundamental-quant`，`screen-cn.json` 覆盖 5,583 只上市股票，截面日 2026-11-26），但它是因子研究工作台：每月在本机用 factorlab 数据包生成一次，条件只有 13 个因子和 8 套预设，GitHub Actions 上跑不了。
- 美股、港股只有研究池：证券主数据 1,686 只（A 股 833、港股 258、美股 595），DCF 预填库 683 家有 5 年年报原值。研究池之外的公司查不到财务数据，也不能按条件筛选。
- 全站没有跨公司的比较表，也没有导出功能。读者想做 Finviz 式的筛选（市值 > 100 亿美元、市盈率 < 20、营收同比 > 10%）做不到。

## What Changes

- 新页面 `/invest/screener`「全市场选股」：按市场切换（`m=us|hk|cn`），条件可组合，列可选、可排序；最多 5 家并排比较；当前筛选结果（跨页全部行）导出 CSV。条件、排序、列和比较名单都写进网址。
- **MVP 只交付美股 SEC 财务列**：财报取 SEC EDGAR companyfacts（SEC 明确允许自由使用），约 30 个不需要股价的指标（利润、现金流、资产负债、增长、利润率、ROE、负债率），规模用营收或封面「公众流通市值」筛选。
- **估值倍数列默认关闭**：本轮没有找到条款允许公开再展示的免费美股报价源（Yahoo 条款禁止自动化采集与建库），市值、PE、PS、PB、EV/EBIT、股息率等不入库、不导出、不展示，口径先冻结，等许可门槛 `LIC-USQ` 通过再开。这是总索引第 7 节列出的范围变化。
- 发行人（CIK）与证券（代码）分开建模：逐类别股数、ADS 比例、未上市类别转换比、拆股基准、汇率日、TTM 期间匹配、同日修订排序、缺项行为逐项冻结在 design 第 4.1 节；估值在前端按已发布的逐类别结构计算（两种许可模式共用）。
- 新数据文件 `public/data/screener/us-fundamentals.json`、逐类别证券结构 `us-securities.json`，持久状态 `data-raw/screener-us/edgar-state.json`（连续水位、逐 accession 状态、冷启动进度，≤ 512 KB）；新工作流 `.github/workflows/screener-us.yml`，在 SEC 每日索引落地之后单独运行，重叠窗口重扫、终态不重新入队、重跑幂等；冷启动用 SEC 夜间批量文件并补齐快照到水位的缺口。DCF 预填库里已有的 SEC 解析逻辑抽成共用模块 `scripts/lib/sec-facts.mjs`。
- 分期：MVP 美股财务列；MVP+ 美股估值列（`LIC-USQ`）；V2 港股（港股通 + 恒生综合成分约 600 家，标「有限覆盖」，`LIC-HK`）；V3 A 股（`LIC-CN`，单独取数，不读 `kpl-disclosure` 的子集存档，覆盖率分母用交易所独立清单核对的基线）；V4 财务历史（先实测体积）。每个采集任务开工前先过许可门槛。

## 不做什么

- 不替代 `/invest/fundamental-quant`：因子证据、回测、前推都留在那里，两页互链。
- 不给综合打分、不出「推荐」名单。预设只是一组公开的筛选条件。
- 不做实时行情、盘中筛选、技术形态筛选（A 股技术选股已有 `/ths-mood/screener`）。
- 不用 GICS、HSICS 这类需要授权的行业分类做公开展示。美股用 SEC SIC 代码归并的大类，并注明口径。
- 不做时点（PIT）财报版本：选股器只给最新数据，回测级 PIT 数据仍由 factorlab 负责。
- 不购买付费数据。

## Impact

- 新增：`src/features/screener/`、`src/pages/Screener.tsx`、`scripts/screener-*.mjs`、`scripts/lib/screener/`、`scripts/lib/sec-facts.mjs`、`public/data/screener/`、`.github/workflows/screener-us.yml`（港股、A 股各自的工作流在门槛通过后再加）、`docs/research/data-licensing-<日期>.md`（许可记录）。
- 修改：`src/App.tsx`、`src/data/siteMap.ts`（及其按顺序断言的测试）、`src/utils/seo.ts`、`scripts/prepare-pages.mjs`、`scripts/lib/dataset-specs.mjs`、`scripts/data-freshness-check.mjs`、`scripts/dcf-prefill.mjs`（只改成 import 共用模块，输出不变）、`scripts/data-commit-gate.mjs`、`server/functions/cron-dispatch.js`、`vercel.json`（准点派发）、`docs/data-maintenance.md`。
- 部署预算：每个营业日至多一次数据提交，经 `deploy-branch.yml` 的 60 分钟节流后合入其他数据批次，Vercel 预计每天多 0～1 次部署。
- 仓库体积：预算区间为三市场合计每年约 15～40 MB（现有打包约 471 MB），按仓库里同类文件实测的打包后增量比例（每版约为原始大小的 1.5%～5.2%）推算；上线前后先实测 JSON / gzip 大小、连续版本的 git 增量、CI 耗时与冷启动覆盖率，超预算先缩历史或改分片，见 `design.md` 第 3.4 节。
- 现有页面不受影响；回滚按「停写 → 回滚入口 → 清理生成文件 → 两站核对」四步，见 `design.md` 第 6 节。
