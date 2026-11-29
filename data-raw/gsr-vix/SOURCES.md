# gsr-vix 原始数据来源（L-060 金银比 + VIX 抄底）

- 下载时间：2026-11-29 03:16–03:20 UTC（北京时间 11:16–11:20）
- 下载方：L-060 第 1 阶段 worker（通用 User-Agent `Mozilla/5.0`，请求里不带任何个人信息）
- 目录：`data-raw/gsr-vix/raw/`（只留本机，不提交；`.gitignore` 已加一行）
- 冻结输入：`docs/research/gsr-vix-bottom-2026-11-29/build_inputs.py` 读这些文件写出 `inputs.json`（SHA-256 `a674428f9b8d7764363ab5533cb02967300c37411b7c38fee0f07b89f801e215`），之后的脚本只读 `inputs.json`。

## 覆盖与用途

| 文件 | 来源 | 内容 | 覆盖 | 用途 | 许可 / 说明 |
|---|---|---|---|---|---|
| `worldbank_CMO-Historical-Data-Monthly.xlsx` | 世界银行 Pink Sheet（[商品市场页](https://www.worldbank.org/en/research/commodity-markets)；当期文件链接见 `worldbank_link.txt`，表内注明 Updated on November 03, 2026） | `Monthly Prices` 表的 Gold、Silver 列（美元 / 金衡盎司，月均价） | 1960-01 至 2026-10（802 个月） | **金银比主序列**（全期同一来源，不拼接） | CC BY 4.0。金价取整到 1 美元、银价只有 1 位小数：银价 4 美元时比值误差约 ±1.3%；1968 年以前金价固定 35 美元、1967 年以前银价被美国财政部压在约 1.29 美元，比值无意义，只用 1968-04 起 |
| `yahoo_GC=F.json`、`yahoo_SI=F.json` | Yahoo chart 接口 `https://query1.finance.yahoo.com/v8/finance/chart/{GC=F,SI=F}?period1=0&period2=9999999999&interval=1d&events=div,split` | COMEX 金、银连续合约日收盘 | 2000-08-30 至 2026-11-27（各 6,670 行，分别 83 / 82 个空值） | 2000 年后日线金银比，只作核对与报告；C2 日线回撤（2000 年起） | 连续合约在换月日有跳空，不是现货、不是官方结算价；Yahoo 条款只允许个人使用，原始文件不提交。月均比值与世界银行相差平均 0.30（0.43%），最大 1.95（2025-12） |
| `yahoo_SLV.json`、`yahoo_GLD.json` | 同上接口 | iShares 白银信托、SPDR 黄金 ETF 日线（含复权收盘） | SLV 2006-04-28 起、GLD 2004-11-18 起 | C2 的可执行性报告（2006 年后用真实 ETF 复核） | 同上 |
| `yahoo_GSPC.json`、`yahoo_SPY.json` | 同上接口 | 标普 500 价格指数、SPY 日线 | ^GSPC 1970-01-02 起（接口从 1970 起返回）、SPY 1993-01-29 起 | 核对站内标普日线；SPY 作 2000 年后报告 | 与站内 `spx-daily.json` 共同 14,349 天的最大相对差 5.7e-8 |
| `fred_VIXCLS.csv` | FRED `https://fred.stlouisfed.org/graph/fredgraph.csv?id=VIXCLS` | Cboe VIX 日收盘 | 1990-01-02 至 2026-11-26（9,326 个有值日） | 隐含波动（1990 年起） | 公开数据；与 Cboe 官方文件 9,325 个共同日逐日相同（最大差 0） |
| `cboe_VIX_History.csv` | Cboe `https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv` | VIX 日开高低收 | 1990-01-02 至 2026-11-27 | 核对 FRED | Cboe 网站数据 |
| `fred_VXOCLS.csv` | FRED `https://fred.stlouisfed.org/graph/fredgraph.csv?id=VXOCLS` | Cboe VXO（标普 100、旧算法）日收盘 | 1986-01-02 至 2021-09-23（9,002 个有值日） | 只用 1986-01 至 1989-12 描述隐含波动 | 与 VIX 是两条指数，水平偏高，只拼接描述、不作信号 |
| 站内 `data-raw/macro-posture-daily/spx-daily.json`（已入库，不在本目录） | Yahoo ^GSPC 日收盘（文件内注明，最后更新 2026-11-28） | 标普 500 价格指数日收盘 | 1950-01-03 至 2026-11-27 | 下跌段日期、20 日已实现波动（1990 年前 VIX 的代用） | SHA-256 `df48a2dff9b668f67ccbe3c434290091cdc7f7b1cc6fe251ba86630333e08742` |
| 站内 `docs/research/return-objective-2026-11-28/inputs.json`（已入库） | RETURN-OBJECTIVE 冻结输入 | 标普含息月收益（月均价）、3 个月国库券、v2.2 月度档位 | 1972-01 至 2026-10 | 功效估计（只取无条件均值和标准差）；第 2 阶段的 M13 对照 | SHA-256 `1152386f16137b37d65287981d7bd900c365633d21f91727169af0a00e5c4a38` |

## SHA-256

| 文件 | 字节 | SHA-256 |
|---|---:|---|
| `raw/worldbank_CMO-Historical-Data-Monthly.xlsx` | 587,760 | `3c8d9d8dbb48342fdbf24777c39a8ce8964cc2fd0958f72f6779e6e4ad99cde2` |
| `raw/worldbank_link.txt` | 122 | `e7d0587a7cb6f4dd98b38ee00d05e65856d25c15fcbd75ef50a9b98a85956020` |
| `raw/yahoo_GC=F.json` | 607,610 | `4892f28ecd4b9c35f306ce80b2e192ab93e061efea75d5b2ae32dc859b6c3d39` |
| `raw/yahoo_SI=F.json` | 693,907 | `effe97fdb04c508779e871300356229001fd03d1ef43505b2a59d0995fbcaee4` |
| `raw/yahoo_SLV.json` | 570,738 | `510a8862d52caeb8d8e81b81b50fb268b82e1d38d72d39388cdbba62fe159251` |
| `raw/yahoo_GLD.json` | 605,399 | `391224123d8aa889cfd6ca069bb5f6e982bf619d83a711c48822820a1ac3ae45` |
| `raw/yahoo_GSPC.json` | 1,550,902 | `385f6528e13855598a8722bd09f8fb84b17595ae881dfeb771135e05ed8105a6` |
| `raw/yahoo_SPY.json` | 861,322 | `00c4f1200ca196a238f5e51c6033606a11a27bf9d4cb866c50b5f6810293cbaa` |
| `raw/fred_VIXCLS.csv` | 162,122 | `1ea185e0712568d3c83ba416aa5ce705d87c54db42a8ba5e278207db6d4b4da4` |
| `raw/fred_VXOCLS.csv` | 156,662 | `3ab3e522630a6b404fda6cd2d7ef33834139218bf00f5a290aa089361dd334e8` |
| `raw/cboe_VIX_History.csv` | 475,369 | `10a4decca1103ab5028c2d0b66af6b20216db9e274610c871438712c086070d7` |

## 试过但拿不到的来源

| 来源 | 结果（2026-11-29） | 影响 |
|---|---|---|
| LBMA 官方 JSON（`prices.lbma.org.uk/json/gold_pm.json`、`silver.json`） | 403（Cloudflare 拦截，换浏览器式请求头仍 403） | 1968–2000 年**日线**金银比拿不到；LBMA 价格版权归 ICE Benchmark Administration / LBMA，即使在浏览器里手动下载也只能本机个人使用、不能再分发 |
| stooq `xauusd` / `xagusd` CSV | 返回 JavaScript 验证页 | 同上 |
| FRED `GOLDAMGBD228NLBM`、`SLVPRUSD`（原 LBMA 金、银） | 404，序列已下架 | 同上 |
| Cboe `VXO_History.csv` | 403 AccessDenied | 改用 FRED VXOCLS |
| Yahoo `^VXO` | 404 无数据 | 同上 |
| 德意志联邦银行金价（BBEX3） | 本次所试序列键返回 404，未继续找 | 金价不是瓶颈（瓶颈是银价） |
| macrotrends、Kitco | 未抓取：网站条款不允许自动抓取 / 无下载接口 | — |

结论：金银比只有**月度**（世界银行，1968-04 起有意义）是全期同一来源；日线只有 2000-08 以后（Yahoo 连续合约）。1990 年前没有 VIX，1986–1989 有 VXO，1986 年前只能用已实现波动代用。
