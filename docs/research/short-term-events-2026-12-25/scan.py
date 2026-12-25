"""L-162. Run with research-py/.venv/bin/python scan.py from this directory."""
from __future__ import annotations

import hashlib
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OLD = HERE.parent / "short-term-theme-2026-12-23"
sys.path[:0] = [str(ROOT / "research-py"), str(OLD)]
from factorlab import store, guard
from factorlab.backtest import cost_model, slippage_model
from factorlab.events import _qcut_rows
from engine import Engine, boot, limit_ratio, WAIT

RULES = [f"E{i}" for i in range(9)] + ["P", "V", "D"]
H = 10
CUT = min(store.lockbox_start("cn"), pd.Timestamp("2023-11-01"))
ITEMS = {"net_income_parent": "profit", "revenue": "sales", "cfo": "cash"}


def report_features(raw):
    """Use exact quarter offsets. Exclude any difference not yet public at decision time."""
    key = ["code", "item", "q"]
    f = raw[raw.report_period.dt.is_quarter_end].copy()
    f["q"] = f.report_period.dt.year * 4 + f.report_period.dt.quarter - 1
    f = f.sort_values(key + ["avail_date", "version"]).drop_duplicates(key)
    f = f[(~f.is_restated) & (f.doc_type == "periodic") &
          (f.announce_rule != "statutory_deadline") & (f.announce_date < f.avail_date) &
          (f.report_period < f.announce_date)].set_index(key).sort_index()
    q = f.index.get_level_values("q").to_numpy()

    def lag(col, k):
        at = pd.MultiIndex.from_arrays([f.index.get_level_values(i) for i in (0, 1)] + [q-k])
        return f[col].reindex(at).to_numpy()

    now = f.avail_date.to_numpy()
    f["single"] = f.value - np.where(q % 4 == 0, 0, lag("value", 1))
    f["known"] = np.where(q % 4 == 0, now, np.maximum(now, lag("avail_date", 1)))
    f["prior"] = lag("single", 4)
    f["delta"] = f.single - f.prior
    f["ready"] = np.maximum(f.known.to_numpy(), lag("known", 4))
    hist = [np.where(lag("ready", k) <= now, lag("delta", k), np.nan) for k in range(8)]
    sd = pd.DataFrame(np.asarray(hist).T).std(axis=1).to_numpy()
    f["score"] = f.delta / np.where((sd > 0) & (np.isfinite(hist).sum(axis=0) >= 6)
                                   & (f.ready <= f.avail_date), sd, np.nan)
    f["prev_score"] = np.where(lag("avail_date", 1) <= now, lag("score", 1), np.nan)
    f.loc[f.known.isna() | (f.known > f.avail_date), "single"] = np.nan
    f = f.reset_index()
    out = f[f.item == "net_income_parent"].copy()
    for item, name in list(ITEMS.items())[1:]:
        other = f[f.item == item].set_index(["code", "q"]).reindex(
            pd.MultiIndex.from_frame(out[["code", "q"]]))
        out[name] = np.where(other.avail_date.to_numpy() <= out.avail_date.to_numpy(),
                             other["single" if name == "cash" else "score"].to_numpy(), np.nan)
    return out


def peer_mean(group, x, minimum=5):
    """Leave one out, group codes must be nonnegative."""
    n = np.bincount(group)[group] - 1
    return (np.bincount(group, weights=x)[group] - x) / np.where(n >= minimum, n, np.nan)


