# L-078 接入说明

## 1. 本次已经改的

| 位置 | 改动 |
|---|---|
| `docs/research/strategy-optimize-r2-2026-11-30/` | IDEAS、SPEC（冻结 76c585a7）、`r2common.py`、`diag.py`、`run.py`、`replicate.py`、`export_ui.py`、`results.json`、`replication.json`、RESULTS、本文件 |
| `src/features/strategy-lab/StrategyOptimizeR2Study.tsx` + `.test.tsx` | 研究卡片（article id `lab-strategy-optimize-r2`）与组件测试 |
| `src/features/strategy-lab/data/strategy-optimize-r2.json` | 页面数据（`export_ui.py` 从 results.json 导出，第二实现不一致时拒绝导出） |
| `src/pages/StrategyLab.tsx` | LAB_STUDIES 加一项（vol / assets 组，紧跟 `lab-strategy-optimize`） |
| `src/features/strategy-lab/data/strategy-summary.ts` | 汇总条目放 L-077 之后 |
| `src/features/strategy-lab/data/research-map.ts` | 第 8 行 us 追加 L-078 |
| `src/data/siteUpdates.ts` | 顶部加一条 |
| `docs/research/LEDGER.md` | 末尾加 L-078（注明用户要求的发散例外、2 个确认 + 14 个探索格子） |

**没有改**：综合策略、说明书（`src/features/strategy-spec/specs/v1.3.1.ts`）、`src/pages/VerifiedStrategies.tsx`、任何仓位规则。

## 2. 结论与「通过检验」页（交给 manager / 用户决定）

R2 按冻结预注册判「**历史未证伪**」（全部门槛满足），R1「不通过」。按用户规则（通过的研究放「通过检验」页，各占一个页签，写明为什么不加入综合策略），R2 符合放进通过检验页的条件。**按任务书要求，本研究没有自己改通过检验页**，卡片暂时放在「研究中」的 vol / assets 组。若决定搬过去，建议这样做：

1. `VerifiedStrategies.tsx` 的 `VERIFIED` 加一项：`id: 'refill'`、`label: '谷底回补 + 管理期货'`、`anchor: 'lab-strategy-optimize-r2'`、`Component: StrategyOptimizeR2Study`；`VerifiedTab` 类型加 `'refill'`。
2. 从 `LAB_STUDIES` 移除该卡片，在 `StrategyLab.tsx` 的 `MOVED` 里加旧锚点跳转。
3. 卡片的状态行由「历史未证伪」改为与其他通过检验页签一致的写法；`strategy-summary.ts` 的状态相应调整。
4. 卡片测试里 `getByTestId('lab-strategy-optimize-r2')` 不受影响。

### 建议写进页签开头的「为什么没有加入综合策略」

- **关键的一条规则是事后加的**：「回补期间跌回十个月均线下就停止」是在知道 2002 年假底之后设计的。没有它，回撤会到 −33%（照字面回补 6 个月）。历史上只有 2002 年这一次能检验它，下一次假底未必第一个月就跌回均线下。
- **2010 年以后仍跑不赢一直持有标普**：2010-01 至 2026-05 年化 12.80% 对 14.39%。全期「年化高于大盘」主要靠 1987–2009 年。
- **余量小**：最大回撤只比现行深 0.49 个百分点，但离 1 个百分点的容差也只有约 0.5；晚一个月、成本翻倍时余量同样约 0.5。回补对「现行 + 管理期货」的增量在前半段只有 0.22 个百分点。
- **管理期货是模拟收益，证据不是新的**：AQR 因子按规则缩放、扣 1.5%/年，只到 2026-05；它的证据来自 L-055（2010 年后增量只有约 0.34 个百分点），本研究没有新增。实盘要用 DBMF、KMLM 等，费率、跟踪误差不同，基金内部有期货杠杆。
- **数据都已看过**：美国 1973–2026、L-074 信号、管理期货都已反复使用，本研究最高只能判「历史未证伪」，不是确认。
- **急跌仍然全吃**：1987、2020 年与现行相同，第二轮没解决这一条。

### 建议的影子记录（前推）草案——需用户决定后另写预注册

- 期间：2026-12 至 2027-11（12 个月），2027-12 复盘。
- 每月记录：v2.2 档位；L-074 信号四项读数（pRV 分位、深跌、波动回落比例、月末是否站在十个月均线上）与是否处于回补；管理期货用 DBMF / KMLM 各半的实际月收益代替 AQR 因子；R2 与现行、E1、持有 SPY 的月收益。
- 判定条件要在第一个月之前写定（例如：期内若触发回补，回补段 R2 对 E1 的财富比；全期 R2 对现行的年化差与回撤差）。期内很可能**一次回补都不触发**（信号需要先有恐慌 + 深跌 ≥ 15%），这时前推只能检验管理期货部分，不能检验回补；这一点要在预注册里写明。

## 3. 第三轮接口（如果要再做）

```python
import sys; sys.path.insert(0, "docs/research/strategy-optimize-r2-2026-11-30")
import r2common as C
D, X = C.load()            # D = L-077 数据容器（D.MKT、D.RF、D.sleeves、D.w(t)）；X = 第二轮信号
X["S"]                     # L-074 主信号月份（与 L-074 逐月核对）；X["PDF"] 去掉趋势；X["X5"] 金银比 + 消退 + 趋势
X["T"][m]                  # m 月末是否站在十个月均线上（续持条件）
X["regime"][m]             # v2.2 未经趋势修正的宏观档；X["trendUp"] / X["cracks"] 为 L-072 信号
C.window_set(sig, 1, 6)    # 信号后第 1–6 个收益月
```

`run.py` 的 `make(refill, amt, mf, lag, tierfn, q)` 可以组合出本研究所有写法。注意：

- 本轮看过的写法（R1、R2、X1–X9）在美国 1973–2026 上都不能再判定；想确认「全部叠加」（X9）或「回补 + 全部现金放管理期货」（X5a），只能用前推数据另立预注册。
- 回补信号依赖 FRED 标普日收盘（`gsr-vix-bottom-2026-11-29/inputs.json`），前推时要用同一口径每月末更新。
