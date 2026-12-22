"""中线两条 M1（做 T）、M2（缠论三买）。用法同 run_short.py。代码 70 / 30 分探索、验证。"""
from __future__ import annotations

import importlib.util
import json
import sys

import numpy as np
import pandas as pd

import engine
from common import HERE, record, require_frozen, show
from signals import SAMPLE, Signals

EPISODE, H_CHAN, RATIO, TIMEOUT = 60, 60, 1 / 3, 20


def load_mid():
    spec = importlib.util.spec_from_file_location("signals_mid", HERE / "chan" / "signals_mid.py")
    m = importlib.util.module_from_spec(spec)
    sys.modules["signals_mid"] = m
    spec.loader.exec_module(m)
    return m


def simulate(E: engine.Engine, j: int, t: int, sell: np.ndarray, back: np.ndarray, how: str = "swing", mult: float = 1.0):
    """一只票一段，逐日推进。两个账户本金都是 1：一直拿 与 做 T。返回 dict 或 None（买不进）。
    swing：收盘 sell → 次日开盘卖 T 仓（跌停 / 停牌顺延，遇 back 取消）；卖出后收盘 back 或满 20 日 → 次日开盘接（涨停 / 停牌顺延）。
    open：收盘 sell → 次日开盘卖，当日收盘接。high：每天挂昨收 × 1.04 卖，最高价超过挂价 0.5% 才成交，当日收盘接。
    当日收盘封涨停接不回 → 之后第一个能买的开盘接。接回股数 ≤ 卖出股数且 ≤ 现金买得起的。段末日 b 起只清仓。"""
    a, b = t + 1, t + 1 + EPISODE
    o, c = E.o[:, j], E.P.close_adj[:, j]
    fb = lambda i: E.rb[i] + mult * E.slip[i, j]
    fs = lambda i: E.rs[i] + mult * E.slip[i, j]
    n0 = 1 / (o[a] * (1 + fb(a)))
    held, core, cash = n0 * RATIO, n0 * (1 - RATIO), 0.0
    out, pend, clock, n, closed, fee, w = 0.0, None, 0, 0, 0, 0.0, []

    def do_sell(px, i):
        nonlocal held, out, cash, n, fee, clock
        cash += held * px * (1 - fs(i)); fee += held * px * fs(i)
        out, held, n, clock = held, 0.0, n + 1, i

    def do_buy(px, i):
        nonlocal held, out, cash, closed, fee
        q = min(out, cash / (px * (1 + fb(i))))
        cash -= q * px * (1 + fb(i)); fee += q * px * fb(i)
        held, out, closed = q, 0.0, closed + 1

    for i in range(a, b):
        if i > a:
            if pend == "sell" and E.sell[i, j]:
                do_sell(o[i], i); pend = None
                if how == "open":
                    if E.P.close_limit_up[i, j] or not np.isfinite(c[i]):
                        pend = "buy"
                    else:
                        do_buy(c[i], i)
            elif pend == "sell" and how == "open":
                pend = None
            elif pend == "buy" and E.buy[i, j]:
                do_buy(o[i], i); pend = None
            elif how == "high" and out == 0 and np.isfinite(o[i]) and sell[i - 1]:
                lim = E.close_ff[i - 1, j] * 1.04
                px = o[i] if o[i] >= lim else lim if E.high[i, j] >= lim * 1.005 else None
                if px is not None:
                    do_sell(px, i)
                    if E.P.close_limit_up[i, j]:
                        pend = "buy"
                    else:
                        do_buy(c[i], i)
        px = E.close_ff[i, j]
        w.append((held + core) * px / ((held + core) * px + cash))
        if how != "high":
            if out == 0 and pend is None and sell[i]:
                pend = "sell"
            elif pend == "sell" and back[i]:
                pend = None
            elif how == "swing" and out > 0 and pend is None and (back[i] or i - clock >= TIMEOUT):
                pend = "buy"
    z = E.next_sell[b, j]
    stuck = z > b + engine.WAIT
    end = E.close_ff[b + engine.WAIT, j] if stuck else o[z] * (1 - fs(z))
    hold, tv = n0 * end, (held + core) * end + cash
    static = 1 + np.mean(w) * (hold - 1)
    return {"status": "stuck" if stuck else "ok", "ctrl": hold - 1, "net": tv - 1, "ex": tv - hold, "ex_same": tv - static, "n_t": n, "closed": closed,
            "fee": fee, "avg_w": float(np.mean(w)), "never_back": out > 0}