class Market:
    # Reuse L-159 legs without the large disk cache. Mark suspension explicitly.
    legs = Engine.legs

    def __init__(self):
        cols = ["date", "code", "open", "open_adj", "close_adj", "is_st", "is_suspended",
                "volume", "amount", "mcap_float", "ref_close", "industry"]
        raw = pd.read_parquet(store.market_dir("cn") / "prices.parquet", columns=cols,
                              filters=[("date", ">=", pd.Timestamp("2008-01-01")), ("date", "<", CUT)])
        self.days = pd.DatetimeIndex(raw.date.unique()).sort_values()
        self.codes = pd.Index(raw.code.unique()).sort_values()
        i, j = self.days.get_indexer(raw.date), self.codes.get_indexer(raw.code)
        shape = (len(self.days), len(self.codes))
        assert not raw.duplicated(["date", "code"]).any() and self.days[-1] < CUT

        def wide(col, default=np.nan, dtype=float):
            a = np.full(shape, default, dtype=dtype)
            a[i, j] = raw[col].fillna(default).to_numpy(dtype=dtype)
            return a

        raw["industry"] = pd.factorize(raw.industry)[0]
        self.ind = wide("industry", -1, np.int16)
        self.o, self.c, self.cap, self.amt = map(wide, ["open_adj", "close_adj", "mcap_float", "amount"])
        op, ref = wide("open"), wide("ref_close")
        st = wide("is_st", False, bool)
        live = ~wide("is_suspended", True, bool) & (wide("volume") > 0) & (self.c > 0) & (self.o > 0)
        del raw, i, j
        ratio = limit_ratio(self.codes, self.days, st)
        limit = lambda side: np.floor(ref * (1 + side*ratio) * 100 + .500001) / 100
        self.buy = live & (op < limit(1) - .0049)
        sell = live & (op > limit(-1) + .0049)
        self.next_sell = np.full((shape[0]+1, shape[1]), shape[0], np.int32)
        for t in reversed(range(shape[0])):
            self.next_sell[t] = np.where(sell[t], t, self.next_sell[t+1])
        self.close_ff = pd.DataFrame(self.c).ffill().to_numpy()
        self.last = self.days.searchsorted(CUT - pd.Timedelta(days=31), side="right") - 1
        self.rb, self.rs = np.array([cost_model("cn").rates(d) for d in self.days]).T
        self.adv = pd.DataFrame(self.amt).rolling(20, min_periods=10).median().shift(1).to_numpy()
        self.slip = slippage_model("cn").rate(self.adv)
        elig = live & ~st & (self.adv >= 3e6) & (self.cap > 0) & (np.cumsum(self.c > 0, axis=0) >= 120)
        for k in range(shape[0]):
            if elig[k].sum() > 50:
                elig[k] &= self.cap[k] >= np.quantile(self.cap[k, elig[k]], .3)
        r20 = pd.DataFrame(self.c).pct_change(20, fill_method=None).to_numpy()
        a, b = _qcut_rows(self.cap, elig), _qcut_rows(r20, elig)
        self.group = 5 * (a-1) + b-1
        self.pool = elig & (a > 0) & (b > 0) & (self.ind >= 0)
        self.explore = self.codes.isin(guard.split_codes(self.codes, "explore"))


def signals(m):
    raw = pd.read_parquet(store.market_dir("cn") / "fin_pit.parquet",
                          filters=[("avail_date", "<", CUT), ("item", "in", list(ITEMS))])
    f = report_features(raw)
    f["t"], f["j"] = m.days.searchsorted(f.avail_date), m.codes.get_indexer(f.code)
    f = f[f.j >= 0].sort_values("q").drop_duplicates(["t", "j"], keep="last")
    reports = {t: z for t, z in f.groupby("t")}
    last = np.full(len(m.codes), -100)
    events = []
    for t in range(m.days.searchsorted("2010-01-04")-5, m.days.searchsorted("2023-08-15", side="right")):
        z = reports.get(t)
        if z is not None:
            last[z.j] = t
        if m.days[t] < pd.Timestamp("2010-01-04"):
            continue
        assert t + 2 + H + WAIT <= m.last
        j = np.flatnonzero(m.pool[t])
        g = m.ind[t, j]
        r = m.c[t] / m.c[t-1] - 1
        market = np.nanmean(r[j])
        r5 = m.c[t, j] / m.c[t-5, j] - 1
        ok = np.isfinite(r5)
        rel = np.full(len(j), np.nan)
        rel[ok] = r5[ok] - peer_mean(g[ok], r5[ok], 9)
        quiet = (t-last[j] >= 5) & np.isfinite(rel)
        v = m.amt[t, j] / m.adv[t, j]
        masks = {"V": j[quiet & (rel <= -.08) & (v >= 2)], "D": j[quiet & (rel <= -.08) & (v <= .6)]}
        if z is not None:
            base = z[m.pool[t, z.j] & (z.score > 1)]
            diff = r[base.j] - market
            flags = [np.ones(len(base), bool), base.sales > 1, (base.single > 0) & (base.cash >= base.single),
                     base.prev_score > 1, (base.single > 0) & (base.prior < 0),
                     np.full(len(base), len(z) >= 100), np.full(len(base), abs(market) >= .02),
                     np.abs(diff) <= .01, diff >= .03]
            masks.update({f"E{k}": base.j.to_numpy()[flag] for k, flag in enumerate(flags)})
            bad = z.j[m.pool[t, z.j] & (z.score < -1) & (r[z.j] - market <= -.03)]
            leaders = [m.ind[t, x] for x in bad
                       if (m.cap[t, j[g == m.ind[t, x]]] > m.cap[t, x]).sum() < 3]
            masks["P"] = j[quiet & np.isin(g, leaders) & (r[j] - market <= -.02)]
        for rule, stocks in masks.items():
            if len(stocks):
                events.append(pd.DataFrame({"t": t, "j": stocks, "rule": rule}))
    return pd.concat(events, ignore_index=True)


