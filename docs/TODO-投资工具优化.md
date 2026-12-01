# 投资工具优化 TODO

来源：2026-10-07 对 Gemini 的网站优化建议做职业投资人视角筛选，并按体验审查补充。
筛选标准：能否在情绪冲动时改变决策；数据维护成本是否低；是否符合“不盯盘、不预测”。

## 待用户处理（会话里提醒）

- [ ] **因子锁箱确认缺原始财报快照**（2026-12-01 登记）：L-038 / L-043（A 股）、L-045（港股）的锁箱确认，卡在本机 `datapack status` 三个冻结文件 MISMATCH——`factor-data/cn/fin_pit.parquet`、`factor-data/cn/shares_pit.parquet`、`factor-data/hk/fin_pit.parquet`（本机 11-27 重新下载，原快照在用户家里那台电脑）。**用户要做的**：在家里那台电脑的仓库里先跑 `cd research-py && uv run python -m factorlab.datapack status` 确认三个文件是 OK，再 `uv run python -m factorlab.datapack pack --out ~/factorlab-datapack.tar`，把包拷到这台 Mac；或者直接在那台电脑上按 RUNBOOK 跑确认。拿到后：`datapack unpack --force` → `datapack status` 全 OK → 补 A 股行情到 2026-11-30 之后（`cn_update`，不重建 fin_pit）、港股 `hk fetch --refresh` → 解封确认 → 写 LEDGER、因子实验室页面与更新说明。11-30 锁箱窗口已结束，行情这一项随时可补。备选（用户不提供原包时）：解封前写 CLARIFY 改用本机快照重新登记哈希，结论标「快照重建」。

## 投资模块专业审计后续（2026-11-30 登记）

来源：2026-11-30 四路只读审计（估值体系、宏观与仓位信号、数据层、研究流程与信息架构）。已完成的两批见文末「已完成」；其余按顺序做。每项写明要改的文件和验收标准。

### 已完成（2026-11-30 上线，两站按内容核对）

- [x] 港股财报币种：东方财富港股标准化报表 `CURRENCY` 写 HKD，金额实际是人民币（腾讯、港交所、金沙中国三家年报原值核对）；DCF 预填与估值工作台改按人民币→港元折算，港股合理价此前低估约 15%（9569ee837）。
- [x] A+H 股本：`listingKey` 去掉行情名括注（紫金矿业(五百)），H 股用含 H 股总股本（9569ee837）。
- [x] EBITDA 倍数扣净负债与少数股东权益；合理价 > 现价 3 倍不给买入参考价，< 1/3 可信度至多为中（9569ee837）。
- [x] `company-valuations/us.json` 106 家公司名被行业辅锚名覆盖，修脚本变量遮蔽并恢复（9569ee837）。
- [x] 美股上限建议 80% → 70%（按最大回撤 25%）；「我的计划」与观察盘新增三地股票合计 35% 检查线；说明书 v1.3.2（76fadf7d1）。上面 Q2 的 80% 已被取代。

### 第三步：数据底座（先做，后面都依赖它）

- [ ] 3.1 **证券主数据** `public/data/security-master.json` + `scripts/lib/security-id.mjs`：主键 `CN.SH.600519` / `CN.SZ.000001` / `CN.IDX.SH000001` / `HK.00700` / `US.BRK-B`；字段 assetType、exchange、currency、标准名、aliases（全角半角、-U、英文长名）、vendorIds{em,tencent,sina,yahoo}、indexMemberships（NDX 不再当市场）、A/H 对应、ADR 换算比例、多类股归并。替换 scripts/src 里约 26 份各自的代码转换函数。验收：CI 检查所有数据文件的键都能在主数据找到；指数 `000001` 与平安银行不再撞号；`us:HONA`/`ndx:HONA` 重复消失；dcf-prefill 的 10 只 `us:` 与主表 `adr:`/`ndx:` 能关联。（2026-12-01 主体完成，四条验收均已满足；剩余调用点与缺口见下）
  - [x] `scripts/lib/security-id.mjs`（+ `.d.mts`）：主键生成与解析、旧键 `market:code` → 主键（us/ndx/adr 都落到 `US.*`，ndx 只记纳指成分）、东财 secid / 腾讯 / 新浪 / Yahoo 双向换算、别名规范（全角半角、-W/-SW/-U、类别股分隔符）、发行人归并键；`scripts/security-id.test.mjs`。
  - [x] `scripts/build-security-master.mjs` → `public/data/security-master.json`：1715 条（股票 1663、指数 52；研究池 1555、研究池外 H 股 106、历史代码 2）。A/H 152 对（同花顺 A/H 溢价表 151 对 + 同名补充中国联通 1 对），美股/港股两地 11 家（阿里、网易、汇丰等，同名归并），类别股 GOOG/GOOGL、FOX/FOXA、NWS/NWSA；存托凭证比例取 `src/data/details/adr.ts` 的「证券单位」，32 只有比例（拼多多 1 ADS = 4 股，供 4.5 用）。`build-company-index.mjs` 结束时顺带重建（构建与公司行情刷新都会跑）。
  - [x] CI：`scripts/security-master.test.mjs`（`npm run test:scripts`，pages.yml check 任务）检查公司列表、company-index/refs、林奇、估值覆盖层、DCF 预填与摘要、信号台账的全部 `market:code`（去重后约 1 万个）都能在主数据找到；研究池文件同一证券不重复；dcf-prefill 的 10 只 `us:` 关联到 `adr:`（ARM/ASML/MELI/PDD/SHOP）与 `ndx:`（ALNY/ALAB/CRWV/MSTR/RKLB）；指数 `CN.IDX.SH000001`（上证指数）与 `CN.SZ.000001`（平安银行）分开。检查用按当前输入现建的主数据（DCF 预填工作流先于主数据更新，按已提交文件比对会挡部署）。
  - [x] HONA：已是标普500成分，手工研究页迁到 `src/data/details/ndxToSp500.ts`（us 分组），纳指新增名单改为 9 家；`ndx:HONA` 从行情快照、林奇、估值覆盖层、company-index/refs 删除。
  - [x] 26 处换算改用共享模块：开盘啦 9 个脚本（竞价、公告、板块、打板 ×2、排行、个股、时间线、异动、复盘）、同花顺数据中心与 ETF、A 股指数切片、几星指数日 K、国家队、牛熊宽度（腾讯、东财 A 股与港股）、恒指成分池、DCF 预填（Yahoo、腾讯、F10）、财报日历、林奇输入、估值服务交易所、公司走势图。顺带修正北交所 92xxxx 被当沪市、B 股与 ETF 被当深市、中证指数 93xxxx 被当沪市、估值服务把北交所标深交所。
  - [ ] 有意未动的调用点（各有原因，等对应任务一起改）：`ths-cbond-lib`/`ths-cbond.mjs:120`/`kpl-rank-lib:59`（按 .SH/.SZ 后缀判断，本来就对，空后缀回退行为不同）；`kpl-abnormal-lib` exOf（写进 kpl-abnormal.json 的 `ex` 字段，改 bj 会变数据）；`market-mood-lib` boardOf（板块分类不是代码换算）；`collect-market-refresh.mjs:77-82`（每日公司行情刷新，压缩写法、无测试）；`finra-universe` normalizeSymbol、`us-daily-common` normalizeTicker（以 BRK.B 点号为键写进 finra-*/us-* 产物）；`server/stockLookup.mjs` normalizeSymbol 与 `stock-lookup/panels/symbolParse.ts`（个股查询接口契约，北交所有意不支持）；`grid-trading/types.ts` symbolOf（与 Vercel 函数共用，未验证 api 打包引入 scripts/lib）；`candidates/markets.ts` codeKey、`candidates/links.ts:120-135`、`dcf/storage.ts` makeDcfKey（6.2 已改为主键并迁移）；`research/etf-strategy-oos/sources.mjs`（冻结研究，保持可复现）；`kpl-irm-lib`、`ths-hk-lib`、`SectorRotation.tsx`、`heatmapQuotes.ts`（按接口返回的交易所字段拼接，不是按代码猜）。
  - [ ] 存托凭证比例缺 20 只（研究页写 `ADS底层比例 [MISSING]`）：TSM、NVO、TM、SONY、AZN、NVS、GSK、SHEL、TTE、BP、MUFG、ARM、LYG、ZTO、HDB、PBR、RIO、UL、DEO、BTI；SOFI 没有证券单位说明。美股交易所未知 4 只：CBOE、OKTA、TWLO、VYLR（usExchanges.json 未覆盖）。英文长名只有 Yahoo 简称（shortName）。
  - [ ] 前端与估值页还没读主数据：候选池 us/ndx/adr 三条合并（6.2）、ADR 估值按比例换算（4.5）、A/H 统一财务（4.2）接上后再删各处旧键逻辑。
