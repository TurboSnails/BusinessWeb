"""短线五条 S1–S5。用法（research-py 目录，PYTHONPATH=.）：
    .venv/bin/python ../docs/research/short-term-theme-2026-12-23/run_short.py <explore|validate> [main|report]
S1 / S2 / S4：explore = 代码 70%，validate = 另外 30%。S3 / S5（市场、行业层面，两组股票共享日期）：全部代码，explore = 2017 年前（含卖出），validate = 2017 年起。
"""
from __future__ import annotations

import json
import sys

import numpy as np
import pandas as pd

import engine
import lib
from common import HERE, record, require_frozen, show
from signals import ICE_WINDOW, SAMPLE, Signals

H_SHORT, MAX_HOLD, H_SECTOR = 3, 20, 10
SPLIT = pd.Timestamp("2017-01-01")


def stock_events(S: Signals) -> dict:
    b = S.board_events()
    s2 = b[b["near_ice"] & b["new_theme"]]
    return {"S1": S.leader_events(2), "S2": s2.assign(ice=S.ice_of[s2["i"]]), "S4": b[b["new_theme"]], "board": b}


# ------------------------------------------------------------------ S3
class Mood:
    def __init__(self, S: Signals, E: engine.Engine):
        self.S, self.E = S, E
        self.off = int(E.pos([S.days[0]])[0])
        self.T = len(S.days)
        assert (E.days[self.off:self.off + self.T] == S.days).all()
        sc = S.mood["score"]
        self.exit_mid = (sc > sc.rolling(250, min_periods=250).median()).to_numpy()
        # 市场状态：前一日合格股票等权、停牌按持平、复牌补齐的日收益；20 日涨跌与波动各取截至当日 250 日的三分位
        r = np.full(len(E.days), np.nan)
        x = E.close_ff[1:] / E.close_ff[:-1] - 1
        for i in range(1, len(E.days)):
            m = E.P.elig[i - 1] & np.isfinite(x[i - 1])
            if m.sum() > 100:
                r[i] = x[i - 1][m].mean()
        s = pd.Series(np.log1p(r))
        rk = lambda v: v.rolling(250, min_periods=250).rank(pct=True).to_numpy()[self.off:self.off + self.T]
        st = np.stack([rk(s.rolling(20).sum()), rk(s.rolling(20).std())])
        self.known = np.isfinite(st).all(0)
        self.tri = np.ceil(np.where(np.isfinite(st), st, 0) * 3)

    def hold(self, t: int, up: np.ndarray) -> int:
        """买入日 t+1 起第一个情绪恢复的收盘 c → c+1 开盘卖；最长 20 日。"""
        w = np.where(up[t + 1:t + 1 + MAX_HOLD])[0]
        return int(w[0]) + 1 if len(w) else MAX_HOLD

    def basket(self, t: int, h: int, pick: np.ndarray | None = None):
        i = t + self.off
        m = self.E.P.elig[i] if pick is None else self.E.P.elig[i] & pick[t]
        j = np.where(m)[0]
        if len(j) < 10:
            return (np.nan,) * 3
        g, n1, n2, st = self.E.legs(np.full(len(j), i), j, i + 1 + h)
        return (np.nan,) * 3 if (st == 3).any() else (g.mean(), n1.mean(), n2.mean())

    def run(self, lo, hi, first=None, up=None, pick=None):
        """→ (逐笔表, 推断用的 x, w)。对照 = 同段、同状态、不在冰点窗口的每一天，买同样的篮子、拿同样天数，等权。"""
        S, E = self.S, self.E
        first = S.ice_first if first is None else first
        up = self.exit_mid if up is None else up
        seg = np.asarray((S.days >= lo) & (S.days < hi))
        quiet = seg & ~S.ice & ~S.near_ice & ~S.ice_raw & self.known
        rows, free = [], -1
        x: dict = {}
        for t in np.where(first & seg)[0]:
            if t <= free:
                continue
            h = self.hold(t, up)
            g, n1, n2 = self.basket(t, h, pick)
            pool = np.where(quiet & (self.tri == self.tri[:, [t]]).all(0))[0] if self.known[t] else []
            c = [(p, self.basket(p, h, pick)[0]) for p in pool]
            c = [(p, v) for p, v in c if np.isfinite(v)]
            rule = [self.basket(p, self.hold(p, up), pick)[0] for p, _ in c]
            ok = np.isfinite(g) and len(c) > 0
            rows.append((S.days[t], h, g, n1, n2, np.mean([v for _, v in c]) if c else np.nan, np.nanmean(rule) if rule else np.nan, len(c),
                         "ok" if ok else "past" if not np.isfinite(g) else "no_ctrl"))
            if ok:
                free = t + h
                x[S.days[t]] = x.get(S.days[t], 0) + n1
                for p, v in c:
                    x[S.days[p]] = x.get(S.days[p], 0) - v / len(c)
        r = pd.DataFrame(rows, columns=["known_date", "hold", "gross", "net", "net2", "ctrl", "ctrl_rule", "pool", "status"])
        r["ex_rule"] = r["net"] - r["ctrl_rule"]
        w = pd.Series(1.0, pd.DatetimeIndex(r.loc[r["status"] == "ok", "known_date"]))
        return engine.finish(r), pd.Series(x, dtype=float).sort_index(), w