def price(m, events):
    rows = []
    for t, e in events.groupby("t"):
        j = np.flatnonzero(m.pool[t])
        x = pd.DataFrame(index=j)
        for delay in (0, 1):
            k = t + delay
            gross, net, stress, status = m.legs(k, j, k+1+H)
            assert np.isfinite(net).all() and not (status == 3).any()
            if delay == 0:
                x["gross"], x["net"], x["stress"], x["status"] = gross, net, stress, status
            for key, groups in [("size", m.group), ("sector", m.ind)]:
                edge = net - peer_mean(groups[t, j], gross)
                x[key + ("_late" if delay else "")] = edge
        rows.append(e.join(x, on="j", validate="m:1"))
    out = pd.concat(rows, ignore_index=True)
    out["day"] = m.days[out.t]
    out["explore"] = m.explore[out.j]
    assert not out.duplicated(["t", "j", "rule"]).any() and out.net.notna().all()
    return out


def holm(ps):
    order = sorted(ps, key=ps.get)
    return dict(zip(order, np.minimum(1., np.maximum.accumulate(
        [ps[k] * (len(ps)-i) for i, k in enumerate(order)]))))


def describe(e, cal, base):
    days = e.groupby("day")
    d = days[["gross", "net", "size", "sector"]].mean()
    result = dict(n=len(e), days=len(d), no_fill=int((e.status == 1).sum()), stuck=int((e.status == 2).sum()),
                  gross=d.gross.mean(), net=d.net.mean(), win=(e.loc[e.status != 1, "net"] > 0).mean(),
                  median=e.net.median(), by_year=d.groupby(d.index.year).mean().to_dict("index"))
    for col in ["size", "sector"]:
        u = d[col]
        stats = boot(u, pd.Series(1., index=u.index), cal, H)
        stats.update(before=u[u.index.year < 2017].mean(), after=u[u.index.year >= 2017].mean(),
                     no2015=u[u.index.year != 2015].mean(), no_top10=u.drop(u.nlargest(10).index).mean(),
                     pooled=e[col].mean(), exp=e[e.explore].groupby("day")[col].mean().mean(),
                     val=e[~e.explore].groupby("day")[col].mean().mean(),
                     late=days[col+"_late"].mean().mean(),
                     slip2=(e[col]+e.stress-e.net).groupby(e.day).mean().mean(),
                     loss=(e[col]-(1+e.net)*(e.status == 2)).groupby(e.day).mean().mean())
        result[col] = stats
    if base is not None:
        other = base[~base.set_index(["t", "j"]).index.isin(e.set_index(["t", "j"]).index)]
        gap = (d.net - other.groupby("day").net.mean()).dropna()
        result["extra"] = boot(gap, pd.Series(1., index=gap.index), cal, H) if len(gap) else None
    return result


def evaluate(priced, cal):
    data = priced.dropna(subset=["size", "sector"])
    base = data[data.rule == "E0"]
    out = {}
    for rule in RULES:
        e = data[data.rule == rule]
        if e.empty:
            out[rule] = dict(n=0, days=0, p=1., screen=False)
            continue
        x = describe(e, cal, base if rule in RULES[1:9] else None)
        x["signals"] = int((priced.rule == rule).sum())
        controls = [x["size"], x["sector"]]
        x["p"] = max(s["p_boot"] or 1. for s in controls)
        keys = ["before", "after", "no2015", "no_top10", "pooled", "exp", "val", "late", "slip2", "loss"]
        x["screen"] = bool(x["days"] >= 100 and x["n"] >= .9*x["signals"] and x["net"] > 0 and
                           all(s["mean"] >= .0025 and (s["t_hac"] or 0) >= 3 and
                               all(s[k] > 0 for k in keys) for s in controls))
        out[rule] = x
    for k, p in holm({k: x["p"] for k, x in out.items()}).items():
        out[k].update(holm=p, candidate=bool(out[k]["screen"] and p <= .05))
    return out


def save(out):
    # JSON null for undefined subgroup means, never NaN.
    def clean(v):
        if isinstance(v, dict):
            return {k: clean(x) for k, x in v.items()}
        return None if isinstance(v, float) and not np.isfinite(v) else v
    (HERE/"results.json").write_text(json.dumps(clean(out), indent=2, allow_nan=False, default=float)+"\n")


if __name__ == "__main__":
    paths = [HERE/"PLAN.md", HERE/"scan.py", OLD/"engine.py"]
    subprocess.run(["git", "diff", "--exit-code", "HEAD", "--", *paths], cwd=ROOT, check=True)
    subprocess.run(["git", "ls-files", "--error-unmatch", *paths], cwd=ROOT, check=True)
    tag = subprocess.check_output(["git", "log", "-1", "--format=%H", "--", *paths], cwd=ROOT, text=True).strip()
    print("Loading", tag, flush=True)
    m = Market()
    print("Market", m.days[[0, -1]], len(m.codes), flush=True)
    ev = signals(m)
    print(ev.rule.value_counts(), flush=True)
    priced = price(m, ev)
    out = evaluate(priced, m.days)
    save(dict(frozen=tag, sha256=hashlib.sha256(b"".join(p.read_bytes() for p in paths)).hexdigest(),
              last_signal=str(priced.day.max().date()), last_allowed_exit=str(m.days[m.last].date()), rules=out))