def run_t(E, uni, trig, how="swing", mult=1.0) -> pd.DataFrame:
    """trig(j) → 面板一列的 (sell, back) 布尔数组（行 = E.days）。"""
    rows, cache = [], {}
    for code, day in zip(uni["code"], uni["known_date"]):
        if code not in E.col:
            continue
        j, t = E.col[code], int(E.pos([day])[0])
        st = "past" if t + 1 + EPISODE + engine.WAIT > E.last else "ineligible" if not E.P.elig[t, j] else "no_fill" if not E.buy[t + 1, j] else None
        r = {"code": code, "known_date": day, "status": st}
        if st is None:
            if j not in cache:
                cache = {j: trig(j)}
            r |= simulate(E, j, t, *cache[j], how, mult)
        elif st == "no_fill":                                   # 两个账户都没建仓
            r |= {"ctrl": 0.0, "net": 0.0, "ex": 0.0, "ex_same": 0.0, "n_t": 0, "closed": 0, "fee": 0.0, "avg_w": 0.0, "never_back": False}
        rows.append(r)
    return pd.DataFrame(rows)


def t_summary(r: pd.DataFrame, r2: pd.DataFrame | None, cal) -> dict:
    d = r[r["status"].isin(engine.USED)]
    m = d.groupby("known_date")[["ctrl", "net", "ex", "ex_same", "fee", "n_t", "avg_w"]].mean()
    one = pd.Series(1.0, m.index)
    s = {"n_signal": len(r), "status": r["status"].value_counts().to_dict(), "n": len(d)} | engine.boot(m["ex"], one, cal, EPISODE)
    same = engine.boot(m["ex_same"], one, cal, EPISODE)
    tr = d[d["n_t"] > 0]
    s |= {k: float(m[k].mean()) for k in ("ctrl", "net", "fee", "n_t", "avg_w")}
    s |= {"ex_same": same["mean"], "ex_same_t": same["t_hac"], "ex_gross": float((m["ex"] + m["fee"]).mean()), "traded": len(tr) / max(len(d), 1),
          "beat": float((tr["ex"] > 0).mean()), "ex_traded": float(tr["ex"].mean()), "never_back": float(tr["never_back"].mean()),
          "ex_hold_up": float(tr.loc[tr["ctrl"] > 0, "ex"].mean()), "ex_hold_down": float(tr.loc[tr["ctrl"] <= 0, "ex"].mean()),
          "ex_hold_flat": float(tr.loc[tr["ctrl"].abs() <= 0.1, "ex"].mean()),
          "before2017": float(m.loc[m.index < "2017", "ex"].mean()), "from2017": float(m.loc[m.index >= "2017", "ex"].mean()),
          "days_2seg": [int((m.index < "2017").sum()), int((m.index >= "2017").sum())],
          "by_year": {int(y): round(float(v), 4) for y, v in m["ex"].groupby(m.index.year).mean().items()}}
    if r2 is not None:
        d2 = r2[r2["status"].isin(engine.USED)]
        s["ex2"] = float(d2.groupby("known_date")["ex"].mean().mean())
    return s


def dedupe(E, ev: pd.DataFrame, H: int) -> pd.DataFrame:
    """同一只票持有期内不加仓：上一笔信号后 H 个交易日内的新信号丢掉。"""
    ev = ev[(ev["known_date"] >= SAMPLE) & ev["code"].isin(E.col)].sort_values(["code", "known_date"])
    t, keep, last = E.pos(ev["known_date"]), [], {}
    for q, (c, i) in enumerate(zip(ev["code"], t)):
        if i - last.get(c, -9999) > H:
            keep.append(q); last[c] = i
    return ev.iloc[keep].reset_index(drop=True)


def stop_exit(E, ev: pd.DataFrame, cap: int) -> np.ndarray:
    """收盘跌破信号的回踩低点 → 次日开盘卖；最长 cap 日。"""
    out = np.full(len(ev), cap)
    for q, (c, d, s) in enumerate(zip(ev["code"], ev["known_date"], ev["stop"])):
        t = int(E.pos([d])[0])
        k = np.where(E.P.close_adj[t + 1:t + cap, E.col[c]] < s)[0]
        if len(k):
            out[q] = k[0] + 1
    return out