# ------------------------------------------------------------------ S5
def rotation():
    sys.path.insert(0, str(HERE / "panel"))
    import rotation_signals as R
    f = lib.DERIVED / f"stt_rotation_{engine.pd.util.hash_pandas_object(pd.Series([(HERE / 'panel' / 'rotation_signals.py').read_text()])).iloc[0]}.parquet"
    if not f.exists():
        feat = R.daily_features()
        R.select_signals(feat).merge(feat[["industry", "known_date", "u"]], on=["industry", "known_date"]).to_parquet(f)
    sel = pd.read_parquet(f)
    return sel, R.events(sel)


class Sectors:
    def __init__(self, S: Signals, E: engine.Engine, sel: pd.DataFrame):
        self.E, self.sel = E, sel
        self.t0 = int(E.pos([S.days[0]])[0])
        ind = pd.DataFrame(S.d["ind2"], columns=S.codes).reindex(columns=E.codes).fillna("").to_numpy(str)
        self.ind = ind                                             # 按代码对齐
        self.base = {d: x for d, x in sel[sel["base"]].groupby("known_date")}
        u = sel.pivot_table(index="known_date", columns="industry", values="u").reindex(E.days)
        f = np.stack([(u.shift(-k) >= 3).to_numpy() for k in range(1, H_SECTOR + 1)]).any(0)
        seen = np.stack([u.shift(-k).notna().to_numpy() for k in range(1, H_SECTOR + 1)]).all(0)
        self.hit = pd.DataFrame(np.where(seen, f, np.nan), index=E.days, columns=u.columns)

    def basket(self, t: int, key: str, H: int):
        E = self.E
        j = np.where(E.P.elig[t] & (self.ind[t - self.t0] == key.split("/", 1)[1]))[0]
        if len(j) < 5:
            return None
        g, n1, n2, st = E.legs(np.full(len(j), t), j, t + 1 + H)
        return None if (st == 3).any() else (g.mean(), n1.mean(), n2.mean())

    def run(self, ev: pd.DataFrame, H: int, rule: str = "main", n_ctrl: int = 3) -> pd.DataFrame:
        rows = []
        for d, key, n in zip(ev["known_date"], ev["industry"], ev["n"]):
            t = int(self.E.pos([d])[0])
            me = self.basket(t, key, H)
            x = self.base[d]
            x = x[~x["main"] & ~x[rule] & (x["industry"] != key)]
            x = x.assign(gap=np.abs(np.log(x["n"] / n))).sort_values(["gap", "industry"])
            ct, ids = [], []
            for k in x["industry"]:
                b = self.basket(t, k, H)
                if b:
                    ct.append(b[0]); ids.append(k)
                if len(ct) == n_ctrl:
                    break
            h = self.hit.loc[d]
            hc = [h[k] for k in ids if np.isfinite(h[k])]
            rows.append((d, key, H, *(me or (np.nan,) * 3), np.mean(ct) if ct else np.nan, h[key], np.mean(hc) if hc else np.nan,
                         "past" if me is None else "no_ctrl" if not ct else "ok"))
        r = pd.DataFrame(rows, columns=["known_date", "code", "hold", "gross", "net", "net2", "ctrl", "hit", "hit_ctrl", "status"])
        return engine.finish(r)


