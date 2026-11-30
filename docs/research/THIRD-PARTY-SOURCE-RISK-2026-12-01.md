# 第三方行情接口风险评估（2026-12-01）

来源：`docs/TODO-投资工具优化.md`「其他 · 第三方接口风险」。只读盘点 `scripts/ server/ api/ tools/ research-py/`（不含测试），按「挂了会丢什么、能不能补」排序。

## 一、依赖盘点（按引用文件数）

| 数据源 | 文件数 | 性质 |
|---|---:|---|
| 东方财富（全部） | 59 | 非公开接口，无服务协议 |
| · push2 / push2his / push2ex（行情、K 线、涨跌停池） | 29 | 同上；push2ex 涨跌停池用固定参数 `ut=7eea3edc…`（`limitdown-forward-record.mjs`、`market-mood.mjs`） |
| · datacenter-web（财报日历、宏观、两融、公告） | 22 | 同上 |
| Yahoo Finance（v7 quote 需 crumb、v8 chart） | 38 | 非公开，crumb 机制随时可能变 |
| 腾讯 gtimg | 35 | 非公开 |
| 中证指数官网 csindex | 30 | 官网前端接口，相对稳定 |
| 新浪 sinajs | 22 | 非公开，需 Referer |
| 上交所 / 深交所 | 16 / 14 | 官方，但深交所拒绝海外 IP（GitHub Runner 取不到，见审计 5.9） |
| FRED | 15 | 官方 API，稳定 |
| akshare | 14 | 第三方库，底层多数仍是东财 / 新浪 |

28 个脚本**只用东财、没有任何备用源**（`kpl-*` 9 个、`ths-market*`、`ths-datacenter*`、`ths-cbond`、`jixing-daily`、`jixing-signals`、`cn-market-slices`、`earnings-calendar`、`limitdown-forward-record`、`cbond-forward-record`、`server/macro.mjs`、`server/usDataCenter.mjs`、`server/valuation/data/eastmoney.mjs` 等）；另有 20 个同时引用东财与新浪 / 腾讯（多数是不同字段各取一处，不是同一字段互为备用）。

## 二、风险分级

**A 级：丢了补不回来（前推记录，按快照逐日记账）**
- L-087 A 股跌停潮前推（`limitdown-forward-record.mjs`，12-01 首次运行）：跌停占比来自东财全市场快照 + push2ex 跌停池，只有 push2 / push2delay 两个同源主机互备。漏一天就是永久缺口，SPEC 规定漏记让工作流失败。
- L-093 可转债双低前推（`cbond-forward-record.mjs`）：转债价格与转股溢价率来自东财 datacenter。
- 这两项的数据源已写进冻结的 SPEC，**不能临时换源**；能做的是加保护，而不是改口径。

**B 级：停了页面过期，但历史可以回补**
- 日 K 线（`push2his`：`cn-market-slices`、`jixing-daily`、`ths-market-lib`）：腾讯 `web.ifzq.gtimg.cn` 与新浪都有同口径不复权日线，可作备用。
- 财报日历、宏观（datacenter）：可回补；巨潮资讯（cninfo）公告是官方替代。
- Yahoo v7 quote（指数成分股 PE，`server/indexes.mjs`）：crumb 失效时整批失败，已有「沿用旧数据」降级。

**C 级：只影响展示**
- 开盘啦 / 同花顺页签类（`kpl-*`、`ths-*`）：盘中情绪、龙虎榜、异动；停了只是页签过期。

## 三、建议（按优先级）

1. **A 级先加「原始快照留档」**：前推脚本每次把接口原始响应（压缩后）写进 `public/data/<record>/raw/YYYY-MM-DD.json.gz` 或 Actions artifact。接口事后改口径或被质疑时有据可查；SPEC 不变，不需要重新预注册。
2. **A 级补「第二读数，只核对不记账」**：L-087 用新浪 / 腾讯全市场行情按涨跌幅限制独立数一遍跌停家数，与东财差异超过阈值时告警（不替换记账值）。写成 SPEC 的 CLARIFY 补充，说明只用于质量检查。
3. **B 级日 K 线加腾讯备用**：在共享读取函数里按「东财 → 腾讯」顺序取，并在产物 `source` 字段写明实际来源（配合审计 3.2 的文件外壳）。
4. **固定 `ut` 参数集中到一处**：现在两个文件各写一份，东财换参数时要同时改；放进 `scripts/lib/` 常量，并让 `--probe` 每天先跑一次探测。
5. **深交所海外 IP**：GitHub Runner 无解，只能改用中证 / 东财镜像或放弃（见 5.9 的结论）。
6. **不建议**：引入付费数据源或自建代理——维护成本与站点「低维护」原则不符；巡检（`data-freshness-check.mjs`，审计 3.4 扩展覆盖）+ 备用源已能覆盖大部分风险。

## 四、本次不做的

以上建议都没有实施；1、2 涉及前推记录，需要按 LEDGER 规则写 CLARIFY 后再改脚本；3、4 等审计 3.1（证券主数据与统一代码转换）合并后再做，避免与正在重写的代码转换函数冲突。
