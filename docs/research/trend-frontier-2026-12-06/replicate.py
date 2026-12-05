#!/usr/bin/env python3
"""L-131 第二实现（不 import run.py）：pandas / numpy 独立重算 C1 / C2 全部门槛数字与 X4、X8 关键数字。

用法：/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I \
      docs/research/trend-frontier-2026-12-06/replicate.py
输出 replication.json（与 results.json 逐项比对，打印最大差）。
"""
import json
import math
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
END = pd.Timestamp("2026-11-26")
C = 0.001


# ------------------------------------------------------------------ 速度估计（GHM 命题 5）
def speeds(st, nxt):
    """st, nxt：numpy 数组（状态字符串, 下期超额收益）。"""
    if len(st) < 36:
        return 0.5, 0.5
    n = len(st)
    def grp(k):
        return nxt[st == k]
    bu, be, co, re = grp("Bu"), grp("Be"), grp("Co"), grp("Re")
    den = (bu.mean() * len(bu) / n if len(bu) else 0.0) - (be.mean() * len(be) / n if len(be) else 0.0)
    bb = np.concatenate([bu, be])
    if len(bb) == 0 or den <= 0:
        return 0.5, 0.5
    K = (bb ** 2).mean() * len(bb) / n / den
    aco = float(np.clip(0.5 * (1 - K * co.mean() / (co ** 2).mean()), 0, 1)) if len(co) >= 3 else 0.5
    are = float(np.clip(0.5 * (1 + K * re.mean() / (re ** 2).mean()), 0, 1)) if len(re) >= 3 else 0.5
    return aco, are


def ghm_positions(ex: pd.Series, lag: int) -> pd.Series:
    slow = ex.rolling(12).mean()
    sgn_s = np.where(slow >= 0, 1, -1)
    sgn_f = np.where(ex >= 0, 1, -1)
    lab = np.array([{(1, 1): "Bu", (1, -1): "Co", (-1, -1): "Be", (-1, 1): "Re"}[(a, b)] for a, b in zip(sgn_s, sgn_f)])
    valid = slow.notna().to_numpy()
    pos = pd.Series(np.nan, index=ex.index)
    vals = ex.to_numpy()
    for i in range(len(ex)):
        if not valid[i]:
            continue
        js = [j for j in range(i - lag + 1) if valid[j]]
        st = lab[js]
        nx = vals[[j + lag for j in js]]
        aco, are = speeds(st, nx)
        pos.iloc[i] = {"Bu": 1.0, "Be": 0.0, "Co": 1 - aco, "Re": are}[lab[i]]
    return pos.dropna()


# ------------------------------------------------------------------ 加密
def crypto_series(name):
    if name == "BTC":
        rows = json.loads((ROOT / "docs/research/recent-health-2026-11-30/inputs/bitstamp_btcusd_daily.json").read_text())["rows"]
        s = pd.Series({pd.Timestamp(r[0]): float(r[2]) for r in rows})
    else:
        rows = json.loads((HERE / "inputs/cm_eth_raw.json").read_text())["data"]
        s = pd.Series({pd.Timestamp(r["time"][:10]): float(r["PriceUSD"]) for r in rows})
    return s.sort_index()[:END]


def simulate(px: pd.Series, targets: pd.Series, cost=C):
    """targets：index = 执行日，值 = 目标仓位；首个执行日建仓。返回净值序列。"""
    px = px[targets.index[0]:]
    a = px.to_numpy()
    tg = targets.reindex(px.index).to_numpy()
    x0 = tg[0]
    asset, cash = x0 - cost * x0, 1 - x0
    out = np.empty(len(a))
    out[0] = asset + cash
    for i in range(1, len(a)):
        asset *= a[i] / a[i - 1]
        if not np.isnan(tg[i]):
            v = asset + cash
            v -= cost * abs(tg[i] * v - asset)
            asset, cash = tg[i] * v, v - tg[i] * v
        out[i] = asset + cash
    return pd.Series(out, index=px.index)