def hit_stats(r: pd.DataFrame) -> dict:
    d = r.dropna(subset=["hit", "hit_ctrl"]).groupby("known_date")[["hit", "hit_ctrl"]].mean()
    return {"hit": float(d["hit"].mean()), "hit_ctrl": float(d["hit_ctrl"].mean()), "hit_days": len(d)}


# ------------------------------------------------------------------ 只报告的卖法
def seal_exit(E: engine.Engine, ev: pd.DataFrame, cap: int = 10) -> np.ndarray:
    """断板次日走：买入日起第一个有成交且收盘没封涨停的日子 k → k+1 开盘卖；最长 cap 日。"""
    out = np.full(len(ev), cap)
    known = ev["code"].isin(E.col).to_numpy()
    t = E.pos(ev["known_date"])
    for q in np.where(known)[0]:
        j = E.col[ev["code"].iloc[q]]
        for h in range(1, cap):
            k = t[q] + h
            if k < len(E.days) and np.isfinite(E.o[k, j]) and not E.P.close_limit_up[k, j]:
                out[q] = h
                break
    return out


def limit_sale(E: engine.Engine, ev: pd.DataFrame, up: float = 1.03) -> pd.DataFrame:
    """次日冲高挂单卖（买入价 × 1.03，最高价须超过挂价 0.5% 才算成交），没成交当日收盘卖，收盘跌停顺延到下一个能卖的开盘。对照执行同一规则。"""
    P = E.P
    cl_dn = P.close_adj <= (E.dn + 0.0049) * E.adj

    def one(t, j):
        a, b = t + 1, t + 2
        fill = E.buy[a, j]
        o, c = E.o[b, j], P.close_adj[b, j]
        lim = E.o[a, j] * up
        px = np.where(o >= lim, o, np.where(E.high[b, j] >= lim * 1.005, lim, c))
        late = ~np.isfinite(o) | ((px == c) & cl_dn[b, j])
        x = np.minimum(E.next_sell[b + 1, j], len(E.days) - 1)
        px = np.where(late, E.o[x, j], px)
        fs = np.where(late, E.rs[x] + E.slip[x, j], E.rs[b] + E.slip[b, j])
        g = px / E.o[a, j] - 1
        n = px * (1 - fs) / (E.o[a, j] * (1 + E.rb[a] + E.slip[a, j])) - 1
        return np.where(fill, g, 0.0), np.where(fill, n, 0.0), fill

    e = ev[ev["code"].isin(E.col)].reset_index(drop=True).copy()
    t, j = E.pos(e["known_date"]), e["code"].map(E.col).to_numpy(int)
    ok = (t + 2 + engine.WAIT <= E.last) & E.P.elig[t, j]
    e, t, j = e[ok].reset_index(drop=True), t[ok], j[ok]
    e["gross"], e["net"], f = one(t, j)
    e["net2"], e["hold"], e["status"] = e["net"], 1, np.where(f, "ok", "no_fill")
    cell = {}
    for q in np.unique(t):
        k = np.where(E.lab[q] >= 0)[0]
        g = one(np.full(len(k), q), k)[0]
        m = np.isfinite(g)
        cell[q] = np.bincount(E.lab[q, k[m]], weights=g[m], minlength=25) / np.maximum(np.bincount(E.lab[q, k[m]], minlength=25), 1)
    e["ctrl"] = [cell[a][E.lab[a, b]] if E.lab[a, b] >= 0 else np.nan for a, b in zip(t, j)]
    e.loc[e["ctrl"].isna(), "status"] = "no_ctrl"
    return engine.finish(e)


