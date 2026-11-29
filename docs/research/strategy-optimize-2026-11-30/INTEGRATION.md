# L-077 接入说明（给主会话）

本分支**没有改**任何共享文件（`src/pages/StrategyLab.tsx`、`strategy-summary.ts`、`research-map.ts`、`src/data/siteUpdates.ts`、`StrategyLab.test.tsx`、`docs/research/LEDGER.md`、综合策略页面与说明书）。以下条目可直接粘贴。

- 卡片组件：`src/features/strategy-lab/StrategyOptimizeStudy.tsx`（article id `lab-strategy-optimize`）
- 页面数据：`src/features/strategy-lab/data/strategy-optimize.json`（`export_ui.py` 由 `results.json` 导出）
- 组件测试：`src/features/strategy-lab/StrategyOptimizeStudy.test.tsx`
- 预注册提交：**f6ec1011**（SPEC.md 冻结，计算任何组合之前）

## 1. `src/pages/StrategyLab.tsx`

import（与其他研究卡片放在一起）：

```ts
import StrategyOptimizeStudy from '../features/strategy-lab/StrategyOptimizeStudy'
```

`LAB_STUDIES` 条目（放在 `vol` 页签 `assets` 分组，例如紧挨 `lab-multi-asset` 之前）：

```ts
  { id: 'lab-strategy-optimize', tab: 'vol', group: 'assets', title: '综合策略组合优化：把通过检验的模块组合进现行策略', date: '2026-11-30', status: 'fail', statusText: '不通过（回撤超限）', summary: '档位不变、股票部分换成板块轮动，1987–2026 年化 12.10%；再把空着的现金放一部分管理期货 13.30%（现行 10.26%、持有标普 11.41%）。但最大回撤比现行深 1.7–2.2 个百分点（1987、2020 年急跌），超过 1 个百分点的容差，两个都不通过；2010 年后都跑不赢持有标普，能买的板块 ETF 版几乎没有增量。另附 14 种探索写法。综合策略不改。', Component: StrategyOptimizeStudy },
```

如 `StrategyLab.test.tsx` 有「每个 LAB_STUDIES 条目都能渲染 / id 唯一 / 分组存在」之类的检查，`vol` 页签的 `assets` 分组已存在，无需新增分组。

## 2. `src/features/strategy-lab/data/strategy-summary.ts`

放在「仓位与杠杆」族（与 L-055 相邻）；`SUMMARY_AS_OF` 与文件头的登记范围按主会话的合并结果更新。

```ts
  {
    id: 'L-077',
    title: '综合策略组合优化：股票部分换板块轮动、现金部分放管理期货',
    market: 'us',
    family: '仓位与杠杆',
    verdict: 'unreliable',
    verdictText: '不通过（回撤超限）',
    when: '宏观攻守 v2.2 档位不变，K1 把股票部分换成板块轮动 S1；K2 再把现金部分放 min(15%, 1 − 股票比例) 的管理期货。',
    why: '1987-01 至 2026-05 年化 K1 12.10%、K2 13.30%，现行 10.26%、持有标普 11.41%，夏普 0.78 / 0.85 对 0.70；两半、晚一个月、成本翻倍年化都更高，板块标签安慰剂 p 0.003。但最大回撤 −21.77% / −22.26% 比现行 −20.06% 深 1.7–2.2 个百分点（1987、2020 年急跌），超过 1 个百分点容差；管理期货时点安慰剂 p 0.26；2010 年后年化 12.03% / 12.44% 跑不赢持有 14.39%；9 只板块 ETF 版 2000 年后几乎没有增量。探索里「现金部分全部放管理期货」年化 12.65%、回撤 −20.93% 最接近，但是事后挑出来的。',
    next: '综合策略不改，不建新前推记录。若要检验「现金部分换管理期货」，用 2026-12 起 DBMF / KMLM 实盘另立预注册。',
    link: lab('lab-strategy-optimize'),
    date: '2026-11-30',
  },
```

## 3. `src/features/strategy-lab/data/research-map.ts`

第 8 行「动态仓位与风险缩放」的 `us` 数组末尾加一行：

