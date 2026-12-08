"""R17「看得见成本和锁定期的主力」：三条判定假设 + 只报告项。用法（research-py 目录）：
    PYTHONPATH=. uv run python ../docs/research/zhuli-footprint-2026-12-08/R17_run.py <explore|validate> [main|report|count]
main = 三个判定试验（PLAN 第二、三节）；report = 只报告项（PLAN 第四节）；count = 只数事件个数（不算任何收益，冻结前可跑）。
validate 只跑 main，且只跑一次。结果写到同目录 results-<mode>-<which>.json，每个试验记入 factor-ledger/cn.jsonl（族 R17-footprint）。
"""
import hashlib
import json
import re
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from factorlab import store
from factorlab.evaluate import nw_tstat
from factorlab.events import EventPanel, record, summarize

HERE = Path(__file__).resolve().parent
DATA = store.market_dir("cn")
SIG_SRC = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
FAMILY = "R17-footprint"
SPLIT = pd.Timestamp("2017-02-01")   # 分段点（2017-02 再融资新规）
MIN_EX = {"H1": 0.005, "H2": 0.010, "H3": 0.010}
H1_WAYS = ("特定对象调研", "现场参观", "实地调研", "现场调研")   # 调研方式字段是多值文本，按「包含」匹配


# ------------------------------------------------------------------ 公共
def tpos(P: EventPanel, dates) -> np.ndarray:
    """最后一个 ≤ date 的交易日下标。"""
    return P.days.searchsorted(pd.to_datetime(pd.Series(dates)).to_numpy(), side="right") - 1


def _close_raw(P: EventPanel) -> np.ndarray:
    if not hasattr(P, "_close_raw"):
        P._close_raw = store.load_panel("cn", ["close"])["close"].reindex(index=P.days, columns=P.codes).to_numpy(float)
    return P._close_raw


# ------------------------------------------------------------------ H1 冷门基金调研
def jgdy_events_all() -> pd.DataFrame:
    ev = pd.read_parquet(DATA / "jgdy_event.parquet")
    ev = ev[ev["is_source"].astype(str) == "1"].copy()
    ev["code"] = ev["code"].astype(str).str.zfill(6)
    return ev


def h1_events(P: EventPanel, ways=H1_WAYS, min_fund=3, max_lag=5, max_prior=1, look=250, dedupe=60,
              start="2015-01-01", shift_days=0) -> pd.DataFrame:
    ev = jgdy_events_all()
    ev = ev[ev["code"].str[:2].isin(["00", "30"])]
    ev = ev.dropna(subset=["ann_date"]).sort_values(["code", "ann_date", "survey_start"])
    # 同一股票同一公告日的多条调研合并：公告日 t 的「本次」= 当日公告的全部调研
    day = ev.groupby(["code", "ann_date"], as_index=False).agg(
        n_fund=("n_fund", "sum"), ann_lag_days=("ann_lag_days", "max"),
        way_ok=("way", lambda s: bool(s.fillna("").str.contains("|".join(ways)).any())), n_events=("n_org", "size"))
    day["ti"] = tpos(P, day["ann_date"])
    rows = []
    for code, d in day.groupby("code", sort=False):
        ti = d["ti"].to_numpy()
        last_trig = -10**9
        for k in range(len(d)):
            r = d.iloc[k]
            if r["ann_date"] < pd.Timestamp(start) or ti[k] < look:
                continue
            prior = int(((ti[:k] >= ti[k] - look) & (ti[:k] < ti[k])).sum())   # 前 look 个交易日内公告过调研的天数
            ok = (r["way_ok"] and r["n_fund"] >= min_fund and 0 <= r["ann_lag_days"] <= max_lag and prior <= max_prior)
            if ok and ti[k] - last_trig >= dedupe:
                rows.append({"code": code, "known_date": r["ann_date"], "n_fund": int(r["n_fund"]), "prior": prior,
                             "ann_lag_days": r["ann_lag_days"]})
                last_trig = ti[k]
    out = pd.DataFrame(rows)
    if shift_days and len(out):   # 稳健性：推迟 shift_days 个交易日
        t = tpos(P, out["known_date"]) + shift_days
        out = out[t < len(P.days)].copy()
        out["known_date"] = P.days[t[t < len(P.days)]]
    return out


