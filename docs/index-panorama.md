# 指数全景（/index-panorama/）

125 只指数：103 只 A 股宽基、行业与主题指数（含申万一级行业），另有港股 19 只（恒生系列，只收有场内 ETF 跟踪的）、美股 3 只（标普500、纳斯达克100、道琼斯工业）宽基作跨境对照的点位、PE/PB/股息率等历史分位与走势，有首页（`#/panorama`）和详情（`#/index/<代码>`，如 `#/index/000300.SH`），图表带十字参考线（鼠标移到绘图区左右轴边距时吸附当前可见区间的首/末真实观测），15 只指数有原站 EPS。详情默认打开「位置全景」页签，展示滚动分位与位置象限，可按天/按周/按月显示；时间段是公共参数（最多 6 段），同时作用于位置象限、分位走势和统一分位，可在象限上点一个点或在分位走势上拖选来添加；象限可局部放大，分位有 10 年窗口。详情另有「每日择时与指数共振」。首页全景榜有 PE 分位、PB 分位两列，可按任一列排序；顶栏有「资金」入口（站内去 ETF 资金净流入页）；页面上导入的 CSV 保存在本机浏览器，下次打开自动套用。估值主图可叠加同日收盘点位。详情页在图表后有「相关 ETF」区块：把直接跟踪本指数的产品和只是主题相关（跟踪其他指数）的产品分开列出，给出基金代码、名称、交易所、实际跟踪指数、官方来源链接（新窗口打开）与核验日期，可复制代码，也可打开本站网格详情；没有核实到直接产品就明说没有。首页榜单只给有直接 ETF 的指数显示「ETF n」入口，n 由目录动态计算，主题相关产品不计入。页面是独立的静态应用（原生 JS + 本地 ECharts），打开时不联网取数，数据全部在 `data-bundle.js` 里，由 `bundle-pack.js` 在页面加载时无损还原。

入口：投资 › 指数与基金 ›「指数估值」，页面顶部外层页签条（指数估值 / 指数全景 / 今天几星，由站点地图 `tabOf: /invest/index-valuation` 生成）里的「指数全景」；指数估值页开头「相关页面」也有链接；地址 `/index-panorama/`（须整页打开，不要走 SPA `navigate`）。源码与刷新管线来自朋友仓库同构目录，本站独立维护发布副本。

## 上游同步

同步基准见 `tools/index-panorama/.friend-commit`，下次从该文件记录的提交开始三方合并。

**2026-12-19 同步到朋友 `9b7a7f3a`**（上一次是 12-05 的 `90117d3d`）：合入他 20 个指数全景提交，即宽基谱系补 8 只、恒生系列补 16 只、纳斯达克综指换成纳斯达克100、删去上证A指与上证B指（103 → 125 只），以及位置全景改版、每日择时与共振、PB 分位列、首页精简、CSV 导入持久化、「资金」入口；数据修正包括恒生 IPS 成交额原始数据随夜间刷新提交（不修约 12-29 会拦下夜间发布）、上证380 PE 改用中证序列、深证成指与创业板指自算换手率补到 2016-12-05。压缩后的数据包约 20.5 MiB，离 Cloudflare Pages 单文件 25 MiB 上限还剩约 4.5 MiB，再加指数前先估算体积。

- 本站保留的改动：页面标题、描述与分享标签；返回投资目录的面包屑；PE 分位默认窗口取自站内指标注册表（`indicator-registry.js`）；中证 45 天回看重抓；「资金」改指向本站 `../lab/etf-flow`（相对地址，Pages 子路径下也能用）。
- 数据合并：源数据以他的为准；我们每晚刷新留下、他没有的按日期快照全部保留（这些快照会被逐个读入，每个是一天的观测）；`data/store` 下的历史表逐格取有值的一边（中证 11-12 补发的 PE 用我们的，2016-12-07 的换手率用他的），两边都有值时用他的；换手率表最近几天按他的新算法；删去的三只指数的文件一并删除。之后在本机用离线模式重新生成数据包，全部门禁通过，与他发布的版本相比没有任何字段丢观测。
- 没有合入：Worker 在北京时间 20:30 准点触发刷新（他的代码触发的是他的仓库；本站要用需配自己的 GitHub 令牌并重新部署 Worker），以及独立的性能检查工作流。

本次合并中，399976.SZ、399989.SZ、399997.SZ 的 PE 从 domestic 切换至新入库的中证序列。两边均为中证 peg，同日逐值一致，分别为 2,809、2,809、2,788 个观测。

## 目录