```ts
      { s: 'fail', text: '组合层优化：股票部分换板块轮动、现金部分放管理期货（L-077，年化更高但回撤超限，不通过；另 14 种探索）' },
```

## 4. `src/data/siteUpdates.ts`

放在 `SITE_UPDATES` 最前面：

```ts
  {
    id: 'lab-strategy-optimize-2026-11-30',
    date: '2026-11-30',
    title: '研究中新增「综合策略组合优化」：把通过检验的模块组合进现行策略',
    description: '先找现行策略的弱点（牛市全部落后、一两个月的急跌几乎全吃、空着的仓位只拿国库券），再把板块轮动、管理期货、国债、黄金、白银等模块按各自擅长的时段组合，共试 16 种写法。事先选定的两种：股票部分换成板块轮动，1987–2026 年化 12.10%；再把现金放一部分管理期货，13.30%（现行 10.26%、持有标普 11.41%）。但最大回撤比现行深 1.7–2.2 个百分点（1987、2020 年急跌），超过事先定的 1 个百分点，两个都不通过；2010 年后也都跑不赢持有标普。综合策略不改（L-077）。',
    href: '/invest/strategy-lab?tab=vol#lab-strategy-optimize',
  },
```

## 5. `docs/research/LEDGER.md`

检验记录表末尾加一行（编号按顺序；若主会话合并时 L-070～L-076 尚未登记，也可先放本行）：

```md
| L-077 | 2026-11-30 | 综合策略组合层优化：K1 v2.2 档位不变、股票部分换成板块轮动 S1；K2 K1 + 现金部分放 min(15%, 1 − 股票比例) 的管理期货（L-055 E1 写法）；对照现行 v2.2（不借钱）与持有标普；门槛：年化 > 现行且 > 持有、回撤不比现行深超过 1 个百分点、两半、晚一个月、标签 / 时点安慰剂（Holm）、去掉最好一年、成本翻倍、1973–2026 长窗口（K1）；另 14 个探索格子（按档位开关模块、管理期货随档位反向、趋势国债 + 管理期货、破位封顶 / 上限 80%、恐慌窗口换白银、风险平价、元动量、海外风格轮动、黄金、全部叠加） | f6ec1011（CLARIFY-1：E8–E10 从 1990-01 起） | L-061 统一月末口径的模块序列（全部已看过）：KF 大盘 / 12 行业 / 49 行业、AQR TSMOM 1987–2026-05、5 年期合成国债、黄金、世界银行白银；9 只板块 SPDR 2000–2026（报告）；美国 1973–2026 已用掉 | 2（另 14 个探索） | **两个都「不通过」**（2026-11-30，第二实现一致到 1e-16）：1987-01 至 2026-05 K1 年化 12.10%、K2 13.30%，现行 10.26%、持有 11.41%；但最大回撤 −21.77% / −22.26% 比现行 −20.06% 深 1.71 / 2.20 个百分点（1987 年股灾；后半段 2020 年），G2 不过；两半、晚一个月、成本翻倍年化都更高但回撤都超限；K1 板块标签安慰剂 p 0.003，K2 管理期货时点平移 p 0.26；2010 年后 12.03% / 12.44% 对持有 14.39%；9 只板块 ETF 版 2000 年后 K1 只多 0.03 个百分点。探索：股票部分换成板块轮动的写法回撤都深 1.3–2.9 个百分点，只动现金部分的都在 1 个百分点内；「现金全部放管理期货」（E3）12.65% / −20.93% 最接近，但时点安慰剂 p 0.51、2010 年后跑输持有，事后挑选不能采用。综合策略不改，不建前推 |
```

文件底部「合计」一句如按惯例累计美国 1973–2026 的候选数，本研究计 2 个确认 + 14 个探索。

---

## 第二轮接口：把 L-071～L-076 的新信号 / 新收益序列接进组合

全部逻辑在 `docs/research/strategy-optimize-2026-11-30/modules.py`，`run.py` 只是用它拼候选。第二轮建议**另建目录**（如 `strategy-optimize-r2-YYYY-MM-DD/`），`import` 本目录的 `modules.py`，不改这里的冻结文件。