# ------------------------------------------------------------------ H2 定增破发临近解禁
ASSET_PAT = re.compile(r"重组管理办法|市场参考价|购买资产|资产购买|发行股份购买|吸收合并|换股")


def n_subs(obj) -> float:
    """认购对象个数：有「等 N 名」用 N，否则数逗号 / 顿号分隔的名单。"""
    t = str(obj or "")
    m = re.search(r"等\s*(\d+)\s*名", t)
    if m:
        return float(m.group(1))
    items = [x for x in re.split(r"[,，、;；]", t) if x.strip() and x.strip() != "None"]
    return float(len(items)) if items else np.nan


def seo_base(min_subs=3) -> pd.DataFrame:
    s = pd.read_parquet(DATA / "seo.parquet")
    s = s[s["seo_type"] == "定向增发"].copy()
    txt = s["issue_way"].astype(str) + " " + s["price_principle"].astype(str)
    s["asset_deal"] = txt.str.contains(ASSET_PAT)
    s = s[~s["asset_deal"]]
    s["n_subs"] = s["issue_object"].map(n_subs)
    if min_subs:
        s = s[s["n_subs"] >= min_subs]
    s = s.dropna(subset=["listing_date", "issue_price", "lockin_min_months"])
    s = s[s["lockin_min_months"] > 0]
    s["unlock_date"] = [d + pd.DateOffset(months=int(round(m))) for d, m in zip(s["listing_date"], s["lockin_min_months"])]
    return s


def h2_events(P: EventPanel, before=60, thr=0.95, min_subs=3, first_break=False, major_min=None) -> pd.DataFrame:
    s = seo_base(min_subs)
    if major_min is not None:
        s = s[s.get("major_holder_ratio", pd.Series(np.nan, index=s.index)).fillna(0) >= major_min]
    close_raw = _close_raw(P)
    adjf = P.close_adj / close_raw
    adjf_ff = pd.DataFrame(adjf).ffill().to_numpy()
    rows = []
    for r in s.itertuples():
        if r.code not in P.col:
            continue
        j = P.col[r.code]
        li = int(P.days.searchsorted(r.listing_date))          # 新增股份上市日（或之后第一个交易日）
        ui = int(P.days.searchsorted(r.unlock_date))           # 推算解禁日（或之后第一个交易日）
        if ui >= len(P.days) or li >= len(P.days):
            continue
        base = r.issue_price * adjf_ff[li, j]                  # 复权发行价（与 close_adj 同口径）
        if not np.isfinite(base):
            continue
        if not first_break:
            ti = ui - before
            if ti <= li:
                continue
            c = P.close_adj[ti, j]
            if np.isfinite(c) and c <= thr * base:
                rows.append({"code": r.code, "known_date": P.days[ti], "ratio": c / base, "unlock": P.days[ui],
                             "listing": P.days[li], "major": getattr(r, "major_holder_ratio", np.nan)})
        else:   # 上市后、距解禁 ≥ before 个交易日内首次跌破
            seg = P.close_adj[li + 1: ui - before + 1, j]
            hit = np.where(np.isfinite(seg) & (seg <= thr * base))[0]
            if len(hit):
                ti = li + 1 + int(hit[0])
                rows.append({"code": r.code, "known_date": P.days[ti], "ratio": P.close_adj[ti, j] / base,
                             "unlock": P.days[ui], "listing": P.days[li], "major": getattr(r, "major_holder_ratio", np.nan)})
    return pd.DataFrame(rows)


# ------------------------------------------------------------------ H3 员工持股买完贴近成本
def esop_complete(min_lock=12) -> pd.DataFrame:
    e = pd.read_parquet(DATA / "esop_event.parquet")
    e = e[(e["kind"] == "complete") & e["text_parsed"].fillna(False).astype(bool)].copy()
    src = e["stock_source"].fillna("")
    e = e[src.str.contains("二级市场") & ~src.str.contains("回购|定增|股东转让")]
    e = e[~e["title"].astype(str).str.contains("非交易过户")]   # 标题为非交易过户的多为回购股份划转（核对样本 i=77）
    e = e[(e["lock_months"] >= min_lock) & (e["avg_price"] > 0)]
    e["code"] = e["code"].astype(str).str.zfill(6)
    # 同一计划可能多次发完成公告：同股票 120 个自然日内只取第一条
    e = e.sort_values(["code", "ann_date"])
    keep, last = [], {}
    for idx, r in e.iterrows():
        if r["code"] in last and (r["ann_date"] - last[r["code"]]).days < 120:
            continue
        keep.append(idx); last[r["code"]] = r["ann_date"]
    return e.loc[keep]


