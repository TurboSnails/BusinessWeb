"""L-113 按最大回撤 ≤ 25% 测算组合股票占比（描述）。口径见本目录 SPEC.md。"""
from __future__ import annotations

import gzip
import json
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
load = lambda rel: json.loads(gzip.decompress((ROOT / rel).read_bytes()))
CNUS = load("docs/research/cn-us-allocation-2026-11-30/inputs.json.gz")
HKT = load("docs/research/hk-timing-2026-11-30/inputs.json.gz")
COMBO = load("docs/research/cross-market-combo-2026-11-30/inputs.json.gz")
ROT = load("docs/research/etf-rotation-cn-2026-11-30/inputs.json.gz")


def ser(rows, col=1) -> pd.Series:
    s = pd.Series([float(r[col]) if r[col] is not None else np.nan for r in rows], index=pd.to_datetime([r[0] for r in rows]))
    return s[~s.index.duplicated(keep="last")].sort_index().dropna()


def hsi_rows():
    v = HKT["yahoo_hsi_daily"]
    if isinstance(v, dict):
        v = v.get("rows", v)
    return v


START, END = pd.Timestamp("2005-01-04"), pd.Timestamp("2026-11-27")
sp = ser(CNUS["yh_sp500tr"])
cny = ser(CNUS["fred_dexchus"])
hkd = ser(COMBO["fred_dexhkus"])
a = ser(CNUS["csi_h00300"])
hsi = ser(hsi_rows())
bond = ser(ROT["em_000012"])
rate = ser(CNUS["fred_ir3tib01cnm156n"])

cal = sp.index.union(a.index).union(hsi.index)
cal = cal[(cal >= START - pd.Timedelta(days=10)) & (cal <= END)]  # noqa
f = lambda s: s.reindex(cal.union(s.index)).ffill().reindex(cal)
us = f(sp) * f(cny)
hk_px = f(hsi) * f(cny) / f(hkd)
cn = f(a)
bd = f(bond)
days = pd.Series(cal, index=cal).diff().dt.days.fillna(0).to_numpy()
hk_ret = hk_px.pct_change().fillna(0).to_numpy() + 0.032 * days / 365.25
R = {
    "us": us.pct_change().fillna(0).to_numpy(),
    "cn": cn.pct_change().fillna(0).to_numpy(),
    "hk": hk_ret,
    "bond": bd.pct_change().fillna(0).to_numpy(),
    "cash": (f(rate).to_numpy() / 100) * days / 365.25,
}
for k, v in R.items():
    assert np.isfinite(v).all(), k
EQ = {"us": 0.43, "cn": 0.36, "hk": 0.21}
i0 = int(np.searchsorted(cal, START))
month = pd.Series(cal.to_period("M"), index=cal)
rebal = (month != month.shift(-1)).to_numpy()  # 月末


def simulate(e: float, defense: str) -> np.ndarray:
    target = {k: e * w for k, w in EQ.items()}
    target[defense] = 1 - e
    w = dict(target)
    nav = np.ones(len(cal))
    for i in range(i0 + 1, len(cal)):
        grow = {k: v * (1 + R[k][i]) for k, v in w.items()}
        total = sum(grow.values())
        nav[i] = nav[i - 1] * total
        w = dict(target) if rebal[i] else {k: v / total for k, v in grow.items()}
    return nav[i0:]


def stats(nav: np.ndarray, dates: pd.DatetimeIndex) -> dict:
    yrs = (dates[-1] - dates[0]).days / 365.25
    dd = nav / np.maximum.accumulate(nav) - 1
    t = int(dd.argmin())
    p = int(nav[: t + 1].argmax())
    s = pd.Series(nav, index=dates)
    m = s.resample("ME").last()
    r12 = (m / m.shift(12) - 1).min()
    r60 = ((m / m.shift(60)) ** (1 / 5) - 1).min()
    return {"annual": float(nav[-1] ** (1 / yrs) - 1), "mdd": float(dd.min()), "peak": str(dates[p].date()), "trough": str(dates[t].date()),
            "worst12m": float(r12), "worst5yAnnual": float(r60)}


dates = cal[i0:]
i15 = int(np.searchsorted(dates, pd.Timestamp("2015-01-05")))
grid = [round(x, 2) for x in np.arange(0.30, 1.0001, 0.05)]
out = {}
for d in ("bond", "cash"):
    out[d] = {}
    for e in grid:
        nav = simulate(e, d)
        out[d][str(e)] = {"full": stats(nav, dates), "from2015": stats(nav[i15:] / nav[i15], dates[i15:])}
single = {}
for k in ("us", "cn", "hk"):
    nav = np.cumprod(1 + R[k][i0:]); nav[0] = 1
    single[k] = stats(nav / nav[0], dates)
maxe = {d: max([e for e in grid if out[d][str(e)]["full"]["mdd"] >= -0.25], default=None) for d in out}
res = {"study": "L-113", "status": "描述", "window": [str(dates[0].date()), str(dates[-1].date())], "equityMix": EQ,
       "grid": out, "single": single, "maxEquityAtMdd25": maxe}
(HERE / "results.json").write_text(json.dumps(res, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print("单一市场（2005 起）:", {k: (round(v['annual'] * 100, 2), round(v['mdd'] * 100, 1), v['peak'], v['trough']) for k, v in single.items()})
for d in out:
    print("== 防守 =", d, " 回撤 ≤ 25% 时股票最多", maxe[d])
    for e in grid:
        x, y = out[d][str(e)]["full"], out[d][str(e)]["from2015"]
        print(f"  股票 {e:.0%}: 年化 {x['annual']*100:5.2f}% 回撤 {x['mdd']*100:6.1f}% ({x['peak']}→{x['trough']}) 最差12月 {x['worst12m']*100:6.1f}% 最差5年年化 {x['worst5yAnnual']*100:5.2f}% | 2015起 {y['annual']*100:5.2f}% / {y['mdd']*100:6.1f}%")