### 载入

```python
import sys; from pathlib import Path
sys.path.insert(0, str(Path("docs/research/strategy-optimize-2026-11-30").resolve()))
import modules as M

D = M.load()          # 核对 SHA、与 L-061 逐项对账（不符即停）；约 1 秒
```

`D` 的内容（全部是 `{"YYYY-MM": float}` 字典，月份为**收益月**，小数收益）：

| 字段 | 含义 |
|---|---|
| `D.MKT`、`D.RF` | Ken French 大盘总收益、国库券（1926-07 至 2026-09） |
| `D.TIER[m]` | 信号月 m 的 v2.2 档位（`offense` … `defense`）；`D.w(t, lag=1)` 给出收益月 t 的股票比例，`D.tier(t, lag)` 给出档位 |
| `D.sleeves[...]` | 可持有的收益序列：`MKT`、`CASH`、`SEC`（板块轮动 S1）、`TILT`、`TILT_M`、`STY`、`STY_M`、`MF`（1987-01 至 2026-05）、`BOND`、`GOLD`、`SILVER` |
| `D.signals[...]` | 信号：`J`（L-060 联合信号月份集合）、`SPXAVG`（标普月均价）、`BOND_UP`、`SPX_BREAK`（信号月 → bool） |
| `D.extra["kf12"]` | `(月份, 收益矩阵, S1 选择, 持有月)`，配合 `M.build_s1(...)` 重算 S1（可改成本、滞后、标签置换） |
| `D.extra["tsmom"]` | AQR TSMOM 原始月度因子，配合 `M.build_mf(ts, D.RF, fee=...)` 改费率 |

### 接入一个新的**收益序列**（例如 L-07x 的某个可持有组合）

```python
D.sleeves["NEW"] = {"1990-01": 0.012, "1990-02": -0.004, ...}   # 收益月 → 净收益（已扣它自己的成本）
```

要求：月末到月末的总收益（小数），已扣该策略内部成本与费用；覆盖要包含所用窗口的每一个月（`run_portfolio` 缺月会直接 KeyError）。序列只放内存，不写盘（若含 AQR 等受限数据）。

### 接入一个新的**月度信号**

```python
D.signals["NEW_SIG"] = {"1990-01": True, ...}   # 信号月 m 的读数（月末收盘可知）
```

组合里按 t−1 使用（`D.signals["NEW_SIG"][M.add_month(t, -1)]`）；晚一个月检验用 t−2；用月均价构造的信号沿用 L-060 的 t−2 起用。

### 写一个组合并评估

```python
def cand(t):                       # 返回 {套: 权重}，权重和必须为 1，现金写 "CASH"
    w = D.w(t)                     # v2.2 股票比例（t−1 档位）
    on = D.signals["NEW_SIG"][M.add_month(t, -1)]
    return {("NEW" if on else "MKT"): w, "CASH": 1 - w}

ms = M.months("1987-01", "2026-05")
r = M.run_portfolio(ms, cand, D.sleeves, cost=0.0005)   # 套间单边成本；返回 {月: 净收益}
print(M.stats(r, ms, D.RF))                              # {"n","cagr","mdd","vol","sharpe"}
```

同一窗口的基准：`M.run_portfolio(ms, lambda t: {"MKT": D.w(t), "CASH": 1 - D.w(t)}, D.sleeves)`（现行 B）与 `D.MKT`（持有 H）。门槛、安慰剂、去掉最好一年、成本翻倍的写法可直接照抄 `run.py` 的 `gate_basic`、`drop_best_year`、标签置换与 `np.roll` 时点平移段落。

### 注意

- 第二轮的候选仍在美国 1973–2026 已用数据上，最高「历史未证伪」；每个确认候选计入 LEDGER 的美国累计次数。
- 本研究的经验：**股票腿换成板块轮动的写法在 1987 / 2020 急跌里回撤都超限**；新信号若作用在股票腿，先看这两段。只动现金部分的写法回撤影响小。
- L-041（按档位切换行业）、L-030（趋势债券）、L-021（波动倒数）仍在冷却期，相关写法只能探索。