def h3_events(P: EventPanel, lo=0.85, hi=1.05, min_lock=12) -> pd.DataFrame:
    e = esop_complete(min_lock)
    close_raw = _close_raw(P)
    rows = []
    for r, ti in zip(e.itertuples(), tpos(P, e["ann_date"])):
        if r.code not in P.col or ti < 0:
            continue
        c = close_raw[ti, P.col[r.code]]
        if not np.isfinite(c):
            continue
        x = c / r.avg_price
        if (lo is None or x >= lo) and (hi is None or x <= hi):
            rows.append({"code": r.code, "known_date": r.ann_date, "px_vs_cost": x, "lock_months": r.lock_months})
    return pd.DataFrame(rows)


# ------------------------------------------------------------------ 只报告：员工持股草案、股权激励草案（公告日）
def first_drafts(path: str, kinds=("draft", "draft_summary")) -> pd.DataFrame:
    a = pd.read_parquet(DATA / path)
    a = a[a["kind"].isin(kinds)].copy()
    a["code"] = a["code"].astype(str).str.zfill(6)
    a = a.sort_values(["code", "ann_date"])
    keep, last = [], {}
    for idx, r in a.iterrows():   # 同股票 180 个自然日内只取第一条（草案与摘要同日发布）
        if r["code"] in last and (r["ann_date"] - last[r["code"]]).days < 180:
            continue
        keep.append(idx); last[r["code"]] = r["ann_date"]
    return a.loc[keep, ["code", "ann_date"]].rename(columns={"ann_date": "known_date"}).reset_index(drop=True)


# ------------------------------------------------------------------ 第 3 关：特征调整（波动、换手、动量、60 日涨跌）
_CHAR = {}


def characteristics(P: EventPanel) -> dict:
    if _CHAR:
        return _CHAR
    pan = store.load_panel("cn", ["close_adj", "turnover"])
    close = pan["close_adj"].reindex(index=P.days, columns=P.codes)
    turn = pan["turnover"].reindex(index=P.days, columns=P.codes)
    r = close.pct_change(fill_method=None)
    raw = {"vol_60d": r.rolling(60, min_periods=40).std(),
           "turnover_20d": turn.rolling(20, min_periods=10).mean(),
           "mom_12_1": close.shift(21) / close.shift(252) - 1,
           "ret_60d": close / close.shift(60) - 1}
    for k, v in raw.items():
        a = np.where(P.elig, v.to_numpy(float), np.nan)
        _CHAR[k] = pd.DataFrame(a, index=P.days, columns=P.codes).rank(axis=1, pct=True).to_numpy() - 0.5
    return _CHAR


def adjusted_t(P: EventPanel, res: pd.DataFrame, H: int, col: str = "ex_net") -> dict:
    ok = res[res["status"] == "ok"].dropna(subset=[col]).copy()
    ch = characteristics(P)
    ti = P.days.get_indexer(ok["t"])
    j = ok["code"].map(P.col).to_numpy(int)
    X = np.column_stack([ch[k][ti, j] for k in ch])
    good = np.isfinite(X).all(axis=1)
    ok, X = ok[good], X[good]
    if len(ok) < 30:
        return {"n": int(len(ok)), "note": "样本不足"}
    y = ok[col].to_numpy(float)
    A = np.column_stack([np.ones(len(y)), X])
    beta, *_ = np.linalg.lstsq(A, y, rcond=None)
    ok["adj"] = y - X @ beta[1:]
    d = ok.groupby("t")["adj"].mean().sort_index()
    return {"n": int(len(ok)), "adj_mean": float(ok["adj"].mean()), "adj_t_nw": float(nw_tstat(d.to_numpy(), lag=max(H, 1))),
            "betas": dict(zip(ch.keys(), map(float, beta[1:])))}