def main():
    mode, which = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "main"
    assert mode in ("explore", "validate") and which in ("main", "report") and not (mode == "validate" and which == "report")
    frozen = require_frozen()
    out = HERE / f"results-mid-{mode}-{which}.json"
    if mode == "validate" and out.exists():
        raise SystemExit("验证区只跑一次，结果已存在")
    Q, S, E = load_mid(), Signals(), engine.Engine(mode)
    assert E.days[-1] <= pd.Timestamp("2023-10-31")
    off = int(E.pos([S.days[0]])[0])
    a = Q.adjusted(S.d)
    sc = {c: k for k, c in enumerate(S.codes)}
    T = len(E.days)
    uni = Q.t0_universe()
    uni = uni[uni["known_date"] >= SAMPLE]
    res: dict = {"frozen": frozen, "mode": mode}

    def trig(variant, mask=None):
        def f(j):
            k = sc.get(E.codes[j])
            s, b = np.zeros(T, bool), np.zeros(T, bool)
            if k is not None:
                x, y = Q.triggers(a["h"][:, k], a["l"][:, k], a["c"][:, k], variant)
                s[off:off + len(x)], b[off:off + len(y)] = x, y
            return (s if mask is None else s & mask), b
        return f

    def put_t(name, tr, how="swing", double=False):
        r = run_t(E, uni, tr, how)
        s = t_summary(r, run_t(E, uni, tr, how, 2.0) if double else None, E.days)
        res[name] = s
        record(name, EPISODE, mode, s, {"which": which, "how": how})
        show(name, s)
        print(f"    同仓位静态差 {s['ex_same'] * 100:+.2f}% t {s['ex_same_t']} 每段 T {s['n_t']:.2f} 次 费用 {s['fee'] * 100:.2f}% 做过 T 的段里跑赢 {s['beat']:.2f} "
              f"涨段 {s['ex_hold_up'] * 100:+.2f}% 跌段 {s['ex_hold_down'] * 100:+.2f}% 横盘 {s['ex_hold_flat'] * 100:+.2f}%", flush=True)

    def put_c(name, ev, H, hold=None):
        s = engine.summary(E.run(ev, H, hold), E.days, H)
        res[name] = s
        record(name, H, mode, s, {"which": which})
        show(name, s)

    b3 = dedupe(E, Q.chan_events("b3", "D", "lock"), H_CHAN)
    if which == "main":
        put_t("M1", trig("main"), double=True)
        put_c("M2", b3, H_CHAN)
    else:
        b = S.board_events()
        quiet = np.ones(T, bool)
        quiet[E.pos(sorted(b.loc[b["new_theme"], "known_date"].unique()))] = False
        put_t("M1 只在没有新题材启动的日子卖", trig("main", quiet))
        put_t("M1 缠论顶背驰卖、底分型接", trig("chan"))
        put_t("M1 RSI 70 卖、50 接", trig("rsi"))
        put_t("M1 日内：离 5 日线 3% 次日开盘卖、收盘接", lambda j: ((pd.Series(E.close_ff[:, j]) / pd.Series(E.close_ff[:, j]).rolling(5).mean() >= 1.03).to_numpy(), np.zeros(T, bool)), "open")
        put_t("M1 日内：冲高 4% 挂单卖、收盘接", lambda j: (np.ones(T, bool), np.zeros(T, bool)), "high")
        put_c("M2 分型一出就买", dedupe(E, Q.chan_events("b3", "D", "fx"), H_CHAN), H_CHAN)
        put_c("M2 一买", dedupe(E, Q.chan_events("b1", "D", "lock"), H_CHAN), H_CHAN)
        put_c("M2 二买", dedupe(E, Q.chan_events("b2", "D", "lock"), H_CHAN), H_CHAN)
        put_c("M2 周线三买", dedupe(E, Q.chan_events("b3", "W", "fx"), H_CHAN), H_CHAN)
        for H in (20, 120):
            put_c(f"M2 持有 {H} 日", dedupe(E, Q.chan_events("b3", "D", "lock"), H), H)
        put_c("M2 跌破回踩低点就走", b3, H_CHAN, stop_exit(E, b3, H_CHAN))
    out.write_text(json.dumps(res, ensure_ascii=False, indent=1, default=float))


if __name__ == "__main__":
    main()
