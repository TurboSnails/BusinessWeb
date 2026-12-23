"""L-161 转债部分：C 一周相对正股超跌（主检验）。信号、资格、成交判断来自 cb_signal.py；这里算收益与两个对照。
用法（research-py 目录，PYTHONPATH=.）：.venv/bin/python ../docs/research/short-term-scan-2026-12-23/run_cb.py [--blind]"""
from __future__ import annotations

import hashlib
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent / "short-term-theme-2026-12-23")]
import cb_signal as B  # noqa: E402
from common_scan import daily, finish_file, frozen, stats, BLIND  # noqa: E402
from factorlab.guard import split_codes  # noqa: E402

COST, COSTS, MIN_CTL, NEAR = 0.003, (0.0015, 0.006), 3, 10
SPLIT = pd.Timestamp("2022-08-01")


def legs(p, t: np.ndarray, j: np.ndarray, price="open") -> pd.DataFrame:
    """每笔毛收益。买不进记 0；顺延期内没有可卖日的，按最后一个成交收盘价了结；超出数据末为空。"""
    f = B.fills(p, pd.DataFrame({"t": t, "j": j}), price)
    px, last = getattr(p, price).to_numpy(float), p.close.where(p.volume > 0).ffill().to_numpy(float)
    en, ex, st = f["entry"].to_numpy(), f["exit"].to_numpy(), f["status"].to_numpy()
    T = len(p.days)
    buy = px[np.minimum(en, T - 1), j]
    end = np.where(ex >= 0, px[np.maximum(ex, 0), j], last[np.minimum(en + B.HOLD + B.MAX_WAIT, T - 1), j])
    f["gross"] = np.where(st == "past", np.nan, np.where(st == "no_buy", 0.0, end / buy - 1))
    return f


def trades(p, sig: pd.DataFrame, price="open", cost=COST) -> pd.DataFrame:
    """逐笔：净收益、同价格档 × 溢价档对照 near、「同样跌了但正股解释得通」对照 mid；对照不扣成本。"""
    rows = []
    for t, g in sig.groupby("t"):
        t, f, grp = int(t), B.features(p, int(t)), B.groups(p, int(t))
        chosen = set(g["code"])
        pool = np.where(f["eligible"])[0]
        rest = np.array([x for x in pool if p.codes[x] not in chosen])
        r = legs(p, np.full(len(pool), t), pool, price)
        ret = pd.Series(r["gross"].to_numpy(), index=pool)
        rank = pd.Series(f["score"][pool], index=pool).rank(pct=True)
        mid = rest[rank[rest].between(0.3, 0.7).to_numpy()]
        lab = pd.Series(grp.to_numpy(), index=pool)
        st = pd.Series(r["status"].to_numpy(), index=pool)
        for j in g["j"]:
            a = rest[lab[rest].to_numpy() == lab[j]]
            d = np.abs(f["r5_cb"][mid] - f["r5_cb"][j])
            b = mid[np.argsort(d, kind="stable")[:NEAR]]
            rows.append((t, p.days[t], j, p.codes[j], st[j], ret[j], ret[a].mean() if len(a) >= MIN_CTL else np.nan, ret[b].mean() if len(mid) >= NEAR else np.nan,
                         np.sort(d)[:NEAR].mean() if len(mid) >= NEAR else np.nan, bool(f["cp_cut"][j])))
    e = pd.DataFrame(rows, columns=["t", "day", "j", "code", "status", "gross", "ctrl_near", "ctrl_mid", "dist_mid", "cp_cut"])
    e = e[e["status"] != "past"].reset_index(drop=True)
    filled = e["status"] != "no_buy"
    e["net"], e["net2"] = e["gross"] - cost * filled, e["gross"] - 2 * cost * filled
    e["exp"] = e["code"].isin(split_codes(p.codes, "explore"))
    for n in ("near", "mid"):
        e[f"ex_{n}"], e[f"ex2_{n}"] = e["net"] - e[f"ctrl_{n}"], e["net2"] - e[f"ctrl_{n}"]
    return e


def report(e: pd.DataFrame, cal) -> dict:
    out = {"n": len(e), "days": int(e["day"].nunique()), "fill": float((e["status"] != "no_buy").mean()), "status": e["status"].value_counts().to_dict(),
           "gross": float(daily(e, "gross").mean()), "net": float(daily(e, "net").mean()), "net_median": float(e["net"].median()), "win": float((e["net"] > 0).mean())}
    for n in ("near", "mid"):
        out[n] = stats(e, f"ex_{n}", cal, B.HOLD, f"ex2_{n}", SPLIT) | {"ctrl": float(daily(e, f"ctrl_{n}").mean())}
    return out | {"dist": float(e["dist_mid"].mean())}


def main() -> None:
    tag = "BLIND" if BLIND else frozen()
    p = B.load()
    sig = B.signals(p)
    sig = sig[sig["t"] + 1 + B.HOLD + B.MAX_WAIT < len(p.days)].reset_index(drop=True)      # 期末留足顺延期，不按结果删样本
    cal = p.days[p.days >= pd.Timestamp(B.START)]
    e = trades(p, sig)
    rep = {f"C 来回成本 {c * 1e4:.0f} 个基点": report(trades(p, sig, cost=c), cal) for c in COSTS}
    rep["C 收盘买、收盘卖"] = report(trades(p, sig, "close"), cal)
    rep["C 剔除当周下修过转股价的"] = report(e[~e["cp_cut"]], cal)
    finish_file("cb", {"tag": tag, "sina_sha256": hashlib.sha256(B.SINA.read_bytes()).hexdigest(), "last_signal": str(e["day"].max().date()), "C": report(e, cal), "report": rep})


if __name__ == "__main__":
    main()