# ------------------------------------------------------------------ 日历时间组合 vs 影子组合（同 R16_exit.portfolio 口径）
def portfolio(P: EventPanel, res: pd.DataFrame) -> dict:
    ok = res[res["status"] == "ok"].dropna(subset=["ctrl"])
    if len(ok) < 30:
        return {"note": "样本不足"}
    close_ff = pd.DataFrame(P.close_adj).ffill().to_numpy()
    open_ff = np.where(np.isfinite(P.open_adj), P.open_adj, close_ff)
    T = int(P.days.searchsorted(P.last_exit, side="right"))
    s, n, sc, nc = np.zeros(T), np.zeros(T), np.zeros(T), np.zeros(T)
    for r in ok.itertuples():
        ie, ix, j, ti = int(P.days.get_loc(r.entry)), int(P.days.get_loc(r.exit)), P.col[r.code], int(P.days.get_loc(r.t))
        if ix <= ie or ix >= T:
            continue
        b, _ = P.costs.rates(P.days[ie]); _, sr = P.costs.rates(P.days[ix])
        b += float(P.slip.rate(np.array([P.adv[ie, j]]))[0]); sr += float(P.slip.rate(np.array([P.adv[ix, j]]))[0])
        c = close_ff[:, j]
        days = np.arange(ie, ix)    # 持有日 ie..ix-1；ix 当日开盘卖出，收益记在 ix-1 → ix 开盘
        rets = np.empty(ix - ie)
        rets[0] = (c[ie] / P.open_adj[ie, j]) * (1 - b) - 1
        if ix - ie > 1:
            rets[1:] = c[ie + 1: ix] / c[ie: ix - 1] - 1
        rets[-1] = (1 + rets[-1]) * (open_ff[ix, j] / c[ix - 1]) * (1 - sr) - 1 if ix - ie > 1 else \
            (open_ff[ix, j] / P.open_adj[ie, j]) * (1 - b) * (1 - sr) - 1
        s[days] += np.nan_to_num(rets); n[days] += 1
        sq, rq = int(r.size_q), int(r.ret_q)
        mem = np.where(P.elig[ti] & (P.size_q[ti] == sq) & (P.ret_q[ti] == rq) & P.can_buy[ie])[0]
        if len(mem) >= 5:
            cm = close_ff[:, mem]
            cr = np.empty((ix - ie, len(mem)))
            cr[0] = cm[ie] / P.open_adj[ie, mem] - 1
            if ix - ie > 1:
                cr[1:] = cm[ie + 1: ix] / cm[ie: ix - 1] - 1
                cr[-1] = (1 + cr[-1]) * (open_ff[ix, mem] / cm[ix - 1]) - 1
            else:
                cr[0] = open_ff[ix, mem] / P.open_adj[ie, mem] - 1
            sc[days] += np.nanmean(cr, axis=1); nc[days] += 1
    first = int(np.argmax(n > 0))
    idx = P.days[first:T]
    pr = pd.Series(np.where(n > 0, s / np.maximum(n, 1), 0.0)[first:T], idx)
    sh = pd.Series(np.where(nc > 0, sc / np.maximum(nc, 1), 0.0)[first:T], idx)

    def st(x):
        nav = (1 + x).cumprod()
        yrs = len(x) / 244
        return {"cagr": float(nav.iloc[-1] ** (1 / yrs) - 1), "maxdd": float((nav / nav.cummax() - 1).min()),
                "vol": float(x.std() * np.sqrt(244))}
    ex = pr - sh
    return {"start": str(idx[0].date()), "end": str(idx[-1].date()), "strategy": st(pr), "shadow": st(sh),
            "invested_share": float((n[first:T] > 0).mean()), "avg_positions": float(n[first:T][n[first:T] > 0].mean()),
            "vs_shadow": {"ann_mean_diff": float(ex.mean() * 244), "t_nw": float(nw_tstat(ex.to_numpy(), lag=20))},
            "by_year": {int(y): [round(float((1 + pr[idx.year == y]).prod() - 1), 4), round(float((1 + sh[idx.year == y]).prod() - 1), 4)]
                        for y in sorted(set(idx.year))}}


# ------------------------------------------------------------------ 判定
def split_stats(res: pd.DataFrame, H: int, col="ex_net") -> dict:
    ok = res[res["status"] == "ok"].dropna(subset=[col])
    out = {}
    for name, m in {"pre": ok["t"] < SPLIT, "post": ok["t"] >= SPLIT}.items():
        s = ok[m]
        if len(s) >= 20:
            d = s.groupby("t")[col].mean()
            out[name] = {"n": int(len(s)), "mean": float(s[col].mean()), "t_nw": float(nw_tstat(d.to_numpy(), lag=max(H, 1)))}
        else:
            out[name] = {"n": int(len(s)), "mean": float("nan")}
    return out