def stat(v: pd.Series, a=None, b=None):
    if a is not None:
        a = pd.Timestamp(a)
        i0 = max(v.index.searchsorted(a) - 1, 0)
        v = v.iloc[i0:]
        if b is not None:
            v = v[:pd.Timestamp(b)]
    days = (v.index[-1] - v.index[0]).days
    r = v.pct_change().dropna()
    return {"cagr": (v.iloc[-1] / v.iloc[0]) ** (365.25 / days) - 1, "mdd": float((v / v.cummax() - 1).min()),
            "sharpe": float(r.mean() / r.std(ddof=1) * math.sqrt(365))}


def mdd_r(r):
    w = np.cumprod(1 + np.asarray(r))
    w = np.concatenate([[1.0], w])
    return float((w / np.maximum.accumulate(w) - 1).min())


def crypto(name):
    px = crypto_series(name)
    me = px.groupby(px.index.to_period("M")).tail(1)
    mret = me.pct_change().dropna()
    mret.index = mret.index.to_period("M")
    pos = ghm_positions(mret, 1)
    # 执行日 = 月末之后的下一个数据日
    nxt = {p: px.index[px.index.get_loc(me.index[list(me.index.to_period("M")).index(p)]) + 1]
           for p in pos.index if px.index.get_loc(me.index[list(me.index.to_period("M")).index(p)]) + 1 < len(px)}
    pos = pos[[p for p in pos.index if p in nxt]]
    tgt = pd.Series(pos.to_numpy(), index=[nxt[p] for p in pos.index])
    start = tgt.index[0]
    v = simulate(px, tgt)
    h = simulate(px, pd.Series(1.0, index=tgt.index))
    k = simulate(px, pd.Series(pos.mean(), index=tgt.index))
    out = {"cand": stat(v), "hold": stat(h), "const": stat(k), "avgPos": float(pos.mean())}
    mid = v.index[(len(v) - 1) // 2] if False else v.index[len(v) // 2]
    mid = pd.Timestamp(year=mid.year, month=mid.month, day=1)
    out["R1"] = []
    for a, b in ((start, mid - pd.Timedelta(days=1)), (mid, None)):
        c_, h_ = stat(v, a, b), stat(h, a, b)
        out["R1"].append([c_["mdd"] - h_["mdd"], c_["cagr"] - h_["cagr"]])
    late = pd.Series(np.concatenate([[pos.iloc[0]], pos.to_numpy()[:-1]]), index=tgt.index)
    l = stat(simulate(px, late))
    out["R2"] = [l["mdd"] - out["hold"]["mdd"], l["cagr"] - out["hold"]["cagr"]]
    seq = pos.to_numpy()
    n, cnt = len(seq), 0
    for s in range(1, n):
        if stat(simulate(px, pd.Series(np.roll(seq, -s), index=tgt.index)))["mdd"] >= out["cand"]["mdd"]:
            cnt += 1
    out["R3p"] = (1 + cnt) / n
    # R4：持有回撤 ≥ 50% 的段
    hv = h.to_numpy()
    eps, i, pk = [], 0, 0
    while i < len(hv):
        if hv[i] >= hv[pk]:
            pk, i = i, i + 1
            continue
        j = i
        while j < len(hv) and hv[j] < hv[pk]:
            j += 1
        t = i + int(np.argmin(hv[i:j]))
        if hv[t] / hv[pk] - 1 <= -0.5:
            eps.append((pk, t))
        i = j
        if j < len(hv):
            pk = j
    vv = v.to_numpy()
    best = max(eps, key=lambda e: vv[e[1]] / vv[e[0]] - hv[e[1]] / hv[e[0]])
    rc, rh = np.diff(vv) / vv[:-1], np.diff(hv) / hv[:-1]
    keep = np.ones(len(rc), bool)
    keep[best[0]:best[1]] = False
    out["R4"] = mdd_r(rc[keep]) - mdd_r(rh[keep])
    v5, h5 = stat(simulate(px, tgt, 0.002)), stat(simulate(px, pd.Series(1.0, index=tgt.index), 0.002))
    out["R5"] = [v5["mdd"] - h5["mdd"], v5["cagr"] - h5["cagr"]]
    out["R6"] = {}
    for a in ("2015-01-01", "2020-01-01", "2023-01-01"):
        a2 = max(pd.Timestamp(a), start)
        c_, h_ = stat(v, a2), stat(h, a2)
        out["R6"][a[:4]] = [c_["mdd"] - h_["mdd"], c_["cagr"] - h_["cagr"]]
    return out


# ------------------------------------------------------------------ 美国（X4、X8）
def us():
    R2 = json.loads((ROOT / "docs/research/robustness-2026-11-25/inputs.json").read_text())
    R1 = json.loads((ROOT / "docs/research/return-objective-2026-11-28/inputs.json").read_text())
    cp = dict(json.loads((ROOT / "docs/research/trend-1871-2026-11-26/inputs/cp.json").read_text())["rows"])
    df = pd.DataFrame(R2["returns"], columns=["m", "r", "c"]).set_index("m")
    df["c"] = [c if c == c and c is not None else cp[m] / 1200 for m, c in zip(df.index, df["c"])]
    df = df.loc["1871-02":"2026-10"]
    ex = df["r"] - df["c"]
    pos = ghm_positions(ex, 2)
    m = pd.Series(range(len(df)), index=df.index)
    sel = df.loc["1973-03":"2026-10"]
    e = pos.reindex(df.index).shift(2).loc["1973-03":"2026-10"].to_numpy()
    tr = np.concatenate([[0.0], np.abs(np.diff(e))])
    rp = e * sel["r"].to_numpy() + (1 - e) * sel["c"].to_numpy() - C * tr
    hp = sel["r"].to_numpy()
    cg = lambda x: float(np.prod(1 + x) ** (12 / len(x)) - 1)
    out = {"X4": {"cand": [cg(rp), mdd_r(rp)], "hold": [cg(hp), mdd_r(hp)], "avgExposure": float(e.mean())}}
    # X8：日度十个月均线分批
    rows = [(d, c) for d, c, _ in R1["daily"]["rows"] if d <= "2026-10-31"]
    dd = pd.DataFrame(rows, columns=["d", "cl"])
    dd["m"] = dd["d"].str[:7]
    nm = dd.groupby("m")["d"].transform("count")
    price = dict(R2["price"])
    prevm = lambda x: f"{int(x[:4]) - (x[5:] == '01'):04d}-{(int(x[5:]) - 2) % 12 + 1:02d}"
    div = dd["m"].map(lambda x: df.loc[x, "r"] - (price[x] / price[prevm(x)] - 1))
    cash = dd["m"].map(lambda x: df.loc[x, "c"])
    cl = dd["cl"].to_numpy()
    N = len(cl)
    sig = np.full(N, np.nan)
    for i in range(189, N):
        sig[i] = 1.0 if cl[i] >= cl[i - 189: i + 1: 21].mean() else 0.0
    i0 = dd.index[dd["d"] == "1974-01-02"][0]
    i1 = dd.index[dd["d"] == "2026-10-30"][0]
    sr = np.concatenate([[0.0], cl[1:] / cl[:-1] - 1]) + (div / nm).to_numpy()
    cr = (cash / nm).to_numpy()

    def run(w):
        ww = w[i0 + 1: i1 + 1]
        t = np.concatenate([[0.0], np.abs(np.diff(ww))])
        x = ww * sr[i0 + 1: i1 + 1] + (1 - ww) * cr[i0 + 1: i1 + 1] - C * t
        return [float(np.prod(1 + x) ** (252 / len(x)) - 1), mdd_r(x)]

    def tranche(j):
        w = np.empty(N)
        cur = 1.0
        for k in range(N):
            if k - 2 >= 189 and (k - 2) % 21 == j:
                cur = sig[k - 2]
            w[k] = cur
        return w
    ts = [tranche(j) for j in range(21)]
    singles = [run(t) for t in ts]
    out["X8"] = {"cagrMin": min(s[0] for s in singles), "cagrMax": max(s[0] for s in singles),
                 "t4": run(sum(ts[j] for j in (0, 5, 10, 15)) / 4), "t21": run(sum(ts) / 21)}
    return out


def main():
    rep = {"C1": crypto("BTC"), "C2": crypto("ETH"), **us()}
    (HERE / "replication.json").write_text(json.dumps(rep, indent=1))
    res = json.loads((HERE / "results.json").read_text())
    pairs = []
    for k in ("C1", "C2"):
        a, g = rep[k], res[k]["gates"]
        for s in ("cand", "hold", "const"):
            for f in ("cagr", "mdd", "sharpe"):
                pairs.append((f"{k}.{s}.{f}", a[s][f], res[k][s][f]))
        pairs.append((f"{k}.avgPos", a["avgPos"], res[k]["avgPos"]))
        for i, h in enumerate(g["R1"]["halves"]):
            pairs += [(f"{k}.R1.{i}.mdd", a["R1"][i][0], h["mddDiff"]), (f"{k}.R1.{i}.cagr", a["R1"][i][1], h["cagrDiff"])]
        pairs += [(f"{k}.R2.mdd", a["R2"][0], g["R2"]["mddDiff"]), (f"{k}.R2.cagr", a["R2"][1], g["R2"]["cagrDiff"]),
                  (f"{k}.R3p", a["R3p"], g["R3"]["p"]), (f"{k}.R4", a["R4"], g["R4"]["diff"]),
                  (f"{k}.R5.mdd", a["R5"][0], g["R5"]["mddDiff"]), (f"{k}.R5.cagr", a["R5"][1], g["R5"]["cagrDiff"])]
        for y, v in a["R6"].items():
            pairs += [(f"{k}.R6.{y}.mdd", v[0], g["R6"]["segments"][y]["mddDiff"]), (f"{k}.R6.{y}.cagr", v[1], g["R6"]["segments"][y]["cagrDiff"])]
    x4 = res["X4"]["vsHold"]
    pairs += [("X4.cand.cagr", rep["X4"]["cand"][0], x4["cand"]["cagr"]), ("X4.cand.mdd", rep["X4"]["cand"][1], x4["cand"]["mdd"]),
              ("X4.hold.cagr", rep["X4"]["hold"][0], x4["base"]["cagr"]), ("X4.hold.mdd", rep["X4"]["hold"][1], x4["base"]["mdd"]),
              ("X4.avgExposure", rep["X4"]["avgExposure"], x4["cand"]["avgExposure"])]
    x8 = res["X8"]
    pairs += [("X8.cagrMin", rep["X8"]["cagrMin"], x8["singles"]["cagr"]["min"]), ("X8.cagrMax", rep["X8"]["cagrMax"], x8["singles"]["cagr"]["max"]),
              ("X8.t4.cagr", rep["X8"]["t4"][0], x8["tranche4"]["cagr"]), ("X8.t4.mdd", rep["X8"]["t4"][1], x8["tranche4"]["mdd"]),
              ("X8.t21.cagr", rep["X8"]["t21"][0], x8["tranche21"]["cagr"]), ("X8.t21.mdd", rep["X8"]["t21"][1], x8["tranche21"]["mdd"])]
    worst = max(pairs, key=lambda p: abs(p[1] - p[2]))
    bad = [p for p in pairs if abs(p[1] - p[2]) > 1e-9]
    summary = {"compared": len(pairs), "maxAbsDiff": abs(worst[1] - worst[2]), "worst": worst[0], "mismatches": [p[0] for p in bad]}
    rep["comparison"] = summary
    (HERE / "replication.json").write_text(json.dumps(rep, indent=1))
    print(json.dumps(summary, ensure_ascii=False))
    for p in bad[:20]:
        print(p)


if __name__ == "__main__":
    main()