| 路径 | 内容 | 是否公开 |
|---|---|---|
| `tools/index-panorama/` | 源目录：前端源码、数据管线（`fetch_data.py`、`providers/`、`refresh_runner.py`）、测试、刷新需要的缓存（`data/store`、`data/providers`）、数据口径报告（`reports/`） | 否 |
| `public/index-panorama/` | 发布目录：只有页面运行需要的 20 个文件（`index.html`、css/js（含图表端点吸附 `chart-edge.js`、ETF 区块 `etf-view.js`、位置全景、每日择时 `timing.js`、「资金」入口 `fund-link.js`、指标注册表与 `bundle-pack.js`）、`assets/echarts.min.js` 与许可、`etf-catalog.js`、`data-bundle.js`），白名单见 `PUBLIC_FILES` | 是，随站点构建 |
| `tools/index-panorama/etf-catalog.js` | 已核实的相关 ETF 目录（`window.PANO_ETFS`，schemaVersion 1），由 ETF 目录维护者生成；研究底稿与原始抓取不公开 | 发布副本公开 |
| `scripts/index-panorama-sync.mjs` | 源目录 → 发布目录：白名单复制、数据包校验、拒绝退化；`check` 核对两边一致 | — |
| `.github/workflows/index-panorama.yml` | 工作日定时刷新 | — |

左侧投资菜单引用 `/invest-menu/menu.{css,js}`，与 `/train/` 共用；菜单内容来自站点地图，改了 `siteMap.ts`、`deskIcons.ts` 或 `investMenu.css` 后运行 `node scripts/build-invest-menu.mjs` 重新生成（`scripts/build-invest-menu.test.mjs` 会发现没同步）。

`data-bundle.js` 只在 `public/index-panorama/` 提交一份；源目录里的副本被忽略，刷新前用 `npm run index-panorama:restore` 解包为 Python 管线读取的原格式。发布时校验压缩往返是否逐值一致，`check` 比较解包后的数据。前端代码改在源目录，再 `npm run index-panorama:publish`；`npm run test:scripts` 里的检查会发现两边不一致。

## ETF 目录

`etf-catalog.js` 的格式：`window.PANO_ETFS={schemaVersion:1,verifiedAt,indices:{<指数代码>:{name,notes,benchmarkAliases?,products:[{code,name,exchange,relationship,benchmarkCode,benchmarkName,sourceUrl,sourceTitle,verifiedAt,relationNote?}]}}}`。

- `relationship` 只有 `tracks`（直接跟踪本指数）和 `related_theme`（主题相关，跟踪别的指数）。例如中证全指通信（000994）的通信设备 ETF 跟踪的是别的指数，只能标 `related_theme`。
- 本地代码与官方跟踪指数代码不一致时（如 `DJI.US` 与上交所登记的 `DJIA`），在指数条目上写 `benchmarkAliases: ['DJIA']`，产品的 `benchmarkCode` 保留官方原码。
- 发布脚本校验：每条都要有 https 官方来源和核验日期；`tracks` 的 `benchmarkCode`（去掉 `.SH/.CSI` 等后缀）必须等于该指数代码或其 `benchmarkAliases`；指数代码必须在数据包里；同代码不能重复。任何一条不合格整次发布失败。
- 前端再兜底一次：缺字段或非 https 的条目不展示，只在区块底部说明“n 条未展示”；`tracks` 但基准不一致的按相关主题展示并注明实际跟踪指数。
- 只列事实，不展示收益、不排序推荐、不接买卖。

## 数据刷新

依赖（一次性）：Python 3.12、Node 24。

```bash
python3 -m venv .venv && .venv/bin/pip install -r tools/index-panorama/requirements-ci.txt
.venv/bin/python -m playwright install chromium        # 只有抓原站 EPS 时需要
```

```bash
npm run index-panorama:restore                         # 取回上一版数据包（runner 门禁要和它比较）
.venv/bin/python tools/index-panorama/refresh_runner.py --mode online             # 正式刷新
.venv/bin/python tools/index-panorama/refresh_runner.py --mode online --skip-eps  # 不抓原站 EPS，沿用已提交的 raw
.venv/bin/python tools/index-panorama/refresh_runner.py --mode offline --skip-eps # 不联网演练
npm run index-panorama:publish                         # 校验并发布到 public/index-panorama
npm run index-panorama:check
```

runner 在隔离目录中执行以下步骤。