def verdict(key: str, s: dict, g3: dict, seg: dict, pf: dict) -> dict:
    if s.get("n_ok", 0) < 300:
        return {"pass": False, "undecidable": True, "why": f"探索笔数 {s.get('n_ok')} < 300，判无法判定（名额照扣）"}
    c = {"G1 mean>0": s["mean_ex_net"] > 0, "G1 t>=2.25": s["t_nw"] >= 2.25,
         "G3 adj t>=2.25": g3.get("adj_t_nw", -9) >= 2.25,
         f"ex_net>={MIN_EX[key]:.1%}": s["mean_ex_net"] >= MIN_EX[key],
         "pre-2017-02>0": seg["pre"].get("mean", -1) > 0, "post-2017-02>0": seg["post"].get("mean", -1) > 0,
         "no_fill<=10%": s["no_fill_rate"] <= 0.10,
         "vs_shadow>=+2%/yr": pf.get("vs_shadow", {}).get("ann_mean_diff", -1) >= 0.02}
    return {"pass": all(c.values()), **c}


def run_one(P, key, name, ev, H, mode, which, params, judge=False):
    res = P.run(ev, H) if len(ev) else pd.DataFrame(columns=["status"])
    s = summarize(res, H, col="ex_net") if len(res) else {"n_ok": 0}
    out = {"name": name, "H": H, "params": params, "stats": s}
    if "t_nw" in s:
        out["split_2017_02"] = split_stats(res, H)
        out["gate3"] = adjusted_t(P, res, H)
        out["portfolio"] = portfolio(P, res)
        # 去重叠（只报告）
        okr = res[res["status"] == "ok"].sort_values(["code", "entry"])
        keep, last_exit = [], {}
        for idx, r in okr.iterrows():
            if r["code"] in last_exit and r["entry"] < last_exit[r["code"]]:
                continue
            keep.append(idx); last_exit[r["code"]] = r["exit"]
        nono = summarize(res.loc[keep], H) if keep else {}
        out["non_overlap"] = {k: nono.get(k) for k in ("n_ok", "mean_ex_net", "t_nw", "hit_ex_net")}
    if judge:
        out["verdict"] = verdict(key, s, out.get("gate3", {}), out.get("split_2017_02", {"pre": {}, "post": {}}),
                                 out.get("portfolio", {})) if "t_nw" in s else {"pass": False, "why": "样本不足"}
    record(name, params, mode, H, {k: v for k, v in out.items() if k != "name"}, FAMILY,
           "user request 2026-12-08: 看得见成本和锁定期的主力（三方讨论共识）", note=f"R17 {mode} {which}", signal_source=SIG_SRC)
    pf = out.get("portfolio", {}).get("vs_shadow", {})
    print(f"{mode} {name} H{H} n_ev {len(ev)} n_ok {s.get('n_ok')} nofill {s.get('no_fill_rate', np.nan):.3f} | "
          f"net {s.get('mean_net', np.nan)*100:+.2f}% ctrl {s.get('mean_ctrl', np.nan)*100:+.2f}% "
          f"ex_net {s.get('mean_ex_net', np.nan)*100:+.2f}% t {s.get('t_nw', np.nan):+.2f} hit {s.get('hit_ex_net', np.nan):.2f} | "
          f"adj t {out.get('gate3', {}).get('adj_t_nw', np.nan):+.2f} | vs影子 {pf.get('ann_mean_diff', np.nan)*100:+.2f}%/年 "
          f"t {pf.get('t_nw', np.nan):+.2f}" + (f" | PASS {out['verdict']['pass']}" if judge else ""), flush=True)
    return out


