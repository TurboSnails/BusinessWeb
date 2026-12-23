"""候选 C 的检验力：量转债周收益的离散度。随机抽名单（不用超跌信号），只输出标准差，不输出均值。读入后立刻截到 2023-10-31。
用法：cd research-py && .venv/bin/python -B ../docs/research/short-term-scan-2026-12-23/panel/scripts/skeptic-r2-cbdisp.py
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

R = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(R / "cbond-double-low-2026-11-30"))
from common_data import load_snapshot  # noqa: E402

day = load_snapshot()["cb_daily"]
x = pd.DataFrame([(c, r[0], r[1], r[4]) for c, v in day.items() if not c.startswith("404") for r in v if r[0] <= "2023-10-31"], columns=["c", "d", "p", "prem"])
del day
x["d"] = pd.to_datetime(x.d)
p, m = (x.pivot(index="d", columns="c", values=k).astype(float) for k in ("p", "prem"))
age = p.notna().cumsum()
moving = p.diff().abs().rolling(5).sum() > 0                       # 连续不动的当停牌
wk = pd.Series(p.index, index=p.index).groupby(p.index.to_period("W")).last()
i = p.index.get_indexer(pd.DatetimeIndex(wk))
i = i[(p.index[i] >= "2018-01-01") & (i + 6 < len(p))]
rng = np.random.default_rng(20261223)
rows = []
for a in i:
    ok = np.flatnonzero((age.iloc[a] >= 60) & moving.iloc[a] & (p.iloc[a] >= 90) & m.iloc[a].notna() & p.iloc[a + 1].notna() & p.iloc[a + 6].notna())
    y = (p.iloc[a + 6].to_numpy() / p.iloc[a + 1].to_numpy() - 1)[ok] * 100
    n = int(np.clip(round(len(ok) * .1), 10, 20))
    if len(ok) < 40:
        continue
    g = pd.qcut(p.iloc[a, ok].rank(method="first"), 3, labels=False).to_numpy() * 3 + pd.qcut(m.iloc[a, ok].rank(method="first"), 3, labels=False).to_numpy()
    e = y - pd.Series(y).groupby(g).transform("mean").to_numpy()
    rows.append((p.index[a], len(ok), y.std(), np.mean([e[rng.choice(len(e), n, replace=False)].mean() ** 2 for _ in range(200)]) ** .5))
r = pd.DataFrame(rows, columns=["d", "n", "sd", "ex"])
print(f"{len(r)} 周，可选只数中位 {r.n.median():.0f}，单只周离散度中位 {r.sd.median():.2f}")
for lab, k in (("全段", r.d > "2000"), ("2022-08 前", r.d < "2022-08-01"), ("2022-08 起", r.d >= "2022-08-01")):
    s, n = (r.ex[k] ** 2).mean() ** .5, k.sum()
    print(f"{lab}：{n} 周，随机名单减同组的周波动 {s:.2f}；最小可测 t≥3：{3.84 * s / n ** .5:.2f}，波动放大 1.5 倍 {5.76 * s / n ** .5:.2f}")
