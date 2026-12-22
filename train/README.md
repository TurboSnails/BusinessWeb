# Train 策略

朋友项目 [danielmoorelumestory/BusinessWeb](https://github.com/danielmoorelumestory/BusinessWeb) 里 `notes-site` 的 ETF 复盘实验页（他线上的 `/note/lab/etf-review/`），连同它链到的网格列表、网格计算器、网格详情、分钟线几页，**原样同步**到本站，改名「Train 策略」，入口在「投资 → 观察盘」。

- 线上地址：`/train/`（会跳到 `/train/lab/etf-review/`）；旧地址 `/etf-review` 自动跳转过来。
- 旧版 React 复盘页保留在 `/etf-review/legacy`（不在导航里），只用来导出旧的本机笔记。两边的存储格式不同，不能自动迁移。
- 同步基准：`.friend-commit` 记录的提交。原样副本在提交 `e295f678`，本地改动都在它之后，`git diff e295f678 -- train/` 就能看到。
- 2026-12-19 同步到朋友 `9b7a7f3a`：网格详情加「指数位置全景」链接（`src/lib/etf-index-link.ts`，关联表 `train/src/data/etfIndexLinks.json` 由他的 `scripts/etf-index-links.mjs` 联网生成，这里只同步结果，指数清单与本站指数全景一致，都是 125 只）；换手率副图改为单日值，不再做 21 日加权。没有同步他 Worker 里的「北京时间 20:30 触发指数全景刷新」（`index.ts`、`wrangler.jsonc`），它触发的是他的仓库。

## 目录

保持朋友仓库的目录结构，这样他源码里的相对引用（`../../../src/data/...`、`../../../scripts/etf-technical.mjs`）不用改：

```
train/
  notes-site/              Astro 子站（他的 notes-site 的子集）
    src/pages/lab/...      etf-review、grid-trading 系列页面
    src/lib/...            页面依赖的模块
    workers/grid-trading-sync/   Worker 源码（我们部署自己的一份）
    theme/palette.mjs      【本站新增】构建时换色、改名
  src/data、src/utils、scripts/etf-technical.mjs   他主仓库里被这些页面引用的文件
```

## 本地改动（重新同步后要再做一遍）

| 文件 | 改了什么 |
|---|---|
| `notes-site/astro.config.mjs` | base / outDir 由构建脚本注入；注册 `theme/palette.mjs` 插件 |
| `notes-site/src/lib/endpoints.ts` | 固定地址改成两个数据源，可切换；配了 `PUBLIC_TRAIN_SYNC_ENDPOINT` 默认「我们的」，没配默认「朋友的」 |
| `notes-site/src/layouts/Base.astro` | 页头、面包屑、同组切换条、页脚换成主站样式；数据源切换；左侧投资菜单（引用主站 `invest-menu/menu.{css,js}`，由 `scripts/build-invest-menu.mjs` 生成） |
| `notes-site/src/styles/our-theme.css` | 【新增】主站色板、字体，覆盖 Tailwind 颜色变量；左侧菜单布局、页签与标题字号 |
| `notes-site/src/pages/index.astro` | 【新增】`/train/` 跳到 Train 策略 |
| `notes-site/src/pages/lab/etf-review/index.astro` | 页面标题改「Train 策略」；分析报告链接用 `NOTES_SITE` |
| `notes-site/src/pages/lab/grid-trading/saved.astro` | 分析报告链接用 `NOTES_SITE` |
| `notes-site/src/lib/etf-catalog-special.ts` | 写死的 `/note/` 前缀改为跟随 base |
| `notes-site/workers/grid-trading-sync/wrangler.jsonc` | Worker / D1 改名，换我们自己的库 |
| `notes-site/workers/grid-trading-sync/tsconfig.json` | 去掉 `extends`、写成独立配置（朋友原文继承他仓库根的 tsconfig，本站 train/ 下没有；也不能继承 notes-site 的，CI 不装 Astro） |
| `notes-site/workers/grid-trading-sync/vitest.config.mjs` | 【新增】Worker 测试独立配置；`npm run test:train-worker`（在 train/ 下运行；要先装 notes-site 依赖），Pages 工作流在构建后运行 |
| `notes-site/workers/grid-trading-sync/src/tr-bars.ts` | 【新增】择时比值里的 ETF（159915、510880）按分红比例复权：不复权 + 前复权两份合成，相对路径引用主仓库 `scripts/lib/proportional-adjust.mjs`（同一份算法，不复制）；测试 `tr-bars.test.ts` |
| `notes-site/workers/grid-trading-sync/src/plan-alert.ts`、`index.ts` | 择时比值 ETF 从腾讯后复权（`hfq`，加法复权）改为 `tr`：`RATIO_HFQ_SYMBOLS` → `RATIO_TR_SYMBOLS`，`planBars` / 日线缓存 / 预取按 `tr` 取两份合成（缓存键随之变成 `:tr`），实时价仍按涨跌幅接上；`planBars` 导出供测试。买卖标的、指数不变（L-095 第 8.4 节） |
| `notes-site/src/lib/grid-trading.ts` | `getHfqCandles` → `getTrCandles`（不复权 + 前复权合成，缓存前缀 `grid-trading-candles-v4:tr:`，清掉旧 `hfq:` 缓存）；`downloadCandles` 的 `fq` 改为 `'qfq' \| ''`；窄屏（<600px）成交量副图纵轴刻度改短写（`8630万`、`0.86亿`），避免左边距截断 |
| `notes-site/src/lib/etf-index-link.ts` | 指数全景地址原文写死 `/index-panorama/`，改为由 Train 的 base 去掉末尾 `train` 得到主站根（GitHub Pages 为 `/BusinessWeb/index-panorama/`）；测试补 Pages 情形 |
| `notes-site/src/pages/lab/grid-trading/detail.astro` | 择时比值改用 `getTrCandles`；方案卡片的收益统计（全历史累计 / 年化 / 回撤 / 卡玛、逐年、「卡玛最优」）改用按分红比例复权日线，取不到时退回前复权并在口径说明里注明。K 线、网格价位、成交价、图上买卖点、当前持仓徽章仍用前复权 |

页面里其余的「ETF 复盘」字样、写死的 Tailwind 颜色，**不改源码**，由 `theme/palette.mjs` 在构建时统一替换：

- 换色：slate → 主站暖灰；sky / blue / indigo → 主站绿 accent；red → 涨；green → 跌；amber / orange → 暖色。色值对齐 `src/index.css :root`。主站色板变了，就改 `OUR_RAMPS`，再重新生成 `our-theme.css` 里的 Tailwind 变量表（`tailwindVarOverrides()`）。
- 改名：`RELABEL` 表。

测试：`node --test scripts/train-palette.test.mjs`。

## 重新同步朋友的最新版

1. 克隆他的仓库，按依赖清单把 `notes-site/src/pages/lab/{etf-review,grid-trading*}` 和它们引用的 `src/lib`、`src/data`、`src/utils`、`scripts/etf-technical.mjs`、`notes-site/public`、`notes-site/workers/grid-trading-sync` 覆盖到这里（他新增了依赖就一起带上）。
2. 先单独提交原样副本，再把上表的改动做回去。
3. 更新 `.friend-commit`，跑 `npm run build`。

## 数据源

页头「数据源」切换：

- **我们的**：构建时由 `PUBLIC_TRAIN_SYNC_ENDPOINT` 指定，是我们自己部署的那份 Worker。配了它，默认就用「我们的」。
- **朋友的**：`https://grid-trading-sync.danielmoore-b0c.workers.dev`。选这个时，同步的笔记和分组存在他的 Cloudflare D1 里；择时持仓取决于他那边有没有为这个同步密钥配提醒方案。

**2026-11-30 起**：我们的 Worker 已部署在 `https://train-sync.grid-trading-sync.workers.dev`（用户的 Cloudflare 账号，D1 库 `train-sync`），`scripts/build-train.mjs` 在没设环境变量时默认用这个地址，所以线上默认就是「我们的」。旧数据（同步在朋友库里的笔记、分组）不会自动迁过来，页头切到「朋友的」仍能看。

**把 `PUBLIC_TRAIN_SYNC_ENDPOINT` 设为空串时**：默认且只能用「朋友的」，「我们的」选项显示为「我们的（未部署）」并置灰，页面不出提示条，也不向任何占位地址发请求。以前存过「我们的」的浏览器同样按「朋友的」处理。配上地址重新构建后，默认自动回到「我们的」。

手动切换存在浏览器的 `train-data-source-v1` 里，刷新后生效。同步密钥两边通用，但数据各存一份。

## 部署我们自己的 Worker

需要你自己的 Cloudflare 账号（这一步只能你来登录）：

```sh
cd train/notes-site/workers/grid-trading-sync
npx wrangler login
npx wrangler d1 create train-sync          # 记下输出里的 database_id，填进 wrangler.jsonc
npx wrangler d1 execute train-sync --remote --file=schema.sql
npx wrangler deploy                        # 得到 https://train-sync.<你的子域>.workers.dev
# 可选：Telegram 择时提醒
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
```

**已完成（2026-11-30）**：D1 `train-sync`（id 见 wrangler.jsonc）、15 张表、Worker 部署到 `https://train-sync.grid-trading-sync.workers.dev`，地址写在 `scripts/build-train.mjs` 的 `OUR_SYNC_ENDPOINT`，不需要再配构建环境变量。Telegram 两个密钥要用户自己 `wrangler secret put`。改了 Worker 代码后重新 `npx wrangler deploy`（不会自动部署）。`GITHUB_DISPATCH_TOKEN` 不要配，它会去触发朋友仓库的工作流。

## 构建

`npm run build` / `npm run build:pages` 在主站构建完之后会跑 `scripts/build-train.mjs`：第一次构建时在 `train/notes-site` 里执行 `npm ci`，然后用 Astro 构建到 `dist/train`。本地开发用 `npm run train:dev`。