- [ ] 3.2 **统一文件外壳**：每个 `public/data` 文件顶层带 `schemaVersion / source[{id,url,fetchedAt}] / asOf（数据日）/ generatedAt（UTC ISO）/ frequency / expectedLagDays / units{字段:单位} / currency / status: complete|partial`。比例一律存小数、金额存原值并标币种、缺失一律 null（不用 0、"—"、带单位字符串）。先改 22 个没有任何日期的核心文件（cn/hk/us/adr.json、company-index、lynch、daily-analysis、signal-ledger、kpl-stock-*、us-market-data）。验收：巡检脚本按外壳自动覆盖全部文件。
  - [x] 第一批（2026-12-01）：规范定为 TS 类型 + zod（`src/utils/datasetEnvelope.ts`，另加 `calendar: cn|hk|us|days` 字段，算过期离不开它），脚本侧 `scripts/lib/dataset-envelope.mjs`（读写）+ `scripts/lib/dataset-specs.mjs`（每个文件的频率、日历、允许滞后、单位、数据日推算）+ `scripts/dataset_envelope.py`（Python 沿用原外壳）。原本是对象的文件外壳并列在顶层、旧读法不变；数组 / 映射文件（cn/hk/us/adr、lynch、kpl-stock-*）载荷放进 `data`。
  - [x] 22 个核心文件已带外壳并改完生产脚本与全部读取方：cn/hk/us/adr.json、company-index、lynch、daily-analysis（含 -latest）、signal-ledger-2026、kpl-stock.json + 14 个 kpl-stock-NNN 分片、us-market-data；为页面显示日期另加 dcf-prefill、dcf-auto、combined-strategy（共 28 个文件）。读取方覆盖 src、vite-plugins、scripts（含巡检）、Python 研究脚本；server/api 读的都是外壳并列的对象文件，无需改。
  - [x] 巡检 `checkEnvelopes` 按外壳自动发现：凡带外壳的文件按自身 asOf / calendar / expectedLagDays 判断，外壳不合规或已登记却丢了外壳报错，status=partial 提示；另出覆盖率一条。
  - [x] A 股三方平台页签家族（2026-12-01）：`scripts/lib/dataset-specs-cn-tabs.mjs` 登记 kpl-*、ths-*、jixing-*、cn-market-*、market-mood*、etf-flow / etf-technical-latest / etf-timing、etf-uptrend/*（含 days 分片；detail 映射走 wrapped）；生产脚本一律 `writeDatasetFile`；`workflow-outputs.mjs` 按顶层 asOf/date/series 取日仍可用。etf-uptrend 由 `etf-uptrend-wrap-envelope.mjs` / Python export 后套外壳。
  - [x] 其余文件迁移（2026-12-01 完成）：macro-*、macro-posture*、market-radar*、index-history、market-cycle-*、company-valuations/*、national-team/*、美股与组合价格、前推 / 影子台账及冻结研究快照全部接入；`node scripts/migrate-dataset-envelope.mjs --check` 显示 245 个已注册文件一致，巡检 `envelope.coverage` 为 245 / 245、旧格式 0。数值口径未随外壳迁移改写，见下一项。
  - [ ] 「比例存小数、金额标币种、缺失一律 null」：三方平台三处已随 3.6 改（见下）；其余已迁文件只在 units 里如实声明现状（kpl 涨跌幅是 %、公司库 metrics / scenarios[].price 仍是带单位字符串）。
  - [ ] combined-strategy 的 asOf 暂取宏观攻守读数日；市场雷达实际数据日（计分项里最旧的）见 5.6。
- [x] 3.3 **共享读取器** `loadDataset(name, schema)`（在 `src/utils/dataJson.ts` 上扩展）：zod 校验外壳与结构；按 expectedLagDays + 交易日历算过期；HTML 回退报「文件缺失」而不是「暂无数据」；结果交给 `PageDataFreshness` 显示「已过期」。验收：候选池、机会雷达、DCF、综合策略都显示数据日期与过期状态。
  - 2026-12-01：`loadDataset(name, schema, options)` 在 `src/utils/dataJson.ts`，与 loadDataJson 共用请求去重和会话缓存；外壳用 zod 校验，载荷可传 zod schema；按 expectedLagDays + 交易日历（与巡检 judgeDate 同算法）算 `freshness`；404 / HTML 回退抛 `DatasetLoadError('missing')`，页面显示「数据文件缺失」；旧文件可传 `legacyMeta` 过渡。`PageDataFreshness` 新增 `datasets`，过期项标「已过期」并写明落后几个交易日。
  - 验收：机会雷达（DCF 预填库价格、林奇分类 PE）、DCF（预填库价格）、综合策略（宏观攻守读数）都走 loadDataset；候选池显示各市场公司库行情日与自动 DCF 价格日。候选池的公司库仍走 companies.ts 原有读取（保留原错误文案与重试语义），只是拆外壳后把外壳交给页面，没有直接调 loadDataset。
- [x] 3.4 **失败不再被吞**（2026-12-01，`scripts/check-workflow-outputs.mjs` + `scripts/lib/workflow-outputs.mjs`，说明见 `docs/data-maintenance.md` 同日条目）：`kpl-tabs.yml` 单脚本失败只打 warning（11-30 两次 success 但 18 个文件停在 11-27）；`status:partial` 或文件没更新时工作流判失败；`data-freshness-check.mjs` 覆盖 kpl-*、ths-tab-*、market-mood、ths-mood、cn-market-*、etf-timing。
  - 核实：11-30 两次运行（46384686962、46397675988）都是 success；运行后真正停在 11-27 的是 `kpl-plates / funds / auction / stock`（加上按周几轮转的 `kpl-irm-*`、无日期的 `kpl-stock-*` 才凑到 18 个）。原因是东财 push2 / push2his 在运行器上 `fetch failed`、`other side closed`、HTTP 502，脚本大多「放弃本次」退出码 0。按提交历史，11-09 以来 `kpl-funds / stock / auction` 只更新过 11-18、11-27 两天，`jixing-table` 只有 11-17、11-27，11-25 `market-mood`、`ths-mood` 整天缺档（东财股池只能查当天，已无法补）。
  - 做法：`kpl-tabs`、`ths-tabs`、`jixing-tabs`、`market-mood`、`ths-mood`、`cn-market` 末尾（提交、部署之后）按产物观测日期判定，落后应到交易日（A 股日历 + 各工作流最后一次兜底时刻）、`status: partial`、读不到即失败；已更新的照常发布；非交易日、排程迟到不误判。巡检新增「页签产物」组 `tabs.*`，连续 2 个交易日没更新才告警。etf-timing 原已由 `shadow.etf.*` 与 `etf-timing-shadow.yml` 退出码 3 覆盖。
  - 预期：东财在运行器上不稳，这几个工作流接下来会经常标红——这是如实暴露，不是新故障。根治要么换源 / 加备用源（见「其他」第三方接口风险），要么把东财类采集挪到境内机器。
  - [ ] 观察一周：统计各工作流标红天数与对应产物，确认 `readyAfter` 与 T+1 宽限没有误报（尤其 `ths-tab-etf` 上交所份额晚间发布、`jixing-signals` 落后 1 天的口径）。
- [ ] 3.5 **去重**：macro-cn/us/hk.json 由 macro-snapshot.yml 与 market-cycle.yml 双写（竞态）→ 只留一个生产者；东财涨停池 11 个脚本各自请求 → 一个产物多处读；同一证券价格 4–5 份 → 收盘价 + 日期为准，盘中价单独放 `live`。
  - [x] 宏观单一生产者（2026-12-01）：`macro-cn/us/hk.json` 只由 `macro-snapshot.yml` 写（同任务的宏观攻守、市场雷达要读刚抓到的值），`market-cycle.yml` 删掉「Refresh macro background independently」与这三个文件的 `git add`，周期周报读已提交版本。顺带发现 `market-cycle.json` 也是双写（两边都跑 `market-cycle-snapshot.mjs`），改为只由 `market-cycle.yml` 写。本地全量刷新（如 `8f4f4048`）仍会手动改宏观文件，属人工操作。
  - [x] 东财股池一个产物多处读（2026-12-01，页签家族）：`scripts/lib/em-pools.mjs` + `scripts/em-pools-archive.mjs`；每日分析工作流第一步写 `data-raw/em-pools/YYYY-MM-DD.json`（五池：涨停/炸板/跌停/昨日涨停/次新）；`market-mood`、`ths-mood`、`kpl-daban / review / plates / auction / timeline / stock`、`cn-market-data`（回补优先读存档）经 `createPoolLoader` 读。`limitdown-forward-record` 按冻结 SPEC 不改；`server/daily-analysis.mjs`（含 backfill / sentiment）仍各自请求，不在本家族范围。
    - [x] 验收尾巴：把 `server/daily-analysis` 也改读存档后，同日 market-mood / ths-mood / kpl-daban / daily-analysis 涨停家数才能完全一致；`push2ex` 股池 URL 仍会出现在 server 与 forward-record。（2026-12-01：`server/daily-analysis.mjs`（含情绪的昨日涨停池）与 `daily-backfill.mjs` 改用 `em-pools` 的 `poolUrl`，归档脚本 `daily-analysis-snapshot.mjs` / `daily-analysis-backfill.mjs` 传入当日存档：校验通过的池直接用、缺的池才现取，就绪来源注明「读自当日股池存档」；Vercel 实时接口默认不读存档。server 里的 push2ex 只剩存档缺失时的现取兜底；`*-forward-record.mjs` 按冻结 SPEC 不改。11-30 存档：涨停 226 / 炸板 34 / 跌停 0 / 昨日涨停 417，与当日 kpl-daban、daily-analysis 一致。测试 `scripts/daily-analysis-pools.test.mjs`）
  - [ ] 价格一份为准（公司库侧已做，其余待做）：以贵州茅台为例，`src/data/companyMarketSnapshot.json`（结构化 price + date + provider，11-27 1472.36）是源，`public/data/cn.json` 价格锚点是它的字符串副本「1,472.36 元（2026-11-27T16:14…）」，`company-valuations/cn.json` `price` 再抄一份（`source: snap-cn`），`dcf-prefill.json` 自己另取（11-30 1465.5，日期和数都不同），`lynch.json` 存由价格算出的 PE。① 主数据（3.1 键）下只留 `companyMarketSnapshot` 一份 `close + closeDate + provider`；② `dcf-prefill` 改读它，确需当日价时写 `live: {price, at}`，不覆盖 close；③ `cn/hk/us/adr.json` 的价格锚点改为渲染时从快照取（3.2 外壳完成后去掉字符串字段）；④ 估值层只存 `priceRef: {key, closeDate}`。验收：同一证券在各文件的价格日期一致，或差异显式标为 `live`。
    - [x] 公司库侧（2026-12-01，3eb7c443c）：`companyMarketSnapshot` 的 `price + date` 只放收盘价；常规收盘前的报价不覆盖收盘价，另存 `live {price, at, checkedAt, provider, source}`，半日市保守按常规收盘判断。公司库 `marketRefresh` / 价格锚点文字、估值覆盖层与林奇只从收盘价更新；`scripts/price-source-of-truth.test.mjs` 核对副本同源。
    - [ ] 剩余：`dcf-prefill` 仍自行取价；公司库与估值覆盖层仍保存同源副本，尚未改成渲染时读快照 / `priceRef`。
- [ ] 3.6 **单位修正**：jixing-table 同行 `dp=3.51`（%）与 `roe=0.0983`（小数）；ths-tab-etf `flow` 单位元、etf-flow `flow_all` 单位亿元；ths-tab-hk `south.history.net` 百万港元只写在注释里；研究档案 `scenarios[].price` 存成「9.3 元」字符串约 3000 处、`"[MISSING]（未认证）"` 579 处。
  - [x] 三方平台三处（2026-12-01，外壳 schemaVersion 2）：`jixing-table` 股息率 `dp` 改存小数（页面 ×100 显示 %）；`etf-flow` 的 `flow_*` / kpi 改存元原值（`asEtfFlow` 换成亿元展示，与 ths-tab-etf 的 flow 同口径）；`ths-tab-hk` 南向 `history` 改存港元原值（页面按亿显示，旧文件读入时 ×1e6）。
  - [x] 研究档案情景价（2026-12-01）：`src/data/scenarioPrice.ts` 定 `ScenarioPrice {status,value,high?,currency,note?,fmt?}`；`public/data/{cn,hk,us,adr}.json` 3675 处转对象（ok 2934、missing 741），schemaVersion 3；A 股 JSON 研究页与 companyDetails、深度页 `s:` 行经 `detailParser` 结构化；展示一律 `scenarioPriceText` 逐字复现，计算方读 `value`。覆盖层脚本仍按文本生成深度页，读入时解析。
- [x] 3.7 **覆盖缺口**：QDII/LOF 场内溢价、IOPV、基金净值日更（L-112 要用）；统一汇率表（dcf-prefill 报 RUB/USD 404，ths-tab-hk 内嵌 0.8558）；分红拆股只覆盖 40 个代码。
  - 2026-12-01：`public/data/fx.json`（CFETS 中间价为主，ECB / Yahoo 补缺）+ `scripts/lib/fx-core.mjs` / `scripts/lib/fx.mjs` / `src/utils/fx.ts`；`qdii-funds.json` 21 只（含 159920、159687），场内收盘 / IOPV / 净值 / 同日溢价 / 申购状态；`corporate-actions.json` 覆盖研究池 1661 只（covered 1660），脚本与前端读取器 `corporate-actions-reader.mjs` / `src/utils/corporateActions.ts`。三者挂进 `company-refresh.yml` 日更（主数据重建之后）。
  - [x] 调用点尚未迁到共享汇率表（其他 worker 负责，勿改）：`scripts/dcf-prefill.mjs` 仍直打 frankfurter（RUB/USD 等）；`scripts/ths-hk.mjs` / `ths-hk-lib.mjs` 用东财 `120.HKDCNYC` 当日中间价（历史内嵌约 0.8558 的口径应改读 `fx.json`）。（2026-12-01 完成：两处都按行情日读 `fx.json`（新增 `fxRateOn` / `fxLagSessions`），只在 `fx.json` 整个缺失时兜底原来源并写明。`dcf-prefill`：条目 `fx` 记 `src`、顶层 `fx` 记汇率表日期与状态；落后超过 1 个交易日写 issues（partial）；缺的币种对不猜，沿用上次条目标 `fxGap`，自动估值记数据不全；RUB/USD 现由中间价覆盖（0.012081279，11-30）。`ths-hk`：`ah.fx` 记 `source / table / match`，当天无中间价时内地休市算正常、汇率表未刷新标 `stale` → 文件 partial（11-30 实跑：0.8566 东财 → 0.85656 中间价，exact）。时序：`fx.json` 原在 company-refresh（北京次日 06:00）生产，当天 15:35 起的 AH 只能读到上一期，改由新工作流 `fx-rates.yml`（北京 09:40 / Vercel 10 点档，唯一生产者）在中间价公布后生产。）
  - [ ] 来源风险：QDII 依赖腾讯行情字段与天天基金净值（非官方）；公司行动依赖 Yahoo chart events（601059 无数据）。

### 第四步：估值对账（依赖 3.1）

- [x] 4.1 **估值对账层**（2026-12-01）：`src/features/valuation-reconcile/`（`reconcile.ts` 纯函数 + `sources.ts` 收五类来源 + `ReconcileCard`）。公司页「信号分歧」旁挂对账结论并渲染对账卡；候选提醒 `anchorOptions` 先对账再并排列出，方向相反/分歧过大带 `conflictNote`。现算：研究估值 ∩ 自动 DCF 且同币种 322 家，其中 154 家（47.8%） straddling（NVDA 研究 465 vs DCF 50、MSFT 703 vs 218；现价随行情漂移）。离散度 ≤1.3 一致、1.3–2 降档、>2 或方向相反不合成。
- [x] 4.2 **紫金 A/H 合理价不一致**：H 股 18.1 港元 vs A 股 25.4 元（约 29.9 港元）。负债 94.5 vs 164.5 亿、投资 17.3 vs 81.7 亿口径不同，折现率按两地分别算。A+H 公司统一用一套财务数据和一个 WACC，H 股价值 = A 股价值 × 汇率。（2026-12-01 完成：`dcf-prefill` 按主数据可靠配对复用 A 股财务、总股本、β 与 WACC；22 条 H 股记录统一，14 对可比 DCF 的汇率等式最大序列化误差 0.0011 港元。紫金 A/H 由 25.4229 元 / 18.0850 港元变为 32.3029 元 / 38.0334 港元，38.0334 ≈ 32.3029 × 1.1774；TTM 去重后的复核变化见 4.3）
  - [x] 汇率仍取 dcf-prefill 当前采集值；另一任务完成 `public/data/fx.json` 后切换到统一汇率表。（2026-12-01：A+H 的人民币兑港元改读 `fx.json` 中间价，11-30 由欧洲央行交叉 1.1774 变为 1.16746，H 股合理价随之低约 0.85%（紫金 H 按 A 股 32.3029 元折约 37.71 港元，下次 dcf-prefill 运行后生效））
- [x] 4.3 **DCF 方法**：FCF 三种定义统一（美股扣股权激励、港股 A 股不扣、工作台 OCF−CapEx）；中国会计准则利息在筹资活动，FCFF/FCFE 混用；只用年报 → 加 TTM 与最新季报；永续增长一律 2.5% 高于中国 10 年国债 1.6%，按币种取；港股人民币现金流用美债利率折现。（2026-12-01 完成：`scripts/lib/fcf.mjs` 统一 FCFF = OCF−CapEx−SBC+经营活动税后已付利息，预填、同行、可信度、历史收益率与工作台共用；549 家有 TTM / 最新期数据，TTM 取代最近财年、只与此前两个财年平均，不重复加权（紫金基期 FCFF 471.1→344.4 亿，A/H 合理价 45.3818/53.4325→32.3029/38.0334；茅台 837.6→856.2 亿，合理价 1980.49→2023.66 元）；人民币现金流按中债、美元/港元按美债，永续增长分别约 1.5% / 2.5%；`docs/dcf-methods.md` 与 DCF 页「估值口径」同步说明）
- [x] 4.4 **缺失值当 0**：`dcf-prefill.mjs:248/322` `?? 0` 把缺失负债填 0（22 家有利息却负债 0）；12 家合理价为负仍 status ok → 保留 null、标数据不全。（2026-12-01 完成：缺失负债不再按利息大小猜 0；32 家非金融企业负债为 null，0 条仍以 status ok 出价；剩余 2 条负债 0 但有利息均为 incomplete。负合理价由 12 条降为 0 条，非正股权价值在引擎与摘要均返回 null / incomplete；原 12 条中 3 条因新 TTM/FCFF 口径转正，其余按负现金流或数据不全分类。另将合理价 > 现价 3 倍单独标 `outlier`、合理价与买入参考价置 null，43 条异常记录均退出默认筛选/提醒，`status=ok` 且 >3 倍为 0；<1/3 仍保留且可信度至多为中）
- [x] 4.5 **ADR 换算**：拼多多股数用普通股、价格用 ADS（1 ADS = 4 股），手动补齐后价值只有 1/4。依赖 3.1 的 ADR 比例。（2026-12-01 完成：普通股数 ÷ 主数据比例得到 ADS 当量，股息 × 比例，历史 FCF 收益率同步换算；比例 null 时不预填股数、不出价。回归测试验证同口径每份 ADS 价值 = 普通股 ×4；PDD 已发布 `{per:4}`）
  - PDD 的 SEC 数据仍缺 2021 年以后资本开支标签及最新债务标签，因此真实条目继续标数据不全、合理价 null；这是源数据缺口，不用假设补价。
- [x] 4.6 **金融股**：另建 PB-ROE / 股息模型，不套 DCF。（2026-12-01 完成：`financialModel.ts` 以近 3 年平均普通股权益 ROE 算合理 PB，股权成本独立下限 10%（平安银行 8%→10%，合理价 35.4032→27.0730 元、买参 28.3226→21.6584 元），股息贴现仅作对照；DCF 页、候选池与信号明确标 PB-ROE，工作台前后端禁止金融股 DCF。98 家金融企业中 95 家有独立 PB-ROE 结果；MSTR、PNC、TFC 因 ROE/净利润数据不足保留空价，不强行估值）
- [ ] 4.7 **指数估值口径统一**：沪深 300 PE 分位指数估值页 59%（2011 起月度）、今天几星 52%（近 10 年日度）、指数全景近 10 年；中证 `peg` 字段三处标注互相矛盾；股债利差 4.6 对 6.16。标普汇总剔除亏损股、谷歌 A/C 重复计市值（`server/indexes.mjs:110-115`），且把汇总值写进「手动录入」序列（`:210`）。定一个指标注册表：PE 口径、分位窗口（默认 10 年日度）、利差用哪个指数和收益率。
  - 2026-12-01 已做：
    - 标普汇总：雅虎每个类别都报整家公司市值（GOOGL 3,599 亿 ×10、GOOG 3,557 亿 ×10，实测），`dedupeShareClasses` 每家只留主类；`BRK.B`/`BF.B` 名单用点号、雅虎要连字符，此前伯克希尔（约 1.22 万亿美元）整只取不到、市值记 0，`yahooSymbol` 换写法后取到。
    - 亏损股按负盈利计入（剔除会系统性压低指数 PE），`agg.fwdLosers` 记数；页面「中位数远高于加权值」改为满足条件才显示。客户端热力图 `weightedFwd` 同口径。
    - 「手动录入」序列：`setFpe` 加 `source`，自动汇总标 `fpeSource=members`；有成分股名单的指数拒绝手动录入，不再把两种口径混进一条序列。
    - 指标注册表 `src/features/macro/indicatorRegistry.ts`：PE 分位窗口近 10 年（以最新观测为终点），口径文字。指数估值页 PE 分位、区间、中位数改为近 10 年：沪深 300 由 59.2%（2011 年起 184 个月）变为 52.5%（120 个月），与今天几星 52% 一致。
    - 中证 `peg` 字段：今天几星数据源标签「peg，非 PE(TTM)」与另两处矛盾，按官网文案「PETTM:滚动市盈率」改为「字段 peg = PE TTM，不是 PEG 比率」（数据文件下次刷新时更新）。
  - [x] 股债利差 4.6 对 6.16 对账（2026-12-01）：不是算错，是指数不同。6.16 = 指数估值页「股债息差」= 100 ÷ 沪深 300 滚动市盈率（乐咕乐股）− 10 年期国债（乐咕乐股，经 AkShare）；4.63 = 今天几星「股债性价比」= 100 ÷ 中证全指滚动市盈率（中证官网 `peg`）− 10 年期国债（中债口径，经东方财富），中证全指含小盘股、市盈率更高。另有牛熊周期面板的沪深 300 简化 ERP（中证官网 PE、东财转载国债，只取近 5 年 z 分数）和指数估值页的沪深 300 中位数口径。注册表 `indicatorRegistry.json` / `CN_ERP` 定沪深 300（乐咕乐股）为规范口径，其余三种登记为变体；今天几星两页、牛熊周期面板读数旁写「口径变体」，指数估值页写规范口径与变体清单。
  - [x] 指数全景引用注册表（2026-12-01）：注册表的共享常量移到 `src/features/macro/indicatorRegistry.json`（TS 引入同一份）；`node scripts/index-panorama-sync.mjs registry` 生成 `indicator-registry.js`（白名单文件），`home.js` / `app.js` 默认分位窗口读 `window.PANO_REGISTRY`，表格口径说明写明「默认窗口取自站内指标注册表」；`check` 子命令与 `scripts/index-panorama-sync.test.mjs` 核对生成文件与 JSON 一致。
  - [ ] 未做：`index-history.json` 里的标普汇总要等下次 macro-snapshot 运行才按新口径更新。

### 第五步：仓位信号（需要预注册的研究，按 LEDGER 规则走）

- [ ] 5.1 **三地分仓位**：宏观攻守与市场雷达全是美国数据，A 股 36%、港股 21% 没有仓位规则。各市场自己的估值、趋势、流动性输入，统一按人民币全收益计；美国宏观降为全球风险因子。需预注册。
  - 2026-12-01：L-117 C1「按票数比例」历史未证伪（2007-04 至 2026-10 年化 6.81% / −45.25% 对固定 6.64% / −58.20%，余量薄、好处大半来自 2008），C2 不通过；已放「通过检验」。生产改法（月度票读数、页面旁注、前推）见 `docs/research/three-market-sizing-2026-12-01/INTEGRATION.md` §8，等用户决定后再做。
  - [x] 5.1 前推台账（2026-12-01，manager 决定建）：`scripts/lib/three-market-votes.mjs` + `scripts/three-market-votes-record.mjs` → `public/data/three-market-votes.json`（月末追加，macro-snapshot 工作流）；回放钉死 `f_series`；策略监控 / forward-digest 登记；通过检验页 shadow 改为实际记录；**不改综合策略与说明书**。36 个信号月至 2029-11、收益到 2029-12，最早判定 2030-01（不确定则 60 个月终判）。
  - [ ] 5.1.a **`parseMonthly` 时区错位**（Yahoo `interval=1mo`）：bar 时间戳是交易所时区每月 1 日 00:00，`toISOString` 变成上月最后一天，导致 `index-history.json` 的 `hsi.monthly` / `sse.monthly` 整列错一个月。L-117 前推已改用 `hsi.daily` → `lastByMonth` 规避；其他仍读 `*.monthly` 的页面需另修 `server/indexes.mjs` 的 `parseMonthly`（本分支不改）。
- [x] 5.2 **一个权威状态机**（2026-12-01，只改展示）：综合策略档位是唯一仓位结论；市场雷达综合档、牛熊周期面板、风险预算阶段灯、宏观大师/外圈 200 日线一律作诊断，综合策略页「主结论与诊断」逐项标一致/分歧/已计入/不同问题（`authority.ts` + `DiagnosticsPanel.tsx`）。标普三种趋势定义登记在 `indicatorRegistry.ts` 的 `SPX_TREND`（十个月均线 primary，20 周线与 200 日线 diagnostic）；说明书 v1.3.3 第十二章写明。不改信号逻辑或阈值。
- [ ] 5.3 **热度分位基准漂移**：从 1900/1945 年起的扩展窗口分位，导致 2000 年后「偏冷」0 个月、衰退底部区 71 个月全在 2000 年前（`indicators.mjs:604-612`）；雷达综合分直接套宏观攻守分档线（`:880`）。改滚动 20 年或去趋势分位，雷达分档单独标定。需预注册。
  - 2026-12-01：仓位检验按 LEDGER 规则跳过（L-114：滚动 20 年 / 对称分档即 L-008 F1/F2，冷却至 2027-02-22）；展示层改法见 `docs/research/heat-percentile-2026-12-01/INTEGRATION.md`。
  - [x] 展示层（2026-12-01）：九格 `since2000.months === 0` 补「2000 年以后没有出现过…」；雷达档位旁标「借用宏观攻守分档线，不用于定仓位」；指标卡并列「近 20 年分位」（只展示），注册表 `RADAR_PERCENTILE` 登记与 PE 近 10 年差异。不改 `rankAt` / `classifyHeat` / `fusion`。
- [ ] 5.4 **重复计票**：PE 与股债利差、家庭股票占比与现金占比各自高度相关；企业债利差半年变化在三处出现。相关系数 > 0.7 先合成一项（合成后当前「偏热」压在边界上）。
  - 2026-12-01：未开始；合并家庭占比两项即 L-008 F4（不通过），同方法冷却至 2027-02-22，到期前不做仓位检验。
- [ ] 5.5 **档位缓冲带**：每日档位 2025 年翻 9 次、2026 年 7 次（06-04 转中性、06-05 又转回）。加缓冲带或连续两期确认。需预注册。
  - [x] 仓位缓冲带 L-115（2026-12-01）**不通过**：不在 `scripts/lib/macro-posture/*` 加缓冲；日度来回翻改展示层处理。
  - [x] 展示层（2026-12-01）：宏观攻守结论卡日度档与上月末正式档不同时显示「待月末确认（上月末正式档：X）」；综合策略诊断区同步提示。日度时间线月中预估浅色虚线、月末正式定档实线（INTEGRATION §7）。
- [ ] 5.6 **新鲜度如实展示**：综合策略页雷达日期写成当天（`combined-strategy/current.mjs:159`），但家庭占比、盈利同比停在 06-30，行业宽度停在 09-30，过期指标照常计分（`indicators.mjs:938`）。页面日期取计分项里最旧的；低频数据超最长沿用期不计分。
  - [x] 超期不计分 L-118 不采用（正常节奏 1973–2026 年 0 个月超期，回测逐位相同；停更模拟中沿用更准：热度判错 7.1% 对 18.8%）。计分维持沿用；展示层「已过期仍沿用 N 天（最长沿用 X 天）」与巡检 warn（`checkRadarScoredStale`）已按 `docs/research/stale-scoring-2026-12-01/INTEGRATION.md` §7 落地（2026-12-01）。
  - [x] 展示部分（2026-12-01）：`buildCurrent` 新增 `current.inputs`（宏观攻守四类读数 + 市场冷热的计分指标 + 雷达其余计分指标标「诊断」，外圈标不进入结论）与 `current.inputsAsOf`（计分项里最旧的数据日与对应项）；「数据更新」第二行由「市场雷达 = 生成日」改为「市场冷热（最旧一项）」，拿不到逐项日期时写「生成日」。宏观攻守 `current.dates` 补 `observedOn` / `frequency`（加字段，`validate.mjs` 放行）。页面「数据截至 2026 年 6 月 30 日：计分项里最旧的是『家庭股票占比、家庭现金占比』」，点开逐项列日期、频率与「读数较旧」。外壳 `asOf` 仍取宏观攻守读数日（数据外壳由他人维护，未改）。任一计分项缺 ISO 日期时 `inputsAsOf` 为 null（不冒充已找到全部最旧项）；混合分组只给未计分项标「不进入本页结论」。
  - [ ] 「低频数据超最长沿用期不计分」**需要预注册，未实现**：这会改雷达计分（radar-v1 冻结规则）与 1973–2026 回测（已用数据），按 LEDGER 规则 3、7 算规则改动，占美股当季确认名额。现状：实时读数按 `staleDays`（季度 200 天、行业宽度 100 天、月度 75 天）判 `stale` 但照常计分；回测 `scoredIndicatorsAt` 用 `valueAt`，不论多旧都沿用。今天没有任何计分项超期（家庭占比 151 天 < 200，行业宽度 59 天 < 100），所以眼下不改任何读数。可直接提交的预注册草案（编号提交时取下一个空号）：
    - 假设：计分指标的最新读数超过其最长沿用期时按缺值处理（该维度用其余指标平均；维度全缺则该维度不计），比照常沿用更不容易在数据中断期给出错误冷热。
    - 候选（确认 1 个）：C1 = 超期即不计分，最长沿用期取现行 `staleDays`（`STALE_BY_FREQ` + 各指标覆盖值），**事先固定、不调**；回测与实时同一函数。探索格（不判等级）：沿用期 × 0.5 / × 1.5。
    - 数据：美国 1973–2026 月度雷达回测（已用）；无锁箱。先报告 1973–2026 有多少个月、哪些指标会因超期退出计分；若少于 12 个月，直接判「无实质差别」不进入门槛比较。
    - 主判定：热度档（偏热 / 居中 / 偏冷）与现行逐月一致率；九格矩阵各格之后 12 个月标普收益差。门槛：一致率 ≥ 98% 判「无实质差别，按数据纪律采用」（只改不影响结论的数据处理）；< 98% 时训练期（1973–1999）矩阵进攻偏热格与防守偏热格的 12 个月收益差都不变号才「采用」，否则「不采用」。仓位（宏观攻守）不受影响，只影响「做法」格。
    - 第二实现：Python 复算超期月份清单与热度档，逐月一致。
- [x] 5.7 **回撤口径统一**（2026-12-01）：主口径「次月第 3 个交易日成交、按日净值」（L-014 E1：本策略 −33.0%、持有标普 −55.3%）；月均价 / 按周 / 按月记账标为对照。综合策略页「回撤按哪个口径」表、融合检验、收益目标、上限说明、宏观攻守回测与摘要卡、策略实验室均标明；说明书升 v1.3.3（旧版归档，不改历史正文）。
- [x] 5.8 **周线成交量 bug**：`src/features/market-cycle/engine.ts:113` 去重时 Yahoo 半日残缺周 bar 覆盖完整周 bar（标普显示 0.07 倍、纳指 0.02 倍）。同一周保留完整 bar。小修，可随时做。
- [ ] 5.9 **停更数据源**：美股前瞻股债利差停在 08-05（117 天）；恒指 PE 历史停在 10-30；深交所 ETF 海外 IP 被拒；etf-hs300-timing / etf-watch-pool / etf-macd-good 11-10 起没有生产脚本。
  - [x] 恒指 PE 历史（2026-12-01）：亿牛 `eniu.com/chart/peindex/hkhsi` 仍可访问（HTTP 200），但指数序列（含 `/t/all`、恒生国企）停在 10-30，是供应商停更不是被拒。今天几星港股页签每天存的恒生官方每日指数报表 PE（`data-raw/jixing-global/hk-daily.json`，运行器可达）与亿牛重叠 20 个交易日最大差 0.02 倍，`market-cycle-hk-pe-history.mjs` 改为停更后接官方日值，每次复核重叠期；巡检去掉这项白名单。
  - [x] 三份 ETF 名单（2026-12-01）：查 `git log --all`，三个文件只在 0f6d785c（11-18 导入朋友实验页）出现过一次，从来没有生产脚本，也没有被删的脚本；朋友仓库同样是手工重算的静态文件（cdee6610，asOf 11-18，条目 11 / 13 / 12，本站 asOf 11-10、9 / 14 / 12）。不建生产脚本：页面卡片写明「研究快照，手工同步，不随行情更新」，`docs/friend-lab-pages.md` 写明来源。
    - [ ] 要不要同步到朋友 11-18 版（条目数不同），由用户决定。
  - [x] 美股前瞻股债利差（2026-12-01）：停发 HoM 授权终端 `forward`（及 SOX `sectors.*.series`），`index-history` / `us-equity-bond-spread` / `jixing-global` 不再再分发；改存 `forwardOwn` 周度末值为 `spx/ndx/sox.refOwn`（来源注明 FY1/FY2 自算 + CC BY / 授权例外原文）。利差行打 `own` 口径、`unavailableBefore=2026-08-05`，页面画断点并写明不拼接；周期 `fwd_pe` 改读 refOwn，去掉 `spread.us.forwardPe`、`cycle.fact.spx/ndx.fwd_pe*` 白名单。Siblis 免费档仍不含 SPX。
    - [ ] 自算序列尚短（约 16 周）：周期 `fwd_pe_5y_percentile` 与几星全球百分位暂不足门槛；TIPS 实利率在 FRED 不可达时可能落后 PE 行（本轮重建 real 仅 3 周）。
  - [ ] 深交所 ETF 份额（只能文档化）：`scripts/ths-etf-lib.mjs` 的 `www.szse.cn/api/report/ShowReport` 在运行器上 `ETIMEDOUT` / 连接被重置（ths-tabs 11-30 run 46397675981），本机直连可达（12-01 复测 HTTP 200，此前一次被重置，时好时坏），GitHub 运行器不可达；脚本已降级为腾讯总份额补上一交易日、目标日只发沪市（`exchanges.szse.status = unavailable`），产物检查把它当已知降级只提示。同一封锁还导致 `kpl-irm` 的 4 个深交所函件源、`kpl-abnormal` 的深交所问询失败。境内机器方案：已有的 `scripts/szse-local-refresh.sh`（launchd，`szse-local-bot` 提交 market-cycle 两个文件，最近一次 0e8cf676）再加跑 `node scripts/ths-etf.mjs` 并 `git add public/data/ths-tab-etf.json data-raw/ths-tab-etf`，需在那台机器上配置。

### 第六步：研究流程与组合（依赖 3.1）

- [x] 6.1 **评级统一**：公司库与主题研究库 239 家重叠，41 家倾向相反（000723 回避 vs 观察）；评级自由文本约 110 种写法，两套判色正则（`notionNotes.ts:300-306` vs `earnings/model.ts:157-163`）。定义枚举 `rating: { level: 'avoid'|'watch'|'conditional'|'priority', label }`，放 `src/features/research/rating.ts`；冲突时公司页与研究筛出显示「评级冲突，以公司库为准」。
  - 2026-12-01 完成：`src/features/research/rating.ts` 定义 `parseRating → { level: avoid|watch|conditional|priority|unrated, caution, label }`、`ratingTone`、`isRatedUp`、`ratingConflict`；`signals/ratingBucket.ts`（信号账本、提醒邮件）、`notionNotes.ts` 的 `toneOf`（公司页、公司列表）、`earnings/model.ts` 的 `ratingTone/isRatedUp`（财报前瞻）三套正则改为都从它派生（`tsconfig.server.json` 已加入）。按开头用语归档，括号里的修饰只影响「谨慎」色，不再出现「观察（不回避…）」被判红。
  - 冲突提示：公司页「信号分歧」列出「评级冲突：公司库「回避」、主题研究「观察／等待估值证据」，以公司库为准」（按需加载主题研究索引）；候选池「研究筛出」逐行标出（读 `company-refs.json`，不加载整份公司库）。按名称匹配当前 26 家冲突（科大讯飞、用友网络、Lumentum、软通动力、昆仑万维…；审计时 41 家，数据已变）。
  - 未做：数据文件仍存评级原文，没有落 `ratingLevel` 字段（前端统一派生，暂不需要）；主题研究库 625 家几乎都是「观察／等待估值证据」占位，真正的分歧要等主题研究逐家复核后才有意义。
- [x] 6.2 **候选身份规范化**：同一代码可能存成 us/ndx/adr 三条（`validation.ts:3`、`Radar.tsx:290`、`links.ts:132-135`）。统一发行人代码，迁移时合并重复。
  - 2026-12-01 完成：候选身份取证券主数据主键（`src/features/candidates/identity.ts`，直接用 `scripts/lib/security-id.mjs`，服务端与 Vercel 函数可引入，`test:functions` 已复制 scripts/lib），us/ndx/adr → `US.*`、hk:700 → `HK.00700`，对不上主键的代码保留 `market:code`。条目仍存 market + code（market 只是加入时的研究池分组，显示与链接按研究池实际分组查），查找、去重一律按身份。
  - 候选池升到 schemaVersion 2（`migrate.ts`，纯函数、幂等）：代码规范写法，同一证券合并——位置取最先出现的、加入时间取最早、备注去重拼接、决策记录并集按时间排序去重、价位提醒同条件合并已看过/暂停，不同条件取启用中→创建较晚，另一条写进备注；分组 us > ndx > adr。合并后备注、决策记录可超编辑上限（v2 上限 1600 字 / 90 条），不截断。本机缓存读到 v1 即升级写回；云端写 v2。
  - 服务端：GET 统一升级成 v2 返回（旧客户端读到 v2 会报结构无效、拿不到版本号，写不进来）；PUT 接受 v1 并升级合并后再存，If-Match 保证旧客户端只能覆盖它读到的 v1 版本，不会冲掉 v2。库约束需执行 `supabase/migrations/202612010001_candidates_schema_v2.sql`；未执行时退回存 v1 外壳（条目超 v1 上限则 503，本机数据不受影响）。提醒邮件与每周摘要读快照时同样升级，邮件去重指纹仍用 market:code。
  - DCF 本机记录键改为 `dcf|<主键>`（对不上主键时沿用 `dcf|市场|代码|名称`），读出即迁移写回、同一证券留最新一条；旧键仍可查、可删。DCF 记录不上云。
  - 消费方：雷达、DCF 页、公司页、研究笔记列表、候选池页「研究筛出」按身份判断是否在池；候选列表、今日待处理按同一证券找公司资料（有美股条目时三组美股公司库都读）；`links.ts` 工具记录按主键匹配。
  - [x] 遗留：「我的计划」`HoldingFields.tsx` 关联候选改用 `findCandidate`（us/ndx/adr、港股 700/00700 都能对上），计划里仍存原 `candidateRef` 写法、不改 schema。
  - [x] 遗留：首页 `Home.tsx` 查 company-refs 改用 `lookupByResearchKey`；DCF 同证券不同名称保存/迁移只留最新一条（`makeDcfKey` + 测试）。
  - [ ] 遗留：类别股 GOOG/GOOGL、FOX/FOXA、NWS/NWSA 仍是两条候选。证券主数据虽有 `related.share-class`，但 `identity.ts` 只走代码→主键规则、不读主数据文件（服务端/脚本无 deps 约束），且类别股本身是不同可交易证券（`US.GOOG` ≠ `US.GOOGL`），发行人归并要另接主数据或显式映射，本轮不做。
- [x] 6.3 **持仓接决策记录**：「我的计划」研究持仓的 `candidateRef`/`instrument` 永远 null（`AllocationEditor.tsx:32-40`）。加「关联候选」下拉，行内显示「什么情况说明我错了」与下次检查日。
  - 2026-12-01 完成：研究持仓「关联候选」下拉（只读本机候选池缓存，不联网），写 `candidateRef`（候选池 market:code）与交易地 `instrument`；行内显示最新决策记录的「什么情况说明我错了」与下次检查日，到期标出。计划文档升到 schemaVersion 2（`candidateRef` 市场扩到 cn/hk/us/adr/ndx），v1 在 `parsePlanDocument` 里无损升级，plan-sync 共用同一解析。
  - [x] 遗留（部分）：`CandidateLinkField` 已改用 `findCandidate`，旧 us/ndx/adr / 港股短码引用能关联且不改写计划里的 `candidateRef`。
  - [ ] 遗留：候选池不在本机时（只在云端）下拉为空，需先打开候选池页同步一次；下拉只显示市场+代码，没有公司名（取名要加载公司索引，会多一次请求）。
- [x] 6.4 **作者示例页不再存用户数据**：`InvestmentPlan2026.tsx:57-75` 把持仓、再平衡、下单前检查、币种敞口、压力测试存在 `plan2026:*`，比「我的计划」功能还多。改只读 + 「复制到我的计划」；`Candidates.tsx:128` 链接改指「我的计划」。
  - 2026-12-01 完成：投资计划页所有输入只在本次打开有效，不再读写 `plan2026:*`（可试算，刷新即恢复作者示例）；页首说明「作者示例，不保存」。本机若还有旧记录，页首列出能带过去 / 带不过去的项，提供「复制到我的计划」（`/invest/my-plan?from=plan2026`）、下载原记录、隐藏。已有计划时只填空着的项（预算、单只上限、配置类别、月支出、备用金），不覆盖；交易前检查、日历勾选、年度复盘、股息率不搬，逐项说明并可下载原文。旧键只读不删。候选池页「按计划执行」改链「我的计划」，选股流程链接标为作者示例。
  - [ ] 遗留：交易前检查单 / 冷静期在「我的计划」与候选池都没有对应功能（示例页刷新即清空），是否要在候选池决策记录里加「冷静期」需要再定。
- [x] 6.5 **组合视图**：「我的计划」只能记人民币（`money.ts:5`），没有成本、盈亏、份额，没有按市场 / 币种 / 行业的敞口。先加币种与市场敞口（可复用 `features/plan/currencyExposure.ts`、`stressTest.ts`）。
  - 2026-12-01 完成第一步（币种与市场敞口）：配置类别与研究持仓可标注定价币种（人民币 / 美元 / 港币 / 黄金 / 其他外币）与市场；未标注时按交易地或类别名推断并注明来源。「我的计划」新增「组合视图」：按币种、按市场分组（bigint 分、bps），外币占比，未标注 / 只记合计 / 缺金额分别列出；复用 `stressTest.ts` 按当前金额做历史情景压力测试，股票类与个股按市场宽基近似并注明。金额仍是本人折好的人民币，不换汇。
  - 2026-12-01 完成遗留：计划文档 schemaVersion 3（`holding` 原币市值/成本/份额/汇率 + `exposure.sector`），v1/v2 无损升级与云同步 `x-plan-max-schema-version` 协商（含旧 v1/v2 解析器往返）；「保存并折算」读 `fx.json`；组合视图加行业分组与持仓盈亏表；行业默认从 `company-index.json` 的 `s` 推断。
  - [ ] 遗留：压力测试的个股近似仍用市场宽基，尚未改用个股或行业历史序列；证券主数据本身仍无行业字段（继续用公司索引 / 公司库）。
- [x] 6.6 **综合估值接收公司参数**：支持 `?market=&code=`，候选池卡片加入口（`links.ts` 现有估值工作台、DCF、网格、综合估值）。
  - 2026-12-01：`parseCompanyPrefill` 用候选身份识别 `cn|hk|us|adr|ndx` + code，有效则预填公司与币种，无效显示短提示并保持空白；`comprehensiveValuationLink` + 候选池卡片入口。

### 第七步：信息架构与交互（等 InvestHub 进行中的改动提交后再动首页）

- [x] 7.1 **首页按 5 个主任务重组**（`siteMap.ts` + `InvestHub.tsx`）：我的组合 / 今天做什么（观察盘 + 综合策略合并，宏观攻守、市场雷达、宏观温度、全球行情降为页签）/ 研究一家公司 / 候选与决策（雷达、研究筛出、财报日历作页签）/ 估值与工具（DCF、综合估值、估值工作台作模式页签；指数全景作指数估值的页签；ETF 四页合成一个选品页）。顶级投资人并入宏观大师。现在 58 个入口、至少 5 处回答「该攻还是该守」。
  - 2026-12-01：五件主任务分组落地；页签合并不删内容；`/invest/top-masters` → 宏观大师 `?view=top`（前端 LegacyRedirect + vercel 永久跳转 + Pages 保留入口）；⌘K / SectionChrome / sitemap / prerender 仍覆盖全部页面；`NOT_YET` 页面名与栏目页一致。
- [x] 7.2 首页叙述与书冲突：第 1 步「观察盘·每天看一眼」与 `/invest/start` 的「这些先别开」（全球行情、每日分析）矛盾（`siteMap.ts:56`、`invest-start/content.ts:530-533`）。
  - 2026-12-01：观察盘分组提示改为「到检查日看一眼就够，不用天天看……全球行情、每日复盘这类细节页，按《从这里开始》的建议先别开」，与 `NOT_YET` 一致；首页结构重组仍在 7.1。
- [x] 7.3 筛选写进网址：机会雷达 `?market=&lane=`（`Radar.tsx:272`）、财报前瞻 `?venue=&mine=1`（`Earnings.tsx:236`）。
- [x] 7.4 补数据日期：候选池、机会雷达、DCF、网格用 `PageDataFreshness`（现在只有 26 页在用）。
  - 2026-12-01：候选池、机会雷达、DCF、网格、综合策略都加了 `PageDataFreshness`（现 31 个页面 / 组件在用）。网格行情不是 public/data 文件，显示最后一根日线日期，按 A 股交易日历超过 1 个交易日标过期；设了结束日期时只显示「回测截至」。
- [x] 7.5 债基报告涨跌色反了：`bond-fund-report.css:34-35` 正收益绿、负收益红，对调；新增 `.is-good/.is-bad` 语义类，把宏观攻守的 is-positive 迁过去。
- [x] 7.6 数字格式收口：102 个文件各写 pct/money，先把财报前瞻、机会雷达、候选池换成 `utils/format.ts`（统一负号和小数位）。
  - 2026-12-01：新增 `fmtNum` / `fmtPct` / `fmtMoney` / `fmtMultiple` / `fmtCompactCn`（负号 U+2212）；财报前瞻、机会雷达、候选池（含提醒弹窗与提醒邮件）已换。其余约 100 个文件碰到时顺手换；约定见 `docs/design/投资术语与界面约定.md`。
- [x] 7.7 术语统一：候选池 / 观察池 / 观察名单 / 自选并存（19 / 7 / 3 / 5 个组件）；CSS 断点 40 种。
  - 2026-12-01：个股统一「候选池」（书里观察池首次可注）；观察名单指个股处清零；「观察池」只留 ETF/Train/存档页名；「自选」只留 ETF 加星与第三方产品名。短词汇表：`docs/design/投资术语与界面约定.md`。断点标准档 `src/styles/breakpoints.ts`（phone/sm/md/nav/lg/xl），便宜档 520…850 已并进 640/767/900（40 文件 55 处，@media 宽度值 32→25）；`breakpoints.test.ts` 拦新非标准值。遗留：`LEGACY_BREAKPOINTS`（360/390/420/430/560/720/740/800/860/960/1060/1099/1100/1199/1200），其中 560/860 仅 `candidates.css`（他项进行中暂不碰）；固态分层 JSON 的 tier「观察池」、已舍弃页原文、笔记模板「观察名单」枚举未改。

### 其他

- [x] Supabase 迁移已在 BusinessWeb 项目（`wrcxymsdfpgontzbxozt`）SQL Editor 依次执行（2026-12-01）：`202612010001_candidates_schema_v2.sql`、`202612010002_plan_payload_schema_v1_v3.sql`、`202612010003_plan_payload_limit_v3.sql`。执行前核对现存数据（计划 v1、961 字节；候选 v1、10 条）可通过新约束；执行后核对：候选约束接受 schemaVersion 1/2，计划约束接受 1/2/3、上限 2 MiB，`businessweb_put_plan_snapshot` 已更新（security invoker，EXECUTE 仅 postgres / service_role）。
- [x] 港股交易日历（2026-12-01）：`scripts/lib/trading-calendar.mjs` 的 `hk.closed` 原先为空，港股公休被当成交易日、新鲜度误报 stale。已写入港交所证券假期 2025–2027（CT/063/24、CT/075/25、CT/077/26：[2025](https://www.hkex.com.hk/-/media/HKEX-Market/Services/Circulars-and-Notices/Participant-and-Members-Circulars/SEHK/2024/ce_SEHK_CT_063_2024.pdf)、[2026](https://www.hkex.com.hk/-/media/HKEX-Market/Services/Circulars-and-Notices/Participant-and-Members-Circulars/SEHK/2025/ce_SEHK_CT_075_2025.pdf)、[2027](https://www.hkex.com.hk/-/media/HKEX-Market/Services/Circulars-and-Notices/Participant-and-Members-Circulars/SEHK/2026/ce_SEHK_CT_077_2026.pdf)）；半日市不进 `closed`（与美股 early close 同口径）。`docs/data-maintenance.md` 同步改掉「港股暂只排周末」。

- [x] `scripts/migrate-dataset-envelope.mjs` 重包外壳时按规则重建 `source`，会丢掉生产脚本运行时追加的来源（如日 K 走腾讯备用时的 `tencent-kline`，`ths-tab-etf` / `ths-tab-cbond` 实测）。重包应保留已有 `source` 里不在规则内的条目（2026-12-01 合并时发现，手工还原）。

- [x] 本机 `npm run test:scripts` 的「index-panorama 发布目录与源目录一致」失败（本机源目录与发布包不一致，CI 通过）：原因是源目录的 `data-bundle.js` 被 `.gitignore` 忽略，旧电脑留有以前刷新的本地副本，而发布包由 CI 每天更新。仓库一致性测试改为不比较这份不入库的副本（`check({ compareBundle: false })`），命令行 `index-panorama:check` 照旧比较（2026-12-01）。
- [x] `server/*.test.ts`（plan-sync、telegram、timing-digest、weekly-digest）不在 `vite.config.js` 的 vitest projects include 里，`npm test` 与 CI 都不跑。2026-12-01 改计划文档 v2 时用临时配置单独跑过 plan-sync（7 项通过）；要么加进 node project，要么挪到 src 下。
  - 2026-12-01：`vite.config.js` node 项目 include 加 `server/*.test.ts`，4 个文件 22 项通过，`npm test` 与 CI 起都会跑。
- [x] 第三方接口风险：A 股、港股行情几乎全依赖东财 push2/datacenter（带 ut token）、新浪、腾讯非公开接口，东财是单点故障；评估备用源。
  - 2026-12-01 评估完成：[docs/research/THIRD-PARTY-SOURCE-RISK-2026-12-01.md](research/THIRD-PARTY-SOURCE-RISK-2026-12-01.md)。28 个脚本只用东财无备用；最要紧的是 L-087、L-093 前推记录（漏一天补不回，且源已冻结在 SPEC）。
  - [x] 日 K 腾讯备用 + 固定 ut 集中（2026-12-01，三方平台家族）：`scripts/lib/em-kline.mjs`（东财 push2his 失败改取 web.ifzq.gtimg.cn，外壳 source 追加 tencent-kline）；`scripts/lib/eastmoney.mjs` 的 `EM_PUSH2EX_UT`；页签脚本日 K 经 `fetchDailyKline` / `fetchDailyKlineFromUrl`。含 f57/f61 或非沪深京 secid 的请求腾讯补不了，照旧只靠东财。
  - [x] 前推记录原始快照留档（2026-12-01，建议 1）：`scripts/lib/raw-archive.mjs` 将 L-087 / L-093 本次新增冻结内容实际使用的接口 JSON 压缩写入 `data-raw/<记录>/raw/YYYY-MM-DD.json.gz`，工作流随台账提交；只作证据、不作计算输入，不回补历史，写失败只发 warning。两份 `CLARIFY-1.md` 已登记，留档规则与体积有离线测试。
  - [ ] 后续：第二读数只核对（需写 CLARIFY）；server/daily-analysis 与 forward-record 的 ut / 股池仍各自写死。
- [x] 恒指、上证月线错位一个月（2026-12-01 代码审查发现并修复）：`server/indexes.mjs` 的 `parseMonthly` 用 `toISOString()` 取 UTC 日期，雅虎月线时间戳是交易所当地当月 1 日 00:00，东八区换成 UTC 落在上月最后一天，于是每根月线都标成了上个月月末（`hsi.monthly['2026-10-31'] = 22694.77` 其实是 11-27 收盘）。美股（UTC 以西）和腾讯来源的 A 股指数不受影响。
  - 修复：新增 `scripts/lib/yahoo-bar-date.mjs`（按 `meta.exchangeTimezoneName` 取当地日期，退回 `gmtoffset`），雅虎月线统一标当月 1 日；同类写法一并改掉：`server/macro.mjs` 日 / 周线（恒指周线原标成周日）、`scripts/dcf-prefill.mjs` 周线、`scripts/lib/fx-core.mjs` 与 `market-cycle-auto.mjs` 的外汇（伦敦夏令时早一天）。
  - 存量：`scripts/fix-index-monthly-labels.mjs` 一次性、可重复地把 hsi（480 点）、sse（353 点）的月末标签挪到次日，修正后与各自日线逐月核对 59 个月全部一致；`index-snapshot.mjs` 读上一版时先过一遍同一修正，`keepRegressedMonthly` 与发布门禁另查「雅虎月线除末点外须标在 1 日」，防止错位日期回流。
  - 页面影响（指数估值页）：恒指近 1 年涨幅 −11.45% → −12.24%、价格分位 32.0% → 31.0%；上证近 1 年 −9.13% → −7.25%、分位不变 87.0%；回撤数值不变（峰值月份标签从 2017-12 / 2007-09 改为 2018-01 / 2007-10）。指数对比图里恒指、上证此前比其他指数错前一个月，现已对齐。

## 降低波动路线图（2026-11-25 登记，同日经两份独立评审修订）

目标：用户要的是**降低波动**、结论要**可靠**（「研究中」页签 `/invest/strategy-lab`）。
评审：Cursor（工程、数据与工具）[docs/reviews/2026-11-25-vol-roadmap-review-cursor.md](reviews/2026-11-25-vol-roadmap-review-cursor.md)；Claude 独立会话（量化方法与统计）[docs/reviews/2026-11-25-vol-roadmap-review-claude.md](reviews/2026-11-25-vol-roadmap-review-claude.md)。Codex 额度到 2026-11-28 才恢复，本轮未参与。

### 评审后改了什么（相对初稿）

1. **门槛重写**：以「调低上限」为对照时，「同等收益下波动低 10%」在数学上等于夏普提高约 11%，考的是效率不是降波动。改为同等波动对齐，按「效率」与「尾部」两个维度判定，压力期全部量化。
2. **候选从 5 个减到 2 个**：删去已测过的「闲置资金放国债」（只作参考行）和与波动率目标重复的「目标波动组合」。
3. **数据口径**：国债改用日度收益率（DGS5，1962 年起）定价，避免月均收益率低估股债相关；黄金主样本从 1975 年开始（美国私人可合法持有），并加「去漂移」检验，防止靠 1970 年代黄金暴涨这种一次性事件通过。
4. **第二引擎改用 pandas 直写**：`bt` 的成交、费用、再平衡约定与现行口径不同，硬套会把差异埋在框架里。开源只用 pandas/numpy 与（必要时）组合权重库。
5. **新增研究登记簿与锁箱**：今天已累计约 23 次检验，必须登记并保留真正没看过的数据，设停止规则。
6. **部署止血提前**：今天数据自动提交用完了 Vercel 部署额度，先解决再做研究提交。
7. 删去中国多资产（数据期短、只有一个利率体制），删去 VT3 复现（不采用，不提供决策信息）；新增 VT3 每月影子读数（零成本，唯一的新证据来源）。

### 需要用户回答（会改变后面的设计）

- [x] **Q1 「降低波动」主要指什么？** → 2026-11-25 用户授权代为决定：**以深度回撤为主、日常波动为辅**。 日常波动（年化波动），还是深度回撤（大跌时最多亏多少）？决定判定里哪个维度为主。
- [x] **Q2 股票上限定多少？** → **打算投入美股资金的 80%**，写入说明书 v1.1.0 第二章。 100% / 80% / 60%（对照表在「研究中」）。不依赖任何新研究，定了马上生效。
- [x] **Q3 实际账户能不能持有债券和黄金？** → 按「能」继续（美国与 A 股都有国债 ETF、黄金 ETF），实际买入由用户决定。（品种、账户类型、税务）不能的话，多资产研究对你实用价值有限，第 3–5 阶段降级或暂停。

### manager 已定（评审提出、无需用户决定）

- 多资产若主要靠 1970 年代黄金或 1981–2020 年债牛才通过，**不算通过**：去漂移版本必须不劣。
- 海外含息多资产只作最终锁箱，**美国检验通过后才取数**，只用一次；不通过不取。
- 第二引擎用 pandas 独立实现，不以 `bt` 作验收；组合权重库（Riskfolio-Lib 或 PyPortfolioOpt）只在确有需要时引入，许可证核实后写入 README。

### 第 0 阶段：立即做（不依赖新研究）

- [x] 0.1 **部署止血**（`scripts/vercel-ignore-build.sh` + `vercel.json` 的 `ignoreCommand`：只改数据且距上次部署不到 60 分钟时跳过；按过去两天的提交模拟，部署 160 → 73 次；待观察 2 个工作日）：Vercel 对只改 `public/data/**`、`data-raw/**` 的提交跳过构建（`ignoreCommand`），必要时把数据工作流合并为每日一次提交。验收：连续 2 个工作日数据更新不消耗 Vercel 生产部署额度，GitHub Pages 照常更新。
- [ ] 0.2 核对确认检验页面：GitHub Pages 上线核对；Vercel 额度恢复后（约 2026-11-26）按内容核对两站一致。
- [x] 0.3 **上限对照表补区间**（`docs/research/vol-target-confirm-2026-11-25/cap-intervals.mjs`）：用分块自助法给每档上限的波动、按日最大回撤加 5%–95% 区间，并注明「未来最大回撤可能比历史更深」。验收：页面显示点估计与区间。随后请用户回答 Q2，选择记入说明书（带日期）。
- [x] 0.4 说明书（实际升为 v1.1.0，因为新增了上限建议，属于做法层面的次版本）：第十四章补记今天 5 项研究（late-cycle、daily-execution、vol-target、vol-target-confirm、etf-volume）各一句；第十五章补「累计检验次数」一句。数字取自同源数据，过数字门禁。

### 第 1 阶段：研究纪律（小，先于一切新检验）

- [x] 1.1 **研究登记簿**（`docs/research/LEDGER.md`，L-001 至 L-020） `docs/research/LEDGER.md`：回填 2026-11 以来全部检验（日期、预注册提交、候选数、主统计量、结论）。验收：条目 ≥ 23；之后每份预注册必须引用登记编号。
- [x] 1.2 **锁箱声明**（写在登记簿：B-1 美国 1953–1972 股债组合、B-2 海外含息多资产、B-3 前推记录）（写入登记簿并提交）：① 美国 1953–1972 年股债组合（尚未看过）；② 海外含息多资产（尚未取数）；③ 2026-12 起的前推记录。规则：锁箱只在预注册提交后、为确认检验用一次；每份预注册最多 2 个确认候选；不通过后 90 天内不在同一数据上追加变体。
- [x] 1.3 **VT3 影子读数**（`scripts/vol-target-shadow.mjs`，接入每日宏观工作流，`public/data/vol-target-shadow.json`，冻结行不可改写，有测试）：每月最后一个交易日冻结一次缩放系数 k 和假想仓位，写入只增不改的记录文件。验收：每月一行；12 个月后报告，不做采用判定。

### 第 2 阶段：第二套引擎

- [x] 2.1 建 `research-py/`（仓库根目录，不进前端构建）：uv 管理，固定 Python 3.12（与仓库其他脚本一致，不用本机 3.14），只装 pandas、numpy、pytest；`uv.lock` 入库；README 写一条命令即可运行。
- [x] 2.2 **pandas 独立实现现行 E1 口径**（2026-11-25 完成：夏普、扣费夏普、年化、按日回撤与 JS 一致到约 1e-15，逐层测试 6 项；GitHub Actions `research-py.yml` 在引擎或输入改动时复跑）（次月第 3 个交易日成交、股息与现金按交易日分摊、每日再平衡、首次建仓不计费）。输入直接读现有冻结文件并核对 sha256，不另取数据。从 Node 侧导出逐日净值作对照文件，逐层断言：成交日 → 每期参数 → 逐日仓位 → 逐日收益 → 逐日净值 → 汇总数字。验收：夏普与 0.593 差 < 0.0005、按日最大回撤与 −33.0% 差 < 0.001、年化与 10.3% 差 < 0.0005；逐日净值相对误差 < 1e-9。
- [x] 2.3 写清楚：两套引擎一致只证明「代码没写错」，不证明「结论可靠」。

### 第 3 阶段：美国多资产数据（只整理数据，不算任何组合）

前提：Q3 的答案是「能持有债券或黄金」。

- [x] 3.1 股票：按月末收盘与第 3 个交易日成交口径的含息收益（不用月均价）。
- [x] 3.2 国债：1962 年起用 FRED 日度 DGS5 的月末值与第 3 个交易日值定价，久期固定 5 年；1953–1961 年只有月均值 GS5，单独标注口径。复核 1994 −4.4%、2008 +12.7%、2022 −8.5%；与 IEF 等 ETF 重叠期的年收益同号、量级接近。
- [x] 3.3 黄金（实际：1975–1998 德国央行法兰克福定价 ÷ 同日汇率，1999-01 至 2000-08 世界银行月均价插值，2000–2004 COMEX，2004 年起 GLD 加回年费；伦敦金定价有再分发限制未用）：主样本 1975-01 起；来源与再分发许可需核实，至少一个第二来源月度抽样核对；2004 年后与 GLD 年收益对照。另取 CPI（用于去漂移检验）。
- [x] 3.4 现金：3 个月国库券（已有）。
- [x] 3.5 **数据核对表**（`research-py/data/CHECKS.md`：10 项通过；国债与 IEI 年收益同向 18/18、相关 0.99；黄金与世界银行月均价绝对误差中位约 0.2%，3 个例外月份有说明）：每个序列记录来源、起止、与第二来源 ≥ 12 个抽样点的差异（相对误差 < 0.5% 或写明原因）、首次被本项目看过的日期与用途。验收：提交里没有任何组合级统计量。

### 第 4 阶段：预注册与美国检验

- [x] 4.1 **门槛校准**（`calibration.json`：B0 尾部指标相对标准误 19%–30%，门槛据此抬高：CVaR 训练 19.0%／验证 18.8%，最深 3 段训练 29.8%／验证 21.4%）（只用对照组 B0）：分块自助法（块长 12）估计 B0 的月度 5% CVaR、最深 3 次回撤均值的抽样标准误；尾部改善门槛取「10%」与「1 个标准误」中较大者。只出现 B0 的数字。
- [x] 4.2 **预注册**（`docs/research/multi-asset-2026-11-25/PREREG.md`，登记 L-021；以尾部改善为主判定，事前预期大概率不通过）（算任何候选之前提交并推送），固定：
  - 候选 C1：v2.2 决定股票比例，其余在 5 年期国债与黄金之间按倒数波动分配；候选 C2：股、债、金按倒数波动加权。「闲置资金全放国债」只作参考行。
  - 对照 B0：v2.2 × 系数 + 现金，按**同等波动**对齐（每段分别计算，只用于评估）。
  - 参数：倒数波动（不用含相关性的方法）、波动窗口（36 个月或 252 日，二选一写死）、月末定权重次月第 3 个交易日成交、不加杠杆、黄金上限（写死或明确不设）、成本（股 0.10%、债 0.05%、金 0.15% 每单位换手，另扣持有费，费率需核实）。
  - 判定：训练期（1973–1999）与验证期（2000–2026）都满足——效率与尾部两个维度都不劣（夏普差 ≥ −0.03，尾部两项不深于 B0 5% 以上），且至少一个维度实质改善（夏普差 ≥ +0.05，或尾部两项都浅 ≥ 4.1 的门槛）；主维度按 Q1 的答案确定。
  - 压力期量化：1973–1981、2007-10 至 2009-03、2022 全年（有日度数据时加 2020-02 至 03），段内累计收益不低于 B0 超过 2 个百分点、段内最大回撤不深于 B0 2 个百分点以上；1973–1981 年年化不低于 B0 超过 1 个百分点。
  - 去漂移检验：黄金换成「CPI + 去均值波动」，债券扣除 1981–2020 年利率下行的漂移；两种情况下候选仍须「不劣」。
  - 锁箱：美国 1953/1959–1972 年股债（无黄金）须「不劣」。
  - Holm 族 = {C1, C2}；写下事前预期（例如「预计训练期不通过的可能性大」）。
- [x] 4.3 **执行**（2026-11-25：C1、C2 都不通过，五个条件均不满足；独立第二实现发现一处 C1 黄金上限错误，改正后两套实现一致到 3e-15，结论不变；见 `docs/research/multi-asset-2026-11-25/README.md`）：JS 与 pandas 两套实现各算一遍（差异 < 0.001），独立审稿逐条核对判定，结果放「研究中」，写入登记簿。
- [x] 4.4 **海外锁箱**——不启用（4.3 未通过）（只在 4.3 通过时）：≥ 4 国含息股票 + 本国国债 + 短期利率，取数晚于预注册提交，只用一次；过半国家满足 4.2 的两个条件。不通过不回头改美国规则。

### 第 5 阶段：上线或停止

- [x] 5.1 **通过**——不适用（4.3 与 4.4 都通过，且用户同意）：规则写进网站代码（与回测共用），页面显示股、债、金比例；按说明书第十六章升主版本。前推验收只看「12 个月实现波动落在预注册区间（例如预期 × 0.7–1.4）」与「每月持仓与规则零差异」，不对收益做判定（12 个月收益没有检验力）。
- [x] 5.2 **不通过**（已执行：「研究中」与登记簿已更新；降波动继续用美股上限 80% + 现金；90 天内即 2027-02-23 前不在同一数据上预注册本方法的参数变体）：如实记录在「研究中」与登记簿，降波动继续用调低上限；执行停止规则。

### 并行

- [ ] A 股 ETF 择时 v0.1：2027-05 中期复核、2027-11 决定是否采用；按「执行一致、回撤在预期区间」验收，不按收益。
- [ ] 宏观攻守前推：每月冻结检查（已有自动检查）；前推记录是唯一真正没见过的数据，价值最高。

### 落地与之后（2026-11-25 登记）

结论：**宏观攻守 v2.2 + 美股上限取投入资金的 80%，其余放现金或短期国债。** 今天检验过的其他办法（月中刹车、按日执行、波动率目标、A 股加成交量、加债券和黄金）都没能证明更好。

- [x] 落地：宏观攻守页与综合策略页的「你的股票仓位上限」默认改为建议值 80%（自己设过的值优先），并写明依据；说明书 v1.1.0 第二章已写入。
- **暂停新研究**：没有新的、真正没看过的数据之前，不再开新的仓位检验；只做下面的到期复核。
- [ ] 2026-11-27 前后：Vercel 额度恢复后，按内容核对 Vercel 与 GitHub Pages 一致；看部署跳过规则是否把每日部署次数降到预期（约一半）。
- [ ] 每月初：核对宏观攻守月末冻结与 VT3 影子读数各多一行（都有自动任务与检查，只看是否正常）。
- [ ] 2027-02-23 起：多资产检验的 90 天停止期结束；如果没有新数据或新理由，不重开。
- [ ] 2027-05：A 股 ETF 择时 v0.1 影子运行中期复核（按执行一致、回撤在预期区间验收，不按收益）。
- [ ] 2027-11：A 股 ETF 择时决定是否正式采用；VT3 影子读数满 12 个月，报告实际表现，不做采用判定。
- 什么情况下值得重新研究：前推记录积累到 2–3 年、出现一次明显的大跌可以检验；或者有了新的、真正独立的数据（例如海外含息多资产）且有具体理由。

### 新想法：趋势交易 + 市场宽度「进攻增强」页（2026-11-26 用户提出）

用户问：趋势交易加市场宽度能否单独做一个新页面，用来增强进攻；要求科学、有效地确定。

- 先做的是**立项评估，不是回测**：和已做过的 L-011 牛市加码叠加、L-012 行业动量卫星（`docs/research/trend-overlay-2026-11-25/`）、L-013 防守结束后加码、L-008 雷达宽度指标（宽度转弱后回报反而更高）逐项对照，写清楚哪些已经被否、哪些是真的没测过。
- 美国 1973–2026 年月度数据已用掉约 60 次，「暂停新研究」仍有效；要做就得找真正没看过的数据（锁箱 B-2 海外、其他市场宽度、前推记录），或者只做影子运行。
- [x] 立项评估与预注册草稿（2026-11-26 完成，`docs/research/offense-trend-breadth-2026-11-26/`）：**现在不做进攻页面**。用宽度或趋势加仓位的写法已否 11 个（L-009 M4、L-011、L-013）；想多拿进攻最直接的是把上限从 80% 调回 100%（年化 9.2%→10.3%，按日回撤 −27.0%→−33.0%）。唯一可检验的方向是「可交易行业动量卫星 + 宽度过滤」，判定只能放在没看过的海外行业指数上，预计大概率不通过。
- [ ] 等用户决定：是否执行 `PREREG-draft.md`（需先核实海外行业指数的来源与许可）。
- [ ] 预注册通过且检验通过 → 再做页面；不通过 → 登记簿记录，不做页面。

### 牛市后期防守（2026-11-26 登记）

研究：L-022 雷达 + VIX 趋势、L-023–L-025 牛市后期多维预警（都不通过，裂缝多在回调开始后出现）；Cursor 与 Claude 独立评审建议停下择时线；L-026 股票部分长期防守/低波倾斜（通过，但好处是效率不是少跌）。

- [x] 预警读数前推记录：`scripts/late-cycle-shadow.mjs` → `public/data/late-cycle-shadow.json`，接入每日宏观工作流，冻结行不可改写，有测试（与研究的 W1 月份逐月一致）。只记录，不影响仓位。
- [x] 防守倾斜 ETF 影子运行（2026-12 至 2027-11）：`scripts/defensive-tilt-shadow.mjs` → `public/data/defensive-tilt-shadow.json`，接入每日宏观工作流；记录 SPY、XLP、XLV、XLU、USMV、SPLV 月收益、S1/S2 倾斜组合与研究口径篮子的跟踪差；只检验执行一致，不对收益做判定。
- [ ] 2027-12：防守倾斜影子运行期满，报告跟踪差，由用户决定是否采用。
- [x] 说明书 v1.2.0 第十四章写明防守倾斜的证据与代价，标为影子运行、不生效（「股票部分怎么买」单独成章等影子期满再定）。
- [x] Claude 评审建议的三件事（用户授权代为决定，2026-11-26）：说明书 v1.2.0 写清上限按当前总值计算（与回测一致）；第十章与综合策略页加「偏热时的纪律」；事先写明偏热时标普跌 20% 按 80% 上限约跌 14%。
- 2027-02-24 前不在同一数据上试五道裂缝、倾斜比例、篮子或窗口的变体。

### 趋势防下跌（2026-11-26 登记，用户要求「做不到左侧防回调，就做趋势防下跌」）

- [x] 德鲁肯米勒「逃顶」核查：`docs/research/druckenmiller-2026-11-26.md`（9 月减 AI 敞口属实；「不做多股票」是 11-17 才说，那时标普已低于高点约 6%）。
- [x] 三份独立设计意见（趋势量化、流动性、统计）+ Cursor 与 Claude 两份预注册审稿 → L-027 预注册 `a13b6f41`。
- [x] L-027 结果：现行十个月均线（C1）与破位封顶 50%（C2）在 1872–1934 年都「部分成立」（8/8 段少跌，安慰剂不显著）；C2 叠加 v2.2 在 1973–2026 年没有加分。规则不变；说明书 v1.2.1 第六章补证据；C2 读数进 `late-cycle-shadow.json` 的 `trendCap`。Python 第二实现一致。
- [ ] 前推观察：每月看 `trendCap`。如果以后出现「宏观没降仓但价格破位、随后深跌」的行情，记录 C2 会少亏多少；积累 2–3 次再决定是否重开。
- 美国 1871–1934 年（B-5）已用掉；2027-02-24 前不在同一数据上试均线长度、封顶档位、缓冲带变体。

### 规则可信度与期权保护（2026-11-26 登记，用户要求「用开源量化工具继续研究，课题你来定」）

- [x] L-028 过拟合审计（`docs/research/overfit-audit-2026-11-26/`，arch 的 SPA/StepM/MCS + DSR + PBO）：按 86 次挑选校正后 DSR 0.40，不能排除优势来自挑选；参数 PBO 0.62；1,058 个变体里 SPA p 0.034；MCS 分不开 v2.2、单纯均线与恒定仓位。规则不变，说明书 v1.2.2 补「多重检验校正」，预期同波动夏普约 0.56。numpy 第二实现一致。
- [x] L-029 期权保护（`docs/research/option-hedge-2026-11-26/`，CBOE 策略指数）：PPUT「部分成立」（急跌少亏约 23%，但同等少亏下与降仓到约 46% 一样贵），CLLZ「不起作用」。不采用。
- [ ] 将来的研究题目「简化规则」（L-028 T3 判与单纯均线、恒定仓位不可区分）：只能用前推数据或新数据检验，现在不做。
- [ ] 前推观察 VXTH（VIX 看涨尾部对冲）：探索项里看起来最好，但只有 2008、2020 两次事件；以后出现急跌时记录它的表现，不据此采用。
- 读法提醒：靠前推记录在统计上确认 v2.2 需要约 33–124 年；复核看下一次大熊市里是否按预期降仓、少亏。
- [x] L-030 防守部分放趋势过滤债券（`docs/research/defensive-trend-2026-11-26/`，锁箱 B-2，14 国）：C1「不通过」（14 国全改善、安慰剂 p 0.006，但利率上行月仍 −1.4 个百分点/年）；C2「长期更好，但利率上行期吃亏」。防守部分继续放现金；B-2 已用掉，2027-02-24 前不在这份数据上试变体。
- 「低频量化最终方案」（2026-11-26 给用户）：上限 80% + 宏观攻守 v2.2 作大熊市保险 + 宽基指数 + 防守部分现金；A 股 ETF 择时与防守倾斜等影子期满再定。放弃条件：下次标普跌 25% 以上而规则在谷底前没降到 50% 或以下，退回「只保留上限」（L-031 后由「上限 + 十个月均线」改来）。
- [x] L-031 十个月均线 14 国确认（`docs/research/trend-14-2026-11-26/`）：C1、C2 都「不通过」——时机显著（安慰剂 p 0.005，14 国全部 L < 1），但 L 只有 0.966 / 0.888，全周期为正约一半，t+2 执行全周期为负。与 L-027 的 L 几乎相同：作用真实但很小。

### 雷达数据补长（2026-11-26，用户要求「数据不全就补」）

- [x] 融资余额 ÷ GDP 补到 1947（1997 年前用 Z.1 券商应收客户款项代用）、Put/Call 补到 1995（Cboe 早期存档）、企业利润 ÷ GDP 补到 1947。都是展示指标，计分与雷达回测不变。补不了的缺口记在 `data-raw/market-radar/SOURCES.md`。
- 读法：雷达没通过检验不是因为数据短：9 项计分指标里 8 项 1953 年前就有数据，只有融资余额同比从 1998 年起（它用固定阈值，历史长短不影响读数）。
- [ ] 2027-02-24 以后（L-022 的 90 天冷却期结束）才考虑用新补的数据做雷达检验；1947–1997 年的融资余额代用序列从未进过任何检验，可作那时的确认样本。没有具体假设就不做。

### 纳指与半导体超配、流动性（2026-11-26，用户提出）

- [x] L-032：纳指 / SOX 相对 200 日均线、科技 / 电子设备市值占比四种口径都「没有预测力」；作为展示指标加入雷达「科技与半导体」组（`nasdaqGap`、`soxGap`、`techShare`、`chipsShare`）。美银基金经理调查只有当期读数，无法检验。
- [x] L-033：实际 M2、美联储净流动性并入「货币与流动性」支柱，都「不采用」。
- [ ] 若以后要把 L-032 的读数作雷达计分候选：2027-02-24 后、以标普为目标重新预注册；目前结论是「没有预测力」，没有理由做。

### 跨国轮动与更多过热读数（2026-11-26，用户提出「找低频量化策略」「补充类似的指数」）

- [x] L-034 跨国动量轮动：美国 / 海外二选一「不通过」（和各持一半打平），14 个市场挑最强 5 个「不稳定」（2002 年后更差）；2014 年后只持有美国最好。方案维持宽基、不轮动。
- [x] L-035 更多过热读数：罗素 2000、恒生、上证相对 200 日均线，能源、金融占美股市值都「没有预测力」，49 个行业面板「方向偏负、不显著」；五项作为展示指标加入雷达（`russellGap`、`hsiGap`、`sseGap`、`energyShare`、`finShare`）。
- [ ] 锁箱 B-6（KF 49 行业 1926–1973 年的占比读数）保留；只有出现新的、有理由的行业过热假设时才一次性使用。
- [x] L-036 多资产趋势 + 动量轮动（用户提出）：两个写法都「不稳定」，未达「新开页签」条件，结果放「轮动」页签；方案不变。
- [x] L-037 美股板块轮动（用户提出）：两个写法都「通过」；按用户要求，通过的研究不放「研究中」，移到新的「通过检验」页（/invest/verified，板块轮动、防守倾斜各一个页签，逐条写明不加入综合策略的理由）；2011 年后已跑不赢大盘、国内难以照做，仓位不变。
- [ ] 板块轮动 ETF 影子记录 2026-12 至 2027-11（`scripts/sector-rotation-shadow.mjs`，每日工作流自动冻结）；2027-12 与防守倾斜、A 股 ETF 影子一起复盘，由用户决定。
- 低频方向现状：估值、趋势（3 套数据）、波动率目标、多资产、防守倾斜、期权、债券防守、行业动量、跨国轮动都已检验；还没做的主要是「因子倾斜（价值 / 动量 / 质量 ETF）」和「再平衡频率与阈值」，前者与 L-026 防守倾斜高度重叠，后者影响小，暂不排期。

### 情绪极值 + 估值极值 + 择时（2026-11-27 用户提出）

用户问：三者结合效果是否可能更好。判断：**只有一侧值得测，而且大概率只能得到「部分成立 / 证据不足」**。

- 卖出侧（贪婪 + 高估 + 破位 → 减仓）**不做**：估值无预测力（L-001、L-002），过热读数无预测力（L-032、L-035），牛市后期多维预警不通过（L-023–L-025），趋势的作用真实但很小（L-027、L-031）；也属于「明确不做」里的「继续在股票什么时候减仓上加规则」。
- 买入侧（恐慌极值 + 估值偏低 + 趋势企稳 → **v2.2 还在防守时提前回到中性**）没测过，有理由：L-022 事后发现「利差走阔 ≥ 0.20 且 VIX 趋势 ≥ +20%」的 17 段里 16 段之后 12 个月上涨，其中 13 段宏观攻守正在偏防守或防守，正是现行规则踏空的部分。和 L-013 不同：L-013 测的是防守**结束后**再加一档（不采用），这里是防守**期间**提前回来。
- 代价要先说清：提前加仓会增加波动，和「同等仓位下降低波动」的目标方向相反，好处只能是少踏空、多拿收益；三个条件同时成立的事件很少（美国估计 5–10 次），检验力低。
- [x] 立项评估（2026-11-27，`docs/research/panic-value-trend-2026-11-27/ASSESS.md`，只数事件、没算任何收益）：**事件不够，不预注册**。美国 1973–2026 年三者同时成立只有 4 个独立事件（1975-02、1980-05、1982-09、1984-08，都在 v2.2 防守中，合计只改 24 个月仓位）；CAPE 自 1990 年代起几乎一直高于历史中位数，估值条件把 1985 年以后全部筛掉。美国 1871–1934 年 3 个、1950–1972 年 1 个、A 股 6 个，都没有宏观档位，检验的不是同一个假设。要被识别，事件窗口内超额需约每月 3%（股票溢价的 6 倍）。不是登记簿意义上的检验，不占 L 编号。
- [x] 前推记录（2026-11-27）：`public/data/late-cycle-shadow.json` 每月冻结 `panicValueTrend`（利差扩大、VIX 趋势、是否同时过线，CAPE 值与 1900 年以来分位，月均价对十个月均线，宏观档位）；只记录，不影响仓位，也不改变原有预警读数的冻结时点。记的是原始值，将来按 ASSESS 第三节的口径（CAPE 1881 年以来扩张分位、「重新站上均线」= 上月在下、本月在上）可以直接复算。
- [ ] 2027-02-24 以后如仍想做：唯一有一点样本的写法是**去掉估值条件**的「恐慌 + 趋势企稳 + 防守中」（美国 1973–2026 年 7 个事件），只能作探索；确认只能靠前推，主口径平均约 13 年才出现一次。没有新数据（如 1919–1949 年 Baa−Aaa、A 股信用利差与 iVX）就不排期。

### 明确不做

- 继续在「股票什么时候减仓」上加规则。
- 以 `bt`、vectorbt 作复现验收；在 Python 3.14 上固定量化依赖。
- 同一份预注册检验 2 个以上确认候选；不通过后在同一数据上换参数再试。
- 用月均收益率配月末股票做多资产主分析；只用价格的海外股票指数做多资产外部验证。
- 把 2000–2026 年（股债负相关、债牛）的通过当强证据。
- 现在启动中国多资产。

## 已完成（2026-10-07）

| 项目 | 位置 |
|---|---|
| DCF 5×5 敏感性矩阵（折现率×永续增长率） | `src/features/dcf/sensitivity.ts`，`/dcf` |
| 风险贡献视图（复现书 9.7：恒生科技 55%） | `src/features/plan/riskContribution.ts` |
| 交易前检查单与 48 小时冷静期（可提前执行并留痕） | `src/features/plan/preTrade.ts` |
| 公司研究页 → DCF 预填、加入候选 | `src/features/dcf/prefill.ts`，`CompanyDetail.tsx` |
| 历史情景压力测试（5 个固定窗口，缺数据不替代） | `scripts/gen-stress-scenarios.py` → `src/data/stressScenarios.ts` |
| 币种敞口 | `src/features/plan/currencyExposure.ts` |
| 自由生活覆盖率（股息利息与 4% 提款并列、备用金月数） | `src/features/plan/cashflow.ts` |
| 无障碍与交互基础（焦点环、页签键盘导航、跳转链接、AA 对比度、减少动效） | `src/index.css`，`PageTabs.tsx`，`App.tsx` |
| 配置与纪律页拆为四个小节；页签与小节写入 URL | `InvestmentPlan2026.tsx` |

## 待实施（需要用户先提供数据或确认会长期维护）

### 1. 轻量穿透：识别“虚假分散”
- 目的：底仓 ETF 的重仓股与主动持仓叠加后，同一巨头（如英伟达、腾讯）的真实暴露是否越过 4%~5% 红线。
- 范围：只维护核心 ETF（标普500、恒生科技、红利低波、A 股宽基）的前十大重仓，每季度手工更新一次；只检查与主动持仓的重叠，不做全量穿透。
- 需要用户提供：各 ETF 前十大重仓及权重（以基金公司披露为准，须写明日期）；主动持仓清单与金额。
- 数字必须有出处和日期；不用记忆里的权重。
- 建议位置：“配置与纪律 → 风险透视”小节内，新增数据文件 `src/data/etfHoldings.ts`。

### 2. 核心仓 vs 主动仓的收益对比
- 目的：用事实检验那 20% 主动额度是否值得保留。
- 范围：只做两块（核心、主动）的时间加权收益对比，用同币种、含分红、风险适配的基准。**不做** Brinson 归因。
- 前提：用户愿意长期录入出入金与期末净值；样本期短时结论只作参考，页面须写明不能据此证明有无 Alpha。
- 维护成本最高，建议确认会长期使用后再做。

## 已开始实施（2026-10-17）

### 3. A 股 / 港股长周期牛熊识别与战略仓位面板

- [x] 观察版面板：宏观温度 → 牛熊周期（`/monitor?tab=market-cycle`），投资首页提供入口。
- [x] 三市场真实周 / 月行情快照、MACD / RSI / BOLL计算、六维证据、缺数 / 过期校验、本机复盘与备份。
- [ ] 完整策略验证与扩展数据接入：见[完整需求及交付范围](requirements/2026-10-17-cn-hk-market-cycle.md)。
- 目标：识别 3～5 年级别市场周期，每周 / 每月约 15 分钟复盘；结合估值、资金、宽度、宏观、周月技术与海外环境，支持分批建仓、持有、减仓及退出的条件化判断。
- 状态：已实现观察版，估值 / 资金 / 宽度可带来源补录；尚未完成六维全自动数据接入和多周期策略回测，不标记整个策略已验证。
- 用户原方案的阈值、仓位档位与市场权重均保留为待验证假设；先区分 A 股 / 港股口径、定义信号冲突与缺数处理，再讨论执行。

## 第一期「从这里开始」/ 第二期「我的计划与持仓」上线验收（2026-11-15 更新）

规格：[newcomer-entry](reviews/2026-11-14-newcomer-entry.md)、[my-plan §12–13](reviews/2026-11-14-my-plan-spec.md)。代码测试不能代替以下外部验证。

- [x] Supabase 执行 `202611140002_investment_plan.sql`：表 1 行、revision 0；写入函数存在；anon 不能读表或调用函数，service_role 可写（2026-11-15 在 SQL 编辑器核对）。
- [x] `202611140001_candidate_alert_log.sql` 已执行（表存在）。
- [x] 生产 `/api/market-data/plan-sync` 不带口令 GET/PUT 均 401。
- [x] 站长同步实测（生产）：读取云端（空，版本 0）→ 本机改动后未重新比较时拒绝上传 → 比较后上传成功（版本 1）→ 再比较与基线一致。口令存于本机 `~/.businessweb-plan-sync-token`（Vercel 中为 sensitive，读不出）。
- [ ] 周报 dryRun（`bash scripts/weekly-dryrun.sh`，2026-11-15 选择跳过，改为核对 11-16 周一实际周报）：`?weekly=1&dryRun=1`，检查计划一节只有日期与待核事项、无金额。需要 `CRON_SECRET`（本机未保存）；拿不到则以周一实际周报邮件核对。
- [ ] 周报纳入计划提醒：勾选框默认关闭，由站长决定是否开启。
- [ ] 两个日历实测 `.ics`（如苹果日历、Google 日历）：提醒时间正确、内容无金额。2026-11-15 站长暂无日历可测，保留待办；格式与无金额由单测覆盖。
- [x] 手机实测（2026-11-15，一加 8T / Android 14 Chrome，生产站）：`/invest/start` 与 `/invest/my-plan`（空态、四步向导每步、完成后首页）在 360px 及模拟 300/375/390px 均无横向滚动；自测单选项可点区域 ≥44px；空计划首页显示「还没设检查日」与待核事项，不显示安全结论。
- [x] 键盘走查（桌面 Chrome）：两页连续 Tab 40/56 次，焦点均有 2px 焦点框且在视口内，「跳到主要内容」为第一个焦点；唯一无焦点框的是浏览器插件 Automa 注入的元素，非本站。未逐题用键盘答完 9 道自测（单测已覆盖）。
- [ ] 5 位真人走查（新手、小额定投者、每周 2 小时研究者、已有个股者、近期要用钱者），各能用自己的话说出下一步与「不是买卖指令」。模拟走查不能冒充。

## 「择时＋只认金叉」规则验证（2026-11-15 登记，标准事先写定）

来源：朋友仓库 ETF 策略的[样本外检验](research/2026-11-15-friend-etf-strategies-oos.md)。优选名单不引入；只验证规则本身能否作为**降低回撤的观察信号**。未全部通过前除实验页外不接入任何页面、不标「已验证」。脚本：`scripts/research/etf-strategy-oos/`。

- [ ] ① 长历史指数检验（`etf-timing-research.yml`，GitHub Actions 手动/脚本改动时运行）：中证全收益指数（含分红）2011 年起，信号次日收盘成交、单边 0.1%。**通过标准**：2015 股灾、2018 熊市、2021—2024 下跌三段里，择时最大回撤都不超过一直持有的 70%；全期扣费后年化不低于一直持有 −1 个百分点。结果：[etf-timing-long-history](research/etf-timing-long-history.md)。
  - **2026-11-15 结果：部分通过（不改标准）**。大跌回撤 14/15 通过（上证50 在 2018 熊市未过）；全期年化 9/15 通过——沪深300、上证50、中证红利、医药、金融地产、通信跑输一直持有 1.5～5 个百分点/年；中证500/1000、材料、工业、信息等中小盘与周期成长类收益与回撤双优，2011—2018（规则未见过）同样成立。结论：可作为中小盘/周期类的回撤保护观察项；对大盘蓝筹与红利代价大于收益。
- [ ] ② 影子运行（2026-11-15 首份快照完整 76/76；`etf-timing-shadow.yml`，2026-11-17 起每个工作日收盘后自动）：冻结名单 `universe.json`（76 只，按表现增删须换版本号）每天记录择时状态与每只信号到 `data-raw/etf-timing-shadow/`；只在实验页 [/lab/etf-timing](https://business-web-black.vercel.app/lab/etf-timing) 展示（不进导航、noindex、标明观察中/不是买卖指令）展示，另有发给站长本人的次日早间观察邮件（有新信号或择时翻转才发，同样标明不是买卖指令，见 [数据维护](data-maintenance.md#etf-择时观察邮件2026-11-17-新增)）。**通过标准**：连续 6～12 个月，实际记录的回撤控制与收益和回测预期大致一致（事后按快照复算，与一直持有、20 日线基准比较）。
- [ ] ③ 应用：①② 都通过后再定。首选用法：牛熊周期面板中作为「趋势风控」观察证据，与估值/资金/宽度并列；不进 `/invest/start`、`/invest/my-plan`，不输出买卖指令。

### 补充检验：R1（创业板50÷红利低波）与择时+KD10（2026-11-15 登记，跑数前写定）

同事提到 R1；朋友仓库曾加入又当天删除（未说明原因）。KD10 为朋友「择时+KD10」方案（MACD 金叉或站上 10 日线且 K−D≥5.3 买；死叉或熊市破 10 日线卖）。数据：中证官网价格/全收益指数、新浪创业板指（399006，2010 起）与创业板50（399673，2014-06 起）。被交易标的、窗口、成本、两项标准与 ① 相同。脚本：`scripts/research/etf-strategy-oos/bt-r1.mjs`。

- [x] **A. R1 能否替代 R2 做短线择时**。比较 R1a=创业板50÷红利低波、R1b=创业板指÷红利低波、基准 R2=创业板指÷中证红利（均为价格指数、高于 20 日线为牛），都套在「择时＋只认金叉」上，15 个全收益指数。R1a 只能从 2014-07 起，因此三者统一在 2014-07 起比较，另报 R1b 2011 起。**判定**：「两项都过」个数比 R2 多 ≥2 个，且各指数全期年化相对 R2 的中位差 ≥0，才算 R1 更好；差在 ±1 个以内记为「无实质差别」；否则「更差」。
- [x] **B. R1 能否做周期位置（高低估）参考**。周线比值（R1b 2010 起、R1a 2014 起）在「此前所有周」中的历史分位（只用当时已知数据，至少 3 年历史后才计）。看未来 52 周创业板指相对红利低波全收益的超额。**判定**：分位 ≥80% 的周之后平均超额，比分位 ≤20% 的周之后低 ≥15 个百分点，且 2019 年前、2019 年后两段方向都成立，才算「有周期参考价值」。另列 2015-06、2018-10、2021 年中、2024-02 前后的分位作描述。注意：52 周窗口重叠，独立样本只有约 10 个，通过也只是弱证据。
- [x] **C. KD10 是否优于「只认金叉」**。同一择时（R2）下 KD10 对比只认金叉，15 个全收益指数（全收益指数只有收盘价，KD 用收盘价近似，结果需打折扣）。**判定**：「两项都过」个数多 ≥2 且全期年化中位差 ≥0 才算更好。另跑阈值 0 / 3 / 5.3 / 8：若结果随阈值大幅跳动，记为「疑似拟合」。
- **2026-11-15 结果**（[报告](research/2026-11-15-r1-kd10.md)）：A 无实质差别（信号 93% 相同，年化略低），短线择时继续用 R2；B 创业板指÷红利低波周线分位通过（高减低分位未来 52 周超额 −43，两段同向；独立顶底仅约 2 轮，弱证据），创业板50 口径因 2019 年前无数据未通过；C KD10 无实质差别，阈值 0～8 结果稳定但无改善。后续：可把 R1 分位作为牛熊周期面板的风格温度计观察项（另行设计，不作择时）。
- 无论结果如何都不改实验页名单、不进导航；结论只写进研究报告。
## 验证待办
- [x] （2026-11-27 Playwright 走查 114 个路由 × 390/360 两档宽度：页面级横向溢出为 0，宽表格都在可横滚容器里，无需改代码）用手机宽度实际查看“配置与纪律”各小节：风险透视、压力测试等宽表格是否可横向滚动、不撑破页面（上一轮只验证了桌面截图）。
- [x] （2026-11-27 自动走查 71 个路由：跳转链接修好、全局焦点环统一可见、页签方向键 / Home / End 按 WAI-ARIA 修好并补测试；/trading-philosophy 章节目录改为导航（原先误用页签语义）；/limit-up-analysis 的「陷阱」查实是走查脚本造成的假象，不改。真机未测）真机用 Tab 键走一遍：跳转链接、页签方向键、焦点环在各页是否清晰。
- [x] （2026-11-27 全站 80 页 WCAG 计算：secondary 达标；`--text-tertiary` 再调到 #757065，彩色正文改用 ink 变量，硬编码浅灰换成变量，不足组合 60 → 3，剩下的是导航当前项品牌绿 4.36，保留）对比度改动（`--text-secondary` #7A766B→#6B675C，`--text-tertiary` →#857F72）全站目视检查一遍有无不协调处。

## 明确不做
- Brinson 收益归因：对个人五资产组合是过度设计。
- 滚动相关性热力图：相关性本身不稳定，决策价值有限。风险贡献功能已用同一份协方差。
- 完整 TWRR/MWRR 净值系统：除非确认会长期手工维护。
- 备用金可撑月数等数字**不用估算值**：必须由用户填入真实开支。

## 维护提示
- 压力测试新增窗口：改 `scripts/gen-stress-scenarios.py` 的 `SCENARIOS`，运行脚本重新生成数据文件，不要手改生成物。
- 风险测算的波动率与相关系数来自书第 9 章 9.7 同一段数据（2020-07~2026-09）；书中口径更新时需同步 `riskContribution.ts`。
- `tsc -p tsconfig.json` 有既存配置报错（`.ts` 扩展名导入），与上述改动无关；以 `npm test` 与 `npm run typecheck` 为准。

## 牛熊周期自动化升级（2026-10-17 四执行器审查后）

- 审查与交叉讨论已完成：Claude、Antigravity CLI1.4.0、Kimi、OpenCode MiniMax-M3；[团队裁决与实施顺序](reviews/2026-10-17-market-cycle-automation-team.md)。讨论轮仅方案与数据源核验；随后用户明确授权实施。实现说明见[自动数据与周度留档](market-cycle-automation.md)。
- [x] P0：标准事实/质量契约、按频率新鲜度、分源容错、有效产物发布与自动周度留档。
- [x] P1已落地：PE/国债字段映射、完整分页5年ERP、融资原值、港股官方月PE、CNH/HKD接入。
- [ ] P1剩余：融资同口径成交额分母、港股至少5年可靠PE历史；缺口不伪造占比或分位。
  - 2026-11-27 调研与实现（`.dev-team` 报告 cycle-gaps / cycle-impl）：融资分子改为沪深交易所官方融资买入额之和、分母沿用沪深 A 股 + 上市基金成交额（不含北交所，非融资标的内部口径，已写进页面说明）——**观察可用**，需境内网络跑一次 `market-cycle:update` 才进生产快照；港股 5 年 PE：恒生指数公司月报可回溯约 5 年，但**许可未清**（条款未允许自动抓取与公开展示），未许可前不扩抓，等用户向恒生指数公司问询。融资标的内部真同口径仍不可得，继续标缺口。
- [x] P2基础：沪深300官方成分、MA200统一日期/95%门禁、40请求分批缓存、名单归档及6只沪市ETF份额。
- [ ] P2剩余：沪深300首次缓存自动补齐及连续周验证；恒指/恒生科技完整当期名单自动源、深市ETF覆盖。
  - 2026-11-27：深市 5 只宽基 ETF 份额已接入（深交所日报，T+1）；恒指 / 恒生科技当期成分已有公开 API 在用（成分生效日历史仍无免费来源）；沪深 300 冷启动需观察 2–4 周连续周后再勾。亿牛 PE 2026-10-30 起停更，已不再按 14 天判过期。
- [x] P3观察层：赔率/趋势/风险/质量分层输出、两份真实相邻完整周确认、同周重跑不增加次数、自动周报。
- [ ] P3策略验证：PIT、费用后、样本外与简单基准比较；影子运行不代表收益有效。
- 不采纳未经核实的并发安全阈值、运行秒数、免费额度或零成本保证；官方港股PE当前文件只有12个月，不冒充5年分位。

## A 股「市场情绪」模块（2026-10-21 登记并完成首版）

目标：在 `/daily-analysis` 增加「市场情绪」模块，覆盖涨跌统计、市场量能、涨停表现、大幅回撤、权重表现。
数据必须由我们自己的脚本用公开行情生成；不抓取、不逆向第三方 App 的私有接口（开盘啦 App 的情绪页走非公开接口，条款不允许，且接口易变）。

- [x] 先核实：`scripts/daily-analysis-snapshot.mjs` 现有取数是否覆盖全市场逐只日行情（决定下面能算多少）。
- [x] 涨跌统计：已有上涨/下跌家数、涨跌停数与封板率；补涨跌幅分布区间（如 >5%、3–5%、0–3%、平盘、反向）。
- [x] 市场量能：已有成交额；补与前一交易日、近 5 日均值的对比。
- [x] 涨停表现：昨日涨停股今日平均涨跌幅、红盘率、再涨停数。
- [x] 大幅回撤：昨日涨停/强势股今日跌幅超阈值的数量与名单（阈值待定，如 -5%）。
- [x] 权重表现：沪深 300 / 上证 50 等权重股涨跌，及权重行业对指数的拖累或贡献。
- [x] 快照 schema 加字段并保持向后兼容（旧快照缺字段时页面不报错），补脚本与页面测试。
- [x] 每日自动生成并入库，来源与取数时间写入快照 sources。

实现：`server/market-sentiment.mjs`（计算）、`server/market-sentiment-sources.mjs`（取数，新浪全市场 + 东方财富涨停池 + 腾讯行情）；页面 `src/features/daily-analysis/SentimentPanel.tsx`。
已知限制：新浪全市场行情无交易日期，只代表采集时刻；历史快照不足时量能对比为空；2026-10-21 之前归档的快照没有该模块。权重股名单为固定约 20 只大市值股，不是指数官方权重。


## 因子研究基建 factorlab（2026-11-26，用户决定长期做因子挖掘，覆盖 A 股、港股、美股）

- [x] v0：`research-py/factorlab/` 核心引擎（股票池、因子注册、预处理、评估、回测、护栏）、A 股 / 港股 / 美股 / Ken French 数据适配器、试下载与审计；设计经独立评审修订（锁箱固定区间与终身预算、数据层强制、截面验证、市值加权主口径、次日开盘执行、成本表）。
- [x] 全量数据（2026-11-27）：A 股 5,897 只含退市（等级 A）、港股 2,745 只、美股 5,262 只（等级 B）、Ken French 94 个数据集、SEC 点时财报 5,027 家；A 股点时 ST（沪深北）、行业、总股本已补。校验见 docs/research/factorlab/VALIDATION.md。
- [x] v1：经典因子复现校验引擎——美股动量对 Ken French UMD 相关 0.91，A 股规模对 CH-4 SMB 相关 0.93，港股合理性检查通过。
- [x] 正式探索 R1–R7（2026-11-27，三市场共 107 次试验，见 `docs/research/factorlab/rounds/`）：A 股盈余惊喜、营收惊喜、换手波动过第 1–3 关，已预注册锁箱确认（L-038，`docs/research/factorlab-confirm-2026Q4/PREREG.md`）；其余没有候选。
- [x] v2：基本面因子（A 股财报按公告日、SEC 按申报日、港股巨潮点时财报）。
- [x] 换电脑：`factorlab.datapack`（打包 / 解包校验 / 状态核对 / 从零全量拉取），README「在另一台电脑上」。
- [x] **A 股行情增量更新**（2026-11-27 完成，模块名改为 `factorlab.sources.cn_update`，不改后台下载在用的 `cn.py`：合成数据写入真实缓存后跑真实 `build_cn`，截尾再增量，逐列一致，含除权日落在新增区间、跨月末两种情况；3 只真实股票联网演练一致；全市场增量等本机行情下完再跑）`factorlab.sources.cn update`：只补最后一个交易日之后的行情与复权因子，不动 `fin_pit.parquet`（PREREG 冻结了它的 sha256）；用合成数据测「增量 = 全量重建」。**12 月锁箱确认前必须完成**（现在只能 `cn fetch --refresh` 全量重下，要几个小时）。
- [x] **前推记录脚本**（2026-11-27 完成：`factorlab.forward run|status|holm`，运行前核对 3 个候选的源码 / 参数 / 配置哈希与预注册逐位一致；`RUNBOOK.md` 写好 7 步与不可回头点；尚未在真实行情上跑，等 12 月）`factorlab.forward run --market cn`：3 个候选从 2026-12 起按月记账（K1/K2 判主口径、K3 判等权），写 `docs/research/factorlab-confirm-2026Q4/forward.json`，连续 24 个月 t < −1 撤下；同时写 12 月确认的逐步操作清单 `RUNBOOK.md`（核对冻结哈希 → 增量补行情 → 解封 2026Q4 → 逐个确认一次 → Holm → 按三档判定 → 更新 LEDGER 与页面）。
- [x] **多重检验总报告**（2026-11-27 完成并上线：A 股 t≥2 实际 8 个对运气 0–4，但 A 股 PBO 0.64、三个候选 DSR 0.66–0.71 都低于 0.95）`factorlab.multiple`：按收益相关聚类算有效试验数，3 个候选的 DSR，CSCV 的 PBO，「靠运气能过 t≥2 的有几个」；写 `docs/research/factorlab/MULTIPLE-TESTING.md`，并在因子实验室页面加「试了这么多次，会不会是运气」一节。
- [ ] 2026-12 上旬（**卡在原始财报快照，见文首「待用户处理」**）：按 RUNBOOK 做 A 股锁箱确认（每个候选只确认一次），结果写 L-038、页面与更新说明。**同批加入 L-043**（cn_multi4，K4 按整批 4 个做 Holm）；**港股同时确认 L-045**（hk_vqs52，先 `hk fetch --refresh` 全量重下日线，不重建 fin_pit；步骤见 RUNBOOK 附录）。
- [ ] 2026-12 上旬（A 股锁箱解封后）：L-047 跌停潮防守用 2023-11 至 2026-11 的留出数据只读一次（含 2024 年初微盘股踩踏），同时补算预注册报告项 2（触发后大盘与小盘的差别）、报告项 4（两融余额）。
- [ ] 2027-01：写 L-044 预注册（R9 美国：4 因子等权组合、低特质波动、高盈利收益率〔标「部分泄露」〕、净回购），解封 us_kf 2027Q1 批次；高经营盈利、低投资、动量只进前推记录。
- [ ] R16 盈余公告窗口收益（EAR）：等 12 月确认结束、冻结解除后，给财报提供方加公告日字段再测。
- [ ] 下单时机过滤（R14 的建议，需另行预注册）：月度组合的股票不在放量突破当天买、等回落再买，检验能否在不增加成本的前提下改善成交价。

### 回测可靠性提升（建议，2026-11-28 登记）

来源：用户问「我们的回测是否专业可靠」后的自评。研究流程（预注册、锁箱、试验记账、独立第二实现、时机安慰剂、点时数据、交易约束）已接近专业做法；下面几条是数据与验证上还可以补的，按建议记录，是否做、何时做由用户决定。

- [ ] **建议：补齐港股、美股的退市股数据。** 现在港股、美股个股只含当前上市股（幸存者偏差，等级 B），这两个市场的结论不能单独采用。如果能找到含退市股的数据源（例如港交所历史名单加逐只补行情，美股 CRSP 或同类库），可以把等级提到 A，港股四合一（L-045）这类结论也就能独立成立。
- [ ] **建议：用真实成交数据校准滑点。** 现行成本按成交额分档估计，没有模拟大资金的冲击成本。如果能提供自己的实际成交记录（下单价、成交价、成交量），可以估计真实滑点，替换默认分档；资金量变大时尤其重要。
- [ ] **建议：请人工复核关键研究。** 第二实现由另一个 AI 子 agent 完成，能抓住代码错误，但如果两边误解了同一条规则可能一起错。建议把 L-038 / L-043 / L-045 的预注册与确认代码、宏观攻守 v2.2 的过拟合审计（L-028），交给懂量化的人看一遍。
- [ ] **建议：坚持前推记录，定期复盘。** 前推数据是唯一没被任何人看过的数据。建议 2027-12 统一复盘所有影子记录与前推候选（板块轮动、防守倾斜、风格轮动、A 股与港股因子候选），按事先写定的门槛判定，不临时改标准。
- [ ] **建议：考虑机构级数据源做抽样对照。** 现在的行情、财报来自免费源（腾讯、新浪、东方财富、巨潮）。如果能临时拿到 Wind 或 CSMAR 的一个样本（例如 100 只股票、5 年），可以逐项对照复权价、财报数值、ST 状态，量化免费数据的误差。
- [ ] **建议：控制试验总量。** 美国 1973–2026 年数据已被用约 90 次，A 股探索区的过拟合概率 PBO 为 0.64。今后在同一批历史数据上新增方向时，先问能否用新数据（前推、锁箱、其他市场）检验；没有新数据的方向不排期。
- [ ] 登记簿体积：每次试验存约 20KB 收益序列进 git，试验多了要改压缩存储。
- [ ] **数据层修复：申万旧版行业 2014 年前非点时**（2026-11-28 L-052 审稿发现）：`cn_pit` 的 008018 没有启用日，不标 backfilled；2014 版名称（传媒、计算机、银行、非银、军工、电气设备等）最早记录早到 1984–2008 年，2013-06-30 新旧两版混存。要做：给旧版设启用日、把 2014-02-21 前出现的 2014 版名称标为回填；复核用过行业的 R6（行业中性 EP）、R11（行业动量）结论是否受影响（12 月锁箱确认结束、冻结解除后再改源码）。
- [ ] 上交所公布 2027 年正式休市安排后，核对 `trading-calendar.mjs` 的 CN_CLOSED（现按国务院国办发明电〔2026〕10 号写入）并清空/对齐 L-057 的 `EXTRA_CN_CLOSED`（已空）