def main():
    mode = sys.argv[1]
    which = sys.argv[2] if len(sys.argv) > 2 else "main"
    assert mode in ("explore", "validate")
    assert not (mode == "validate" and which != "main")
    P = EventPanel(part=mode)
    if which == "count":   # 冻结前允许：只数事件，不算收益
        for k, fn in {"H1": h1_events, "H2": h2_events, "H3": h3_events}.items():
            try:
                ev = fn(P)
            except FileNotFoundError as e:
                print(k, "数据缺", e); continue
            ev = ev[pd.to_datetime(ev["known_date"]) < P.last_exit] if len(ev) else ev
            print(k, len(ev), ev.groupby(pd.to_datetime(ev["known_date"]).dt.year).size().to_dict() if len(ev) else {})
        return
    only = sys.argv[3].split(",") if len(sys.argv) > 3 else ["H1", "H2", "H3"]   # 可只跑部分假设（H1 数据晚到）
    tag = "" if len(only) == 3 else "-" + "".join(only)
    outp = HERE / f"results-{mode}-{which}{tag}.json"
    if mode == "validate" and outp.exists():
        raise SystemExit("截面验证只跑一次，结果已存在")
    results = []
    if which == "main":
        if "H1" in only:
            results.append(run_one(P, "H1", "R17_H1_cold_fund_visit", h1_events(P), 20, mode, which,
                                   {"ways": H1_WAYS, "min_fund": 3, "max_lag": 5, "max_prior": 1, "look": 250, "dedupe": 60}, judge=True))
        if "H2" in only:
            results.append(run_one(P, "H2", "R17_H2_seo_underwater_pre_unlock", h2_events(P), 55, mode, which,
                                   {"before": 60, "thr": 0.95, "min_subs": 3, "lock": "min", "excl_asset": True}, judge=True))
        if "H3" in only:
            results.append(run_one(P, "H3", "R17_H3_esop_near_cost", h3_events(P), 60, mode, which,
                                   {"lo": 0.85, "hi": 1.05, "min_lock": 12, "src": "二级市场 only"}, judge=True))
    else:
        R = lambda key, name, ev, H, params: results.append(run_one(P, key, name, ev, H, mode, which, params))
        if "H1" in only:
            # H1 邻域与稳健性
            R("H1", "R17r_H1_way_visit_only", h1_events(P, ways=("现场参观", "实地调研", "现场调研")), 20, {"ways": "只算现场"})
            for mf in (2, 5):
                R("H1", f"R17r_H1_fund{mf}", h1_events(P, min_fund=mf), 20, {"min_fund": mf})
            for mp in (0, 3):
                R("H1", f"R17r_H1_prior{mp}", h1_events(P, max_prior=mp), 20, {"max_prior": mp})
            R("H1", "R17r_H1_H60", h1_events(P), 60, {"H": 60})
            R("H1", "R17r_H1_t2", h1_events(P, shift_days=1), 20, {"shift": "t+2 open"})
            R("H1", "R17r_H1_dedupe120", h1_events(P, dedupe=120), 20, {"dedupe": 120})
        if "H2" in only:
            # H2
            R("H2", "R17r_H2_41_40", h2_events(P, before=41), 40, {"before": 41, "H": 40})
            R("H2", "R17r_H2_first_break", h2_events(P, first_break=True), 55, {"first_break": True})
            for thr in (0.90, 1.00):
                R("H2", f"R17r_H2_thr{int(thr*100)}", h2_events(P, thr=thr), 55, {"thr": thr})
            R("H2", "R17r_H2_any_subs", h2_events(P, min_subs=0), 55, {"min_subs": 0})
            R("H2", "R17r_H2_major30", h2_events(P, min_subs=0, major_min=30), 55, {"major_min": 30})
            R("H2", "R17r_H2_above_issue", h2_events(P, thr=99), 55, {"thr": "none (all)"})
        if "H3" in only:
            # H3
            R("H3", "R17r_H3_le105", h3_events(P, lo=None), 60, {"lo": None, "hi": 1.05})
            R("H3", "R17r_H3_095_105", h3_events(P, lo=0.95), 60, {"lo": 0.95, "hi": 1.05})
            R("H3", "R17r_H3_all_complete", h3_events(P, lo=None, hi=None), 60, {"lo": None, "hi": None})
            R("H3", "R17r_H3_above_cost", h3_events(P, lo=1.05, hi=None), 60, {"lo": 1.05, "hi": None})
            for H in (20, 120):
                R("H3", f"R17r_H3_H{H}", h3_events(P), H, {"H": H})
            # 草案公告日（只报告）
            R("H3", "R17r_esop_draft", first_drafts("esop_ann.parquet"), 20, {"event": "ESOP 草案首次公告"})
            R("H3", "R17r_incentive_draft", first_drafts("incentive_ann.parquet"), 20, {"event": "股权激励草案首次公告"})
    outp.write_text(json.dumps(results, ensure_ascii=False, indent=1, default=float), encoding="utf-8")
    print("写入", outp)


if __name__ == "__main__":
    main()
