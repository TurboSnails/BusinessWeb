# L-062：「择时 + 只认金叉」空仓时改持红利低波——探索（不产生通过 / 不通过）

**这是在看过的数据上的探索，不能据此采用。** 是否有用只看 2026-12-01 起的前推并行记录；采用需在 2027-02-26 冷却期结束后另写预注册，并且只用前推数据判定。

- 规格：`SPEC.md`（冻结于 68e2ca1c，先于任何计算）。
- 口径澄清：`CLARIFY-1.md`（第 1–20 条在出数之前写下；第 21–27 条是前推并行记录）。
- 结果：`RESULTS.md`（给人读）、`results.json`（全部数字）。
- 脚本：`fetch.mjs`（补取数据，生成 `inputs-extra.json`）、`run.mjs`（计算）。
- 独立复核：`replication/`（另一位执行者，互不看代码）。**复核一致之前不上页面。**

历史统计，不构成买卖建议。

## 一句话结果

空仓时把现金换成红利低波，15 个指数的全期年化中位数从 8.9% 升到 14.9%，但最大回撤中位数从 −31.6% 加深到 −65.8%（2008 年那一段从 −14.8% 加深到 −65.8%）。它的收益和回撤都接近「一直拿着红利低波」（年化 16.6%，回撤 −66.2%），原版规则的防守基本没有了。

## 重跑

```
node docs/research/etf-timing-lowvol-2026-11-29/run.mjs
```

确定性：没有随机数、没有时间戳，重跑得到逐字节相同的 `results.json`。脚本会先校验下面四个文件的 SHA-256，再做自检（R0 在 L-056 的窗口上复现 L-056 的结果，差异须 < 1e-9；实际为 0），不过就报错、不写结果。

`fetch.mjs` 只在需要重新取数时运行（会访问中证指数官网公开接口，请求头只有通用 User-Agent）；重新取数后 `inputs-extra.json` 的 SHA-256 可能变化，需同步改 `run.mjs` 里的期望值。

## 输入与 SHA-256

| 文件 | 内容 | SHA-256 |
|---|---|---|
| `scripts/research/etf-strategy-oos/strategies.mjs` | 信号与成交引擎（L-056 用的同一份，直接 import） | `9570a34bd55439245012b9b8bfb2a2143b8d92acb346a301704501bb9edbbb82` |
| `docs/research/etf-timing-confirm-2005-2026-11-28/inputs-clean.json` | 17 个序列 2004-12-31 至 2010-12-31（L-056 冻结输入） | `353b80a5b6f2b8c0091608b89149b2abfa5a53a70eb94054a8ed06a8fbd34cb0` |
| `docs/research/etf-volume-2026-11-25/inputs.json` | 17 个序列 2011-01-04 至 2026-11-25（L-018 冻结输入） | `3f1836349d6a1566e58c85f9d5c987514db71c9ea2f83d7b909bbbf83294e8e5` |
| `docs/research/etf-timing-lowvol-2026-11-29/inputs-extra.json` | H20269 全史 2005-12-30 至 2026-11-27（取自 L-053 冻结原始响应）+ 17 个序列 2026-11-16 至 11-27 的尾段 | `8d8b98b0ea89092ae82bcde88d8db2d2b0d785b0756b30af057c93afc841a4df` |

`inputs-extra.json` 的来源：

- H20269：`data-raw/lowvol-core-cn/raw/prereg/perf-H20269-20041128-20261128.json`（只留本机，SHA-256 `286a5471…4fef65`，与 `data-raw/lowvol-core-cn/SOURCES.md` 第 7 节一致），剔除查询起始日假行后 5,079 行。
- 尾段：2026-11-29 从 `https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode={代码}&startDate=20261114&endDate=20261128` 取 17 个文件，原始响应在 `data-raw/etf-timing-lowvol/raw/`（只留本机，不必入库），各自的 SHA-256 记在 `inputs-extra.json` 的 `tail.raw` 里。与 L-018 重叠的 8 个交易日逐值相同（`run.mjs` 断言）。

日历：2004-12-31 至 2026-11-27 共 5,321 个交易日；A 段 1,215 根，B 段 3,863 根，全期 5,078 根。

## 前推并行记录（SPEC 第六节）

- 代码：`scripts/research/etf-strategy-oos/lowvol-parallel.mjs`；测试：`scripts/etf-timing-lowvol-parallel.test.mjs`（`node --test`）。
- 存档：`data-raw/etf-timing-shadow/lowvol/<日期>.json`，由 `etf-timing-shadow.yml` 每个交易日运行的 `shadow.mjs` 写入；第一条不早于 2026-12-01。
- 汇总：`public/data/etf-timing.json` 的 `lowvolParallel` 字段（原有字段不变）。
- 只记录、不判定；2027-05 与 2027-11 复核原版时一并列出两条记录的回撤与收益。
