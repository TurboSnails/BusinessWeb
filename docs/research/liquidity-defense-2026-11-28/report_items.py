"""L-047 预注册「只报告」第 2、4 项（2026-12-25 补）。只描述，不改判定；只用主窗口（到 2023-10-31），不碰留出期。
    cd research-py && uv run python ../docs/research/liquidity-defense-2026-11-28/report_items.py
第 2 项预注册没写组内怎么加权、怎么比，这里写定：触发日 t 按当日流通市值分组（前 30% 为大盘，后 30% 为小盘，分组不再变），
窗口与第 1 项相同（t+2 起 5、20、60 个交易日），组内每日等权（主要）和按前一日流通市值加权（对照）；另报「平时」：主窗口里每个月第一个交易日照做一遍的平均。
"""
from __future__ import annotations

import json

import numpy as np
import pandas as pd

import run as R

HS = (5, 20, 60)


def main():
    w = R.load()
    s = R.market_series(w)
    base = json.loads((R.HERE / "results.json").read_text())
    px, cap, amt = w["close_adj"].astype(float), w["mcap_float"].astype(float), w["amount"].astype(float)
    age = px.notna().cumsum()
    elig = ~w["is_st"].fillna(False).astype(bool) & ~w["is_suspended"].fillna(False).astype(bool) & (amt > 0) & (age > R.AGE_MIN)
    r = (px / px.shift(1) - 1).where(elig)
    capv, rv, eligv = cap.to_numpy(), r.to_numpy(), elig.to_numpy()
    prev = cap.shift(1).to_numpy()

    def split(d):
        i = s.index.get_loc(d)
        c = np.where(eligv[i] & (capv[i] > 0), capv[i], np.nan)
        lo, hi = np.nanquantile(c, [0.3, 0.7])
        out = {}
        for name, mask in (("large", c >= hi), ("small", c <= lo)):
            for h in HS:
                seg, wt = rv[i + 2:i + 2 + h][:, mask], prev[i + 2:i + 2 + h][:, mask]
                if len(seg) < h:
                    out[f"{name}_ew_{h}"] = out[f"{name}_vw_{h}"] = np.nan
                    continue
                ok = np.isfinite(seg)
                ew = np.nanmean(seg, axis=1)
                wt = np.where(ok & (wt > 0), wt, 0)
                vw = (np.where(ok, seg, 0) * wt).sum(1) / wt.sum(1)
                out[f"{name}_ew_{h}"], out[f"{name}_vw_{h}"] = (1 + ew).prod() - 1, (1 + vw).prod() - 1
        return out

    def summary(days):
        t = pd.DataFrame([split(d) for d in days], index=[str(d.date()) for d in days])
        o = {"n": len(t)}
        for wgt in ("ew", "vw"):
            for h in HS:
                a, b = t[f"large_{wgt}_{h}"], t[f"small_{wgt}_{h}"]
                diff = (a - b).dropna()
                o[f"{wgt}_{h}"] = {"large": a.mean(), "small": b.mean(), "large_minus_small": diff.mean(),
                                   "median_diff": diff.median(), "small_worse_share": float((diff > 0).mean())}
        return o, t

    res = {"item2": {}}
    trig = {"C1": s["LD"] >= R.LD_TH, "C2": (s["R"] >= R.R_TH) & s["below20"]}
    for k, t in trig.items():
        tt = t.loc[R.MAIN[0]:R.MAIN[1]].fillna(False)
        firsts, last = [], None
        for d in tt.index[tt.to_numpy()]:
            if last is None or s.index.get_loc(d) - s.index.get_loc(last) > 60:
                firsts.append(d)
            last = d
        assert [str(d.date()) for d in firsts] == base["report"][k]["first_triggers"], "触发日与 results.json 不一致"
        o, tab = summary(firsts)
        o["by_trigger_20d_ew"] = {i: {"large": x.large_ew_20, "small": x.small_ew_20} for i, x in tab.iterrows()}
        res["item2"][k] = o
    win = s.loc[R.MAIN[0]:R.MAIN[1]].index
    months = pd.Series(win, index=win).groupby([win.year, win.month]).first()
    res["item2"]["usual"], _ = summary([d for d in months if s.index.get_loc(d) + 62 <= len(s)])

    mc = json.loads((R.HERE.parents[2] / "public/data/macro-cn.json").read_text())["series"]["marginMcap"]
    m = pd.Series({pd.Timestamp(a): b for a, b in {**dict(map(tuple, mc["long"])), **dict(map(tuple, mc["history"]))}.items()}).sort_index()
    m = m.groupby([m.index.year, m.index.month]).tail(1)
    m.index = m.index.to_period("M")
    eps = []
    for a, b in base["candidates"]["C1"]["episodes"]:
        p = pd.Period(a, "M")
        row = {"peak": a, "trough": b}
        for back in (12, 6, 3, 1, 0):
            q = p - back
            now, ago = m.get(q), m.get(q - 12)
            row[f"m-{back}"] = {"level": now, "yoy": None if now is None or ago is None else round(now - ago, 2)}
        eps.append(row)
    yoy = (m - m.shift(12)).dropna().loc[:"2023-10"]
    res["item4"] = {"unit": "占 A 股流通市值，%；yoy 为百分点差", "series_from": str(m.index[0]), "episodes": eps,
                    "yoy_quantiles_to_2023_10": {str(q): float(yoy.quantile(q)) for q in (0.1, 0.5, 0.9)},
                    "yoy_top5": {str(i): float(v) for i, v in yoy.nlargest(5).items()}}
    (R.HERE / "report_items.json").write_text(json.dumps(res, indent=2, ensure_ascii=False, default=float) + "\n")
    print(json.dumps(res, ensure_ascii=False, indent=1, default=float))


if __name__ == "__main__":
    main()
