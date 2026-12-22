"""L-160 十二项情绪读数与综合分，t 日收盘可知。口径照站内「每日分析」，用日线重算。本文件不计算任何买入后收益。

股票范围：有成交、非 ST、上市满 120 个有成交日（涨停类统计剔掉新股连续一字板）。全市场成交额含全部有成交股票。
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from factorlab import store

START = "2005-01-01"
CACHE = store.market_dir("cn") / "derived" / "mood_features_v2.parquet"
FIELDS = ["close", "close_adj", "high", "ref_close", "limit_ratio", "amount", "turnover", "limit_up", "limit_down", "is_st"]


def build(end: str | None = None) -> pd.DataFrame:
    p = store.load_panel("cn", FIELDS, start=START, **({"end": end} if end else {}))
    days, codes = p["close_adj"].index, p["close_adj"].columns
    g = {k: p[k].reindex(index=days, columns=codes) for k in FIELDS}
    b = {k: g[k].fillna(False).astype(bool).to_numpy() for k in ("limit_up", "limit_down", "is_st")}
    x = {k: g[k].to_numpy(float) for k in FIELDS if k not in b}
    live = np.isfinite(x["close_adj"]) & (x["amount"] > 0)
    ok = live & (np.cumsum(live, axis=0) >= 120) & ~b["is_st"]
    lu, ld = b["limit_up"] & ok, b["limit_down"] & ok
    cap = np.floor(x["ref_close"] * (1 + x["limit_ratio"]) * 100 + 0.5 + 1e-6) / 100
    broken = ok & ~b["limit_up"] & (x["high"] >= cap - 0.0049)
    prev = pd.DataFrame(x["close_adj"]).ffill().shift(1).to_numpy()
    ret = x["close_adj"] / prev - 1
    T, N = live.shape
    boards = np.zeros(N, int)
    rows = []
    for t in range(T):
        boards = np.where(live[t], np.where(b["limit_up"][t], boards + 1, 0), boards)      # 停牌冻结
        n, u = max(ok[t].sum(), 1), lu[t].sum()
        was = lu[t - 1] if t else np.zeros(N, bool)
        amt = np.where(ok[t], np.nan_to_num(x["amount"][t]), -1)
        tov = np.where(ok[t], np.nan_to_num(x["turnover"][t]), -1)
        a5, t5 = np.argsort(-amt, kind="stable")[:5], np.argsort(-tov, kind="stable")[:5]
        rows.append(dict(
            amount=np.nansum(x["amount"][t][live[t]]), n=ok[t].sum(), zt=u, zb=broken[t].sum(), dt=ld[t].sum(),
            lb=(lu[t] & (boards >= 2)).sum(), top=boards[lu[t]].max(initial=0), was=was.sum(), again=(was & lu[t]).sum(),
            amt5=np.nanmean(ret[t, a5]), amt5_share=amt[a5].sum() / max(np.nansum(x["amount"][t][live[t]]), 1), tov5=np.nanmean(ret[t, t5]), tov5_level=tov[t5].mean()))
    f = pd.DataFrame(rows, index=days)
    f = f[f["n"] > 0].copy()                              # 上市满 120 日之前没有合格股票
    f["zt_share"], f["zb_share"], f["dt_share"], f["lb_share"] = (f[k] / f["n"] for k in ("zt", "zb", "dt", "lb"))
    f["seal"] = f["zt"] / (f["zt"] + f["zb"]).replace(0, np.nan)
    f["promo"] = f["again"] / f["was"].replace(0, np.nan)
    f["amt_chg"] = f["amount"] / f["amount"].rolling(20).mean().shift(1) - 1
    return f


def load() -> pd.DataFrame:
    if CACHE.exists():
        return pd.read_parquet(CACHE)
    f = build()
    assert f.index[-1] < store.lockbox_start("cn")
    f.to_parquet(CACHE)
    return f


GROUPS = {"量能": ["amt_chg"], "涨跌停": ["zt_share", "dt_share"], "封板": ["seal"], "连板": ["lb_share", "top", "promo"], "龙头": ["amt5", "tov5"]}
REVERSED = {"dt_share"}
WINDOW, MIN_DAYS, SMOOTH, HIGH, LOW, TURN = 250, 200, 3, 60, 40, 10
STAGES = ["冰点", "修复", "活跃", "退潮"]
WEIGHT = {"冰点": 0.0, "修复": 0.5, "活跃": 1.0, "退潮": 0.0}


def pct(x: pd.Series) -> pd.Series:
    """截至当日 250 个交易日里的中间名次分位 ×100；缺失的日子不占名次。"""
    r = x.rolling(WINDOW, min_periods=MIN_DAYS)
    return (r.rank() - 0.5) / r.count() * 100


def ranks(f: pd.DataFrame) -> pd.DataFrame:
    cols = [c for g in GROUPS.values() for c in g]
    return pd.DataFrame({c: 100 - pct(f[c]) if c in REVERSED else pct(f[c]) for c in cols})


def score(f: pd.DataFrame, drop: str | None = None) -> pd.DataFrame:
    """五组分、当日分 raw、3 日均值 S、阶段 stage。有效组不足 4 个的日子不出分，阶段沿用。"""
    r = ranks(f)
    g = pd.DataFrame({k: r[v].mean(axis=1) for k, v in GROUPS.items() if k != drop})
    raw = g.mean(axis=1).where(g.notna().sum(axis=1) >= 4)
    out = g.assign(raw=raw, S=raw.rolling(SMOOTH, min_periods=SMOOTH).mean())
    return out.assign(stage=stages(out["S"].to_numpy()))


def stages(S) -> list:
    """水平：≥60 转高、≤40 转低，其间不变。方向：自上次转向后的低点回升 ≥10 转上行，自高点回落 ≥10 转下行。起始为低位下行。"""
    high, up, ext, res = False, False, None, []
    for x in S:
        if not np.isfinite(x):
            res.append(res[-1] if res and res[-1] else None)
            continue
        high = True if x >= HIGH else False if x <= LOW else high
        ext = x if ext is None else max(ext, x) if up else min(ext, x)
        if up and x <= ext - TURN or not up and x >= ext + TURN:
            up, ext = not up, x
        res.append(STAGES[2 if up else 3] if high else STAGES[1 if up else 0])
    return res


if __name__ == "__main__":
    f = load()
    pd.set_option("display.width", 220, "display.max_columns", 30)
    print(f.index[0], f.index[-1], len(f))
    s = score(f)
    s = s[s.index >= "2010-01-01"]
    print(s.isna().sum().to_dict())
    print(s.groupby([s.index.year, "stage"]).size().unstack().assign(switch=(s["stage"] != s["stage"].shift()).groupby(s.index.year).sum()))
    print(s["stage"].value_counts(normalize=True).round(3).to_dict())