1. **S1 行情与中证。** `fetch_data.py` 更新腾讯与申万行情、国证成交额与成交量及自算换手率，再更新已有中证缓存的指数。
2. **S2 Domestic。** 重建国内外指数估值缓存，校验失败时沿用上一版。
3. **S3 Supplemental。** 更新中证和国证快照、恒生及欧美补充数据，校验失败时沿用上一版。
4. **S4 原站 EPS。** 用 Playwright 采集并校验重采样后的序列。
5. **S4b 成分股财报。** 用中证成分权重和东方财富财报计算整体法 ROE 与 TTM 归母净利润，保留达到覆盖要求的报告期。
6. **S5 生成最终包。** `fetch_data.py --enrich-only` 合并行情缓存与 domestic、supplemental、original_eps、constituent_fin。
7. **S6 门禁与复算。** 检查结构、名册、字段观测、日期、选源及原站 EPS 与原始数据的一致性，并运行复算审计。
8. **S7 替换源数据。** 备份后逐文件原子替换，最后替换数据包，失败时回滚。

退出码 0 表示全部成功，10 表示通过门禁但部分来源沿用旧缓存或跳过 EPS，20 表示刷新失败，3 表示另一次刷新正在进行。报告写入 `tools/index-panorama/reports/refresh/last-refresh.{md,json}`。

不要直接跑在线全量 `fetch_data.py`（会把 50 多列 PE/股息率的选源从 domestic 切到中证），也不要用 `fetch_data.py --collect-providers`（不会保存 domestic.json）。细节见 `tools/index-panorama/reports/remote-refresh-readiness.md`。

测试使用 `(cd tools/index-panorama && ../../.venv/bin/python -m unittest discover -s tests -p "test_*.py")`、`node --test tools/index-panorama/tests/*.test.cjs` 与 `node --test scripts/index-panorama-sync.test.mjs`。

## 定时任务

`.github/workflows/index-panorama.yml`：周一至周五 UTC 12:30（北京时间 20:30），也可手动运行（可选跳过 EPS）。
GitHub 的定时触发常延迟：2026-12 上旬到中旬的 10 次运行都晚了 5 到 17 小时，常到次日才更新。朋友改由 Worker 准点调用 `workflow_dispatch`，本站尚未采用（见「上游同步」）。

- 运行环境固定 `ubuntu-24.04` + Python 3.12：`ubuntu-latest` 已指向 26.04，而 `playwright==1.55.0` 的 `install --with-deps` 不支持该系统（首次手动运行 43836609715 在安装依赖步骤失败）。以后要换系统，先确认 Playwright 版本支持再一起改。
- 同组 `concurrency` 不并行；`permissions: contents: write`；超时 45 分钟。
- 大且可重新下载的 raw（`domestic_raw` 非 `accum_*`、`supplemental_raw/shiller`）不入库，用 `actions/cache` 保留；缓存未命中时在线重下（本机冷缓存实测约 6.5 分钟）。
- runner 退出 0 或 10 才发布；发布脚本再次校验并拒绝“指数减少、字段末日回退、整列消失、区间内丢失旧观测”。失败时丢弃全部改动，线上保留上一版。
- 数据包的实际观测和上一版相同（休市、来源没更新）时不提交，不产生部署。
- 提交只包含 runner 的白名单（`--print-commit-paths`）和 `public/index-panorama`。
- 退出 10 记为警告（成功），20/3 或发布失败记为失败；报告写进运行 Summary 并上传为 artifact。

**部署**：工作流用 `GITHUB_TOKEN` 推送到 `main`。这样的推送不会触发别的 GitHub workflow，但 Cloudflare Pages 的 Git 集成照常构建（已核对：`github-actions[bot]` 的数据提交如 `bcbb2258`、`aeacbe76` 都有 Cloudflare Pages 成功检查）。所以不需要 Cloudflare API Token 或 Deploy Hook。部署是否成功，以该提交的 Cloudflare Pages 检查和线上 `/index-panorama/data-bundle.js` 的 `asOf` 为准。

## 数据口径（摘要）

页面里每个字段都标了来源、单位、频率和实际日期，各字段日期独立，不当作同一天。

- PE 主要来自中证官网日频；本地 PE 已核实，不为了对齐原站数字而修改。
- 原站 EPS（李神奇数据网）的计算口径未核实，按周采样（每 5 个交易日取 1 点），与 PE 只并列展示，不互相换算；原站每天的采样网格会平移，runner 用同源整份历史替换并加门禁。
- 原站 EPS 依赖 Playwright 匿名打开原站页面读取。GitHub 美国 IP 能否访问、原站会不会改版，都需要真实运行确认；抓取失败时沿用旧 raw，结果记为部分成功。
- 成分股财报覆盖达标时按整体法自算 ROE 和净利润，目前覆盖 931719。深证成指及创业板指的换手率可用国证成分数据自算，覆盖与选源见详情。
- 完整口径见 `tools/index-panorama/README.md` 与 `reports/` 下的口径报告。
