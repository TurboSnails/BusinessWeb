"""L-161 股票部分：T1 首板次日低开低吸、B 要买等开盘（主检验）；B 卖单、财报跳空、炸板高开（只报告）。
用法（research-py 目录，PYTHONPATH=.）：.venv/bin/python ../docs/research/short-term-scan-2026-12-23/run_stock.py [--blind]
--blind：把逐笔差值去均值后随机打乱，只看流程与笔数。"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent / "short-term-theme-2026-12-23")]
import engine  # noqa: E402
from common_scan import BLIND, LO, SPLIT, finish_file, frozen, daily, stats  # noqa: E402
from factorlab import store  # noqa: E402
from factorlab.guard import split_codes  # noqa: E402
from nnctrl import FEATS, NNControl  # noqa: E402
from signals import Signals  # noqa: E402

MAXH, H_LIT = 5, 10


class Ctx:
    def __init__(self):
        self.E = E = engine.Engine("all")
        self.S, self.K = Signals(), NNControl(E)
        P, (self.T, self.N) = E.P, E.o.shape
        self.lu = P.close_limit_up
        ref = store.load_panel("cn", ["ref_close"])["ref_close"].reindex(index=P.days, columns=P.codes).to_numpy(float)
        nx = lambda a, fill=np.nan: np.vstack([a[1:], np.full((1, self.N), fill)])
        with np.errstate(invalid="ignore", divide="ignore"):
            self.low = {q: nx(P.open <= np.floor(ref * (1 - q) * 100 + 1e-6) / 100 + 1e-6, 0).astype(bool) & np.isfinite(nx(E.o)) for q in (0.02, 0.03)}
            self.opens = np.isfinite(nx(E.o))                              # t+1 有开盘价（没停牌）
            self.high = nx(P.open >= ref * 1.02, 0).astype(bool) & np.isfinite(nx(E.o))
            prev = np.vstack([np.full((1, self.N), np.nan), E.close_ff[:-1]])
            self.r1 = P.close_adj / prev - 1
            self.jump, self.body = E.o / prev - 1, P.close_adj / E.o - 1
            c = pd.DataFrame(E.close_ff)
            lo60, hi60 = c.rolling(60).min().to_numpy(), c.rolling(60).max().to_numpy()
            self.pos60 = (E.close_ff - lo60) / (hi60 - lo60)
            self.touch = (E.high / E.adj >= E.up - 0.0049) & ~self.lu
        self.ld = P.close_adj / E.adj <= E.dn + 0.0049                      # 收盘封跌停（复权价折回原价）
        fb = pd.DataFrame(self.S.first_board(), columns=self.S.codes).reindex(columns=E.codes).eq(True).to_numpy()
        off = int(E.pos([self.S.days[0]])[0])
        self.fb = np.zeros((self.T, self.N), bool)
        self.fb[off:off + len(fb)] = fb
        self.seg = (np.asarray(E.days >= LO) & (np.arange(self.T) + 1 + H_LIT + engine.WAIT + 1 <= E.last))[:, None]
        self.half = np.isin(E.codes, split_codes(P.codes, "explore"))

    def hold(self, t, j, most=MAXH):
        """不板就走：买入日起第一个收盘没封涨停的日子，下一交易日开盘卖；最长 most 日。"""
        h = np.full(len(t), most)
        for k in range(most - 1, -1, -1):
            h = np.where(self.lu[np.minimum(t + 1 + k, self.T - 1), j], h, k + 1)
        return h

    def trades(self, m, hold, ctrls: dict, slip2=False) -> pd.DataFrame:
        t, j = np.where(m & self.E.P.elig & self.seg)
        h = hold(t, j) if callable(hold) else np.full(len(t), hold)
        g, n1, n2, st = self.E.legs(t, j, t + 1 + h)
        assert (st != 3).all()
        e = pd.DataFrame({"t": t, "j": j, "day": self.E.days[t], "hold": h, "st": st, "gross": g, "net": n2 if slip2 else n1, "net2": n2, "exp": self.half[j]})
        for name, kw in ctrls.items():
            c = self.K.control(t, j, h, **kw)
            e[f"ctrl_{name}"], e[f"dist_{name}"], e[f"pool_{name}"] = c["ctrl"], c["dist"], c["pool"]
            e[f"ex_{name}"] = e["net"] - c["ctrl"]
            e[f"ex2_{name}"] = e["net2"] - c["ctrl"]
        return e


def report(e: pd.DataFrame, cal, H, names) -> dict:
    out = {"n": len(e), "days": int(e["day"].nunique()), "fill": float((e["st"] != 1).mean()), "gross": float(daily(e, "gross").mean()), "net": float(daily(e, "net").mean()), "net_median": float(e["net"].median()), "win": float((e["net"] > 0).mean()), "hold": float(e["hold"].mean())}
    for n in names:
        out[n] = stats(e, f"ex_{n}", cal, H, f"ex2_{n}") | {"dist": float(e[f"dist_{n}"].mean()), "ctrl": float(daily(e, f"ctrl_{n}").mean())}
    return out


def t1(C: Ctx, cal) -> tuple[dict, dict]:
    two = {"near": dict(gap=True), "low": dict(gap=True, cand=~C.lu & C.low[0.02], fit=~C.lu)}
    m = C.fb & C.low[0.02]
    e = C.trades(m, C.hold, two)
    main = report(e, cal, MAXH, two)
    # 同一批日子上再报主对照；买入当天与隔夜两段
    both = e[e["ex_low"].notna()]
    main["near_on_low_days"] = stats(both, "ex_near", cal, MAXH)
    o, c = C.E.o, C.E.close_ff
    t, j = e["t"].to_numpy(), e["j"].to_numpy()
    main["buy_day_open_to_close"] = float((c[t + 1, j] / o[t + 1, j] - 1).mean())
    # 账户口径：每个信号日最多动用两成本金，平均挂到当天全部合格首板上，没成交的闲着
    nb = (C.fb & C.E.P.elig).sum(1)[t]
    n_cal = len(cal)
    main["account"] = {"deployed": float((1 / nb).sum() / len(np.unique(np.where(C.fb & C.E.P.elig & C.seg)[0]))), "ann_simple": float((0.2 * e["net"] / nb).sum() / n_cal * 242)}
    rep = {"T1 固定拿 1 日": report(C.trades(m, 1, two), cal, 1, two), "T1 60 日位置 ≤ 0.5": report(C.trades(m & (C.pos60 <= 0.5), C.hold, two), cal, MAXH, two),
           "T1 低开 ≥ 3%": report(C.trades(C.fb & C.low[0.03], C.hold, {"near": two["near"], "low": dict(gap=True, cand=~C.lu & C.low[0.03], fit=~C.lu)}), cal, MAXH, two),
           "没低开的首板（参照）": report(C.trades(C.fb & ~C.low[0.02] & C.opens, C.hold, {"near": dict(gap=True)}), cal, MAXH, ["near"]),
           "炸板次日高开 ≥ 2%（滑点翻倍）": report(C.trades(C.touch & C.high, C.hold, {"near": dict(gap=True)}, slip2=True), cal, MAXH, ["near"])}
    return main, rep


def timing(C: Ctx, cal) -> tuple[dict, dict]:
    """B：收跌 ≥ 1% 的大票，次日开盘买比当天收盘买省多少（百分点，正数为省）。第二对照：收涨 ≥ 1%、没涨停的同类。"""
    E, P = C.E, C.E.P
    codes = np.asarray(E.codes, str)
    sh, sz = np.char.startswith(codes, "6"), np.char.startswith(codes, "0") | np.char.startswith(codes, "3")
    auction = sz[None, :] | (sh[None, :] & np.asarray(E.days >= "2018-08-20")[:, None])
    old = sh[None, :] & np.asarray(E.days < "2018-08-20")[:, None]
    big = P.elig & (P.adv >= 2e8) & C.seg & np.isfinite(C.r1)
    dn, up = big & (C.r1 <= -0.01) & ~C.ld, big & (C.r1 >= 0.01) & ~C.lu
    live = np.isfinite(E.o) & np.isfinite(P.close_adj)
    nxt = np.full((C.T + 1, C.N), C.T, np.int32)                          # ≥ i 的第一个有成交的交易日
    for i in range(C.T - 1, -1, -1):
        nxt[i] = np.where(live[i], i, nxt[i + 1])

    def tab(m):
        t, j = np.where(m)
        k = nxt[t + 1, j]
        ok = k <= E.last
        t, j, k = t[ok], j[ok], k[ok]
        return pd.DataFrame({"day": E.days[t], "j": j, "buy": 1 - E.o[k, j] / P.close_adj[t, j], "sell": P.close_adj[k, j] / E.o[k, j] - 1,
                             "wait": k - t, "top": P.open[k, j] >= E.up[k, j] - 0.0049, "exp": C.half[j]})

    def one(a, b, col):
        """逐日平均；两组当天都要 ≥ 20 只。"""
        n = lambda x: x.groupby("day")[col].agg(["mean", "size"]).query("size >= 20")["mean"]
        x, y = n(a), n(b)
        d = pd.DataFrame({"day": x.index, "save": x.to_numpy(), "exp": True})
        d["diff"] = d["save"] - y.reindex(x.index).to_numpy()
        out = {"n": len(a), "days": len(d), "save": stats(d, "save", cal, 1), "diff": stats(d, "diff", cal, 1), "save_on_diff_days": float(d.loc[d["diff"].notna(), "save"].mean()), "save_on_other_days": float(d.loc[d["diff"].isna(), "save"].mean()), "control": float(y.mean()), "worst5": float(d["save"].quantile(.05)), "best5": float(d["save"].quantile(.95))}
        for nm, f in (("探索代码", True), ("验证代码", False)):
            xs, ys = n(a[a["exp"] == f]), n(b[b["exp"] == f])
            out[nm] = {"save": float(xs.mean()), "diff": float((xs - ys.reindex(xs.index)).mean())}
        for nm, (lo, hi) in {"2010–2016": ("2010", "2017"), "2017 起": ("2017", "2024"), "2018-08-20 起": ("2018-08-20", "2024")}.items():
            s = d[(d["day"] >= pd.Timestamp(lo)) & (d["day"] < pd.Timestamp(hi))]
            out[nm] = {"save": float(s["save"].mean()), "diff": float(s["diff"].mean())}
        return out
    a, b = tab(dn & auction), tab(up & auction)
    if BLIND:
        rng = np.random.default_rng(1)
        for x in (a, b):
            for c in ("buy", "sell"):
                x[c] = rng.permutation(x[c].to_numpy() - x[c].mean())
    main = one(a, b, "buy") | {"halted": float((a["wait"] > 1).mean()), "open_limit_up": float(a["top"].mean())}
    if BLIND:
        return main, {}
    return main, {"B 卖单：次日收盘卖对开盘卖": one(a, b, "sell"), "B 买单：沪市 2018-08-20 前": one(tab(dn & old), tab(up & old), "buy"), "B 买单：全部股票不分涨跌": {"save": float(daily(tab(big & auction), "buy").mean())}}


def earnings(C: Ctx, cal) -> dict:
    """文献 1（只报告）：财报 SUE > 1、公告日当天跳空 ≥ 2% 且收阳、没封涨停；次日开盘买，拿 10 日。"""
    E, P = C.E, C.E.P
    a0 = pd.read_parquet(store.market_dir("cn") / "fin_pit.parquet", filters=[("item", "==", "net_income_parent"), ("avail_date", "<", store.lockbox_start("cn"))])
    for k in ("report_period", "announce_date", "avail_date"):
        a0[k] = pd.to_datetime(a0[k])
    f = a0[a0.report_period.dt.is_quarter_end].sort_values(["code", "report_period", "avail_date", "version"]).drop_duplicates(["code", "report_period"])
    f["y"], f["q"] = f.report_period.dt.year, f.report_period.dt.quarter
    at = lambda c, dy, dq: f.set_index(["code", "y", "q"])[c].reindex(pd.MultiIndex.from_arrays([f.code, f.y + dy, f.q + dq])).to_numpy()
    f["single"] = np.where(f.q == 1, f.value, f.value - at("value", 0, -1))
    f["diff"] = f.single - at("single", -1, 0)
    f["sue"] = f["diff"] / f.groupby("code")["diff"].transform(lambda s: s.rolling(8, min_periods=6).std())
    clean = ~f.is_restated.astype(bool) & (f.doc_type.astype(str) == "periodic") & (f.announce_rule.astype(str) != "statutory_deadline")

    def mark(x):
        m, x = np.zeros((C.T, C.N), bool), x[x.code.isin(P.col)]
        i = E.days.searchsorted(pd.DatetimeIndex(x.announce_date))
        m[i[i < C.T], x.code.map(P.col).to_numpy(int)[i < C.T]] = True
        return m
    ann = mark(a0)
    quiet = ~ann & ~np.vstack([np.zeros((1, C.N), bool), ann[:-1]])
    m = mark(f[clean & (f.sue > 1)]) & (C.jump >= .02) & (C.body >= 0) & ~C.lu
    C.K.X["jump"], C.K.X["body"] = C.jump, C.body
    two = {"near": dict(cand=~C.lu, fit=~C.lu), "quiet": dict(cand=~C.lu & quiet, fit=~C.lu & quiet, feats=("size", "r5", "r20", "tov", "jump", "body"))}
    return report(C.trades(m, H_LIT, two), cal, H_LIT, two)


def main() -> None:
    tag = "BLIND" if BLIND else frozen()
    C = Ctx()
    cal = C.E.days[np.where(C.seg[:, 0])[0]]
    a, ra = t1(C, cal)
    b, rb = timing(C, cal)
    finish_file("stock", {"tag": tag, "last_signal": str(cal[-1].date()), "T1": a, "B": b, "report": ra | rb | {"财报超预期 + 跳空，拿 10 日": earnings(C, cal)}})


if __name__ == "__main__":
    main()