def main():
    mode, which = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "main"
    assert mode in ("explore", "validate") and which in ("main", "report") and not (mode == "validate" and which == "report")
    frozen = require_frozen()
    out = HERE / f"results-short-{mode}-{which}.json"
    if mode == "validate" and out.exists():
        raise SystemExit("验证区只跑一次，结果已存在")
    early = mode == "explore"
    S, E = Signals(), engine.Engine(mode)
    A = engine.Engine("all", last="2016-12-31" if early else None)
    assert max(S.days[-1], A.days[-1]) <= pd.Timestamp("2023-10-31")
    lo, hi = (pd.Timestamp(SAMPLE), SPLIT) if early else (SPLIT, pd.Timestamp("2023-11-01"))
    ev, M = stock_events(S), Mood(S, A)
    sel, rot = rotation()
    rot = rot[(rot["known_date"] >= lo) & (rot["known_date"] < hi)]
    X = Sectors(S, A, sel)
    res: dict = {"frozen": frozen, "mode": mode}

    def put(name, r, H, by=None, x=None, w=None, extra=None, **params):
        s = engine.summary(r, E.days, H, by, x, w) | (extra or {})
        res[name] = s
        record(name, H, mode, s, params | {"which": which})
        show(name, s)
        return r

    def mood(name, **kw):
        r, x, w = M.run(lo, hi, **kw)
        return put(name, r, MAX_HOLD, x=x, w=w, extra={"ex_rule": float(r["ex_rule"].mean()), "pool_median": float(r["pool"].median())}, variant=name)

    main_rot = rot[rot["rule"] == "main"]
    if which == "main":
        put("S1", E.run(ev["S1"], H_SHORT), H_SHORT)
        put("S2", E.run(ev["S2"], H_SHORT), H_SHORT, "ind")
        mood("S3")
        put("S4", E.run(ev["S4"], 1), 1, "ind")
        r = X.run(main_rot, H_SECTOR)
        put("S5", r, H_SECTOR, extra=hit_stats(r))
    else:
        b = ev["board"]
        put("S1 上一轮龙头", E.run(S.leader_events(1), H_SHORT), H_SHORT, rank=1)
        put("S1 旧写法：倒数第 2 次断板", E.run(S.leader_events(2, cycle=False), H_SHORT), H_SHORT, cycle=False)
        put("S1 只看分位的冰点", E.run(S.leader_events(2, S.ice_raw_first), H_SHORT), H_SHORT, ice="raw")
        for H in (1, 5, 10):
            put(f"S1 持有 {H} 日", E.run(ev["S1"], H), H)
        up = np.zeros(len(S.days), bool)
        q, pr = S.score_q, S.mood["prem"].to_numpy()
        for e in np.where(S.ice_first)[0]:
            for t in range(e + 1, min(e + 1 + ICE_WINDOW, len(up))):
                if q[t] > q[t - 1] and pr[t] > 0:
                    up[t] = True
                    break
        put("S1 等情绪修复再买", E.run(S.leader_events(2, up), H_SHORT), H_SHORT, confirm=True)
        ice, new = b["near_ice"], b["new_theme"]
        unknown = ~b["clean"] & ~b["dirty"]
        for n, m in {"冰点旧题材": ice & b["old_theme"], "冰点无题材": ice & ~b["ignite"], "非冰点新题材": ~ice & new, "冰点新题材·干净": ice & new & b["clean"],
                     "冰点新题材·不干净": ice & new & b["dirty"], "冰点新题材·未知": ice & new & unknown}.items():
            put(f"S2 {n}", E.run(b[m], H_SHORT), H_SHORT, "ind", sub=n)
        for H in (1, 5, 10):
            put(f"S2 持有 {H} 日", E.run(ev["S2"], H), H, "ind")
        put("S2 断板次日卖", E.run(ev["S2"], hold=seal_exit(E, ev["S2"])), 10, "ind", exit="seal")
        for H in (2, 3, 5, 10):
            put(f"S4 持有 {H} 日", E.run(ev["S4"], H), H, "ind")
        put("S4 断板次日卖", E.run(ev["S4"], hold=seal_exit(E, ev["S4"])), 10, "ind", exit="seal")
        put("S4 次日冲高 3% 挂单卖", limit_sale(E, ev["S4"]), 1, "ind", exit="limit3")
        for n, m in {"旧题材首板": b["old_theme"], "无题材首板": ~b["ignite"], "新题材·干净": new & b["clean"], "新题材·不干净": new & b["dirty"], "新题材·未知": new & unknown,
                     "全部首板·干净": b["clean"], "全部首板·不干净": b["dirty"]}.items():
            put(f"S4 {n}", E.run(b[m], 1), 1, "ind", sub=n)
        # 收盘买得到的话：信号日收盘 → 次日开盘的缺口（只描述，次日开盘才买的人拿不到）
        s4 = ev["S4"][ev["S4"]["code"].isin(E.col)]
        t, j = E.pos(s4["known_date"]), s4["code"].map(E.col).to_numpy(int)
        gap = E.o[t + 1, j] / E.P.close_adj[t, j] - 1
        res["S4 隔夜缺口"] = {"mean": float(np.nanmean(gap)), "n": int(np.isfinite(gap).sum())}
        print("S4 隔夜缺口", res["S4 隔夜缺口"])
        small = engine.Engine(mode, 0.0)
        for k, H, by in (("S1", H_SHORT, None), ("S2", H_SHORT, "ind"), ("S4", 1, "ind")):
            put(f"{k} 不剔除小市值", small.run(ev[k], H), H, by, drop_small=0)
        mood("S3 只看分位的冰点", first=S.ice_raw_first)
        mood("S3 买人气股", pick=pd.DataFrame(S.popular(), columns=S.codes).reindex(columns=A.codes).fillna(False).to_numpy(bool))
        mood("S3 三日平滑恢复才卖", up=S.recover)
        r = M.run(lo, hi)[0]
        r = r[r["status"] == "ok"]
        path = lib.market_open_path(A.P)
        res["S3 随机平移"] = lib.shift_test(path, A.pos(r["known_date"]) + 1, r["hold"].to_numpy(), int(A.days.searchsorted(lo)), A.last - 25)
        print("S3 随机平移", res["S3 随机平移"])
        for rule in ("probe", "relay", "fade"):
            r = X.run(rot[rot["rule"] == rule], H_SECTOR, rule)
            put(f"S5 {rule}", r, H_SECTOR, extra=hit_stats(r), rule=rule)
        for H in (5, 20):
            put(f"S5 持有 {H} 日", X.run(main_rot, H), H)
        L = S.cycle_leaders()
        brk = np.unique(L["broke"])
        t = S.days.get_indexer(main_rot["known_date"])
        since = t - np.array([brk[brk <= v][-1] if (brk <= v).any() else -999 for v in t])
        inside = (since >= 3) & (since <= 9)
        for n, m in {"总龙头断板后 3–9 日": inside, "其余日子": ~inside}.items():
            r = X.run(main_rot[m], H_SECTOR)
            put(f"S5 {n}", r, H_SECTOR, extra=hit_stats(r), rhythm=n)
        # 同一次冰点：S1 对 S2
        a = E.run(ev["S1"], H_SHORT)
        c = E.run(ev["S2"], H_SHORT)
        a, c = a[a["status"].isin(engine.USED)], c[c["status"].isin(engine.USED)]
        c = c.assign(e=S.days[c["ice"].to_numpy(int)]).groupby(["e", "known_date", "ind"])[["net", "ex"]].mean().groupby(["e", "known_date"]).mean()
        days2 = c.groupby("e").size()
        two, one = c.groupby("e").mean(), a.set_index("known_date")[["net", "ex"]]
        d = one.join(two, lsuffix="1", rsuffix="2", how="inner")
        allE = pd.DatetimeIndex(S.days[S.ice_first & np.asarray(S.days >= SAMPLE)])
        acct = pd.DataFrame({"a1": one["net"].reindex(allE).fillna(0), "a2": (two["net"] * days2 / (ICE_WINDOW + 1)).reindex(allE).fillna(0)})
        res["同一次冰点 S2 对 S1"] = {"n_ice": len(allE), "n_pair": len(d), "S1_net": float(d["net1"].mean()), "S2_net": float(d["net2"].mean()),
                              "diff_ex": float((d["ex2"] - d["ex1"]).mean()), "diff_t": float((d["ex2"] - d["ex1"]).mean() / (d["ex2"] - d["ex1"]).sem()),
                              "S2_better": float((d["ex2"] > d["ex1"]).mean()), "S1_with_theme": float(d["ex1"].mean()),
                              "S1_without_theme": float(one.loc[~one.index.isin(two.index), "ex"].mean()), "n_without": int((~one.index.isin(two.index)).sum()),
                              "account_S1": float(acct["a1"].mean()), "account_S2": float(acct["a2"].mean())}
        print(res["同一次冰点 S2 对 S1"])
        record("同一次冰点 S2 对 S1", H_SHORT, mode, res["同一次冰点 S2 对 S1"], {"which": which})
        record("S3 随机平移", MAX_HOLD, mode, res["S3 随机平移"], {"which": which})
    out.write_text(json.dumps(res, ensure_ascii=False, indent=1, default=float))


if __name__ == "__main__":
    main()
