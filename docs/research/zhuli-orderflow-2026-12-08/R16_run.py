"""R16 主力痕迹：H1–H3 事件研究。用法（research-py 目录）：
    PYTHONPATH=. uv run python ../docs/research/zhuli-orderflow-2026-12-08/R16_run.py <explore|validate> [main|report]
main = 三个判定试验（PLAN 第二、三节）；report = 只报告项（PLAN 第三节末）。validate 只跑 main，且只跑一次。
结果写到同目录 results-<mode>-<which>.json，每个试验记入 factor-ledger/cn.jsonl（族 R16-zhuli）。
"""
import hashlib
import json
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
FAMILY = "R16-zhuli"


# ------------------------------------------------------------------ 信号
def gdhs_events(drop=-10.0, consec=True) -> pd.DataFrame:
    g = pd.read_parquet(DATA / "gdhs.parquet").sort_values(["code", "end_date", "ann_date"])
    g = g.drop_duplicates(["code", "end_date"], keep="first")
    g["prev_chg"] = g.groupby("code")["holders_chg_pct"].shift(1)
    g["prev_ann"] = g.groupby("code")["ann_date"].shift(1)
    m = g["holders_chg_pct"] <= drop
    if consec:
        m &= (g["prev_chg"] < 0) & (g["prev_ann"] <= g["ann_date"])
    e = g[m].copy()
    e["known_date"] = e[["ann_date", "end_date"]].max(axis=1)   # 公告早于截止日的（接口口径）按截止日
    return e[["code", "known_date", "holders_chg_pct", "prev_chg"]].reset_index(drop=True)


def lhb_inst_daily() -> pd.DataFrame:
    """机构席位每日统计 → 每个股票-日一行：有单日上榜原因的取单日行，否则取三日累计行；多行取 |净额占比| 最大的一行。"""
    l = pd.read_parquet(DATA / "lhb_inst.parquet")
    l["cum3"] = l["reason"].fillna("").str.contains("三个交易日")
    l["absr"] = l["inst_net_buy_ratio"].abs()
    l = l.sort_values(["code", "list_date", "cum3", "absr"], ascending=[True, True, True, False])
    return l.drop_duplicates(["code", "list_date"], keep="first").rename(columns={"list_date": "known_date"})


def lhb_events(side: str, ratio=5.0, n_inst=2) -> pd.DataFrame:
    l = lhb_inst_daily()
    if side == "buy":
        e = l[(l["inst_net_buy_ratio"] >= ratio) & (l["n_buy_inst"] >= n_inst)]
    elif side == "sell":
        e = l[(l["inst_net_buy_ratio"] <= -ratio) & (l["n_sell_inst"] >= n_inst)]
    else:   # 次对照：上榜但机构净买 < 1%
        e = l[l["inst_net_buy_ratio"] < 1.0]
    return e[["code", "known_date", "inst_net_buy_ratio", "n_buy_inst", "n_sell_inst", "reason", "cum3"]].reset_index(drop=True)


def drop_close_limit_up(P: EventPanel, ev: pd.DataFrame) -> pd.DataFrame:
    t_pos = P.days.searchsorted(pd.to_datetime(ev["known_date"]).to_numpy(), side="right") - 1
    j = ev["code"].map(P.col)
    keep = []
    for ti, jj in zip(t_pos, j):
        keep.append(not (ti >= 0 and pd.notna(jj) and P.close_limit_up[ti, int(jj)]))
    return ev[np.array(keep, dtype=bool)]


# ------------------------------------------------------------------ 第 3 关：特征调整
_CHAR = {}


def characteristics(P: EventPanel) -> dict:
    if _CHAR:
        return _CHAR
    pan = store.load_panel("cn", ["close_adj", "turnover"])
    close = pan["close_adj"].reindex(columns=P.codes)
    turn = pan["turnover"].reindex(columns=P.codes)
    r = close.pct_change(fill_method=None)
    raw = {"vol_60d": r.rolling(60, min_periods=40).std(),
           "turnover_20d": turn.rolling(20, min_periods=10).mean(),
           "mom_12_1": close.shift(21) / close.shift(252) - 1}
    for k, v in raw.items():
        a = v.to_numpy(float)
        a = np.where(P.elig, a, np.nan)
        _CHAR[k] = pd.DataFrame(a, index=P.days, columns=P.codes).rank(axis=1, pct=True).to_numpy() - 0.5
    return _CHAR


def adjusted_t(P: EventPanel, res: pd.DataFrame, H: int, col: str) -> dict:
    ok = res[res["status"] == "ok"].dropna(subset=[col]).copy()
    ch = characteristics(P)
    ti = P.days.get_indexer(ok["t"])
    j = ok["code"].map(P.col).to_numpy(int)
    X = np.column_stack([ch[k][ti, j] for k in ch])
    good = np.isfinite(X).all(axis=1)
    ok, X = ok[good], X[good]
    y = ok[col].to_numpy(float)
    A = np.column_stack([np.ones(len(y)), X])
    beta, *_ = np.linalg.lstsq(A, y, rcond=None)
    ok["adj"] = y - X @ beta[1:]
    d = ok.groupby("t")["adj"].mean().sort_index()
    return {"n": int(len(ok)), "adj_mean": float(ok["adj"].mean()), "adj_t_nw": float(nw_tstat(d.to_numpy(), lag=max(H, 1))),
            "betas": dict(zip(ch.keys(), map(float, beta[1:])))}


# ------------------------------------------------------------------ 判定
def gate1(s: dict, side: str) -> dict:
    if "t_nw" not in s:
        return {"pass": False, "why": "样本不足"}
    seg = s.get("segments", {})
    if side == "long":
        c = {"mean>0": s["mean_ex_net"] > 0, "t>=2.25": s["t_nw"] >= 2.25,
             "<2017>0": seg.get("<2017", {}).get("mean", -1) > 0, "2017+>0": seg.get("2017+", {}).get("mean", -1) > 0,
             "large>0": s.get("size", {}).get("large(4-5)", {}).get("mean", -1) > 0}
    else:
        c = {"mean<0": s["mean_ex_gross"] < 0, "t<=-2.25": s["t_nw"] <= -2.25,
             "<2017<0": seg.get("<2017", {}).get("mean", 1) < 0, "2017+<0": seg.get("2017+", {}).get("mean", 1) < 0}
    return {"pass": all(c.values()), **c}


def run_one(P, name, ev, H, side, mode, which, params, note=""):
    col = "ex_net" if side == "long" else "ex_gross"
    res = P.run(ev, H)
    s = summarize(res, H, col=col)
    out = {"name": name, "H": H, "side": side, "col": col, "params": params, "stats": s}
    if which == "main" and "t_nw" in s:
        out["gate1"] = gate1(s, side)
        out["gate3"] = adjusted_t(P, res, H, col)
        th = 2.25
        a = out["gate3"]["adj_t_nw"]
        out["gate3"]["pass"] = (a >= th) if side == "long" else (a <= -th)
    # 去重叠版本（只报告）：同一股票上一笔持有期内的新事件丢掉
    ok = res[res["status"] == "ok"].sort_values(["code", "entry"])
    keep, last_exit = [], {}
    for idx, r in ok.iterrows():
        if r["code"] in last_exit and r["entry"] < last_exit[r["code"]]:
            continue
        keep.append(idx); last_exit[r["code"]] = r["exit"]
    nono = summarize(res.loc[keep], H, col=col) if keep else {}
    out["non_overlap"] = {k: nono.get(k) for k in ("n_ok", "mean_ex_net", "mean_ex_gross", "t_nw", "hit_ex_net")}
    record(name, params, mode, H, {k: v for k, v in out.items() if k not in ("name",)}, FAMILY,
           "user request 2026-12-08: 主力痕迹（盘口意图）三方讨论共识", note=f"R16 {mode} {which}", signal_source=SIG_SRC)
    s2 = s
    print(f"{mode} {name} H{H} n_ok {s2.get('n_ok')} nofill {s2.get('no_fill_rate', float('nan')):.3f} | "
          f"gross {s2.get('mean_gross', float('nan'))*100:+.2f}% net {s2.get('mean_net', float('nan'))*100:+.2f}% "
          f"ctrl {s2.get('mean_ctrl', float('nan'))*100:+.2f}% | ex_gross {s2.get('mean_ex_gross', float('nan'))*100:+.2f}% "
          f"ex_net {s2.get('mean_ex_net', float('nan'))*100:+.2f}% t {s2.get('t_nw', float('nan')):+.2f} hit {s2.get('hit_ex_net', float('nan')):.2f}"
          + (f" | G1 {out['gate1']['pass']} G3 t {out['gate3']['adj_t_nw']:+.2f}" if "gate1" in out else ""), flush=True)
    return out


def main():
    mode = sys.argv[1]
    which = sys.argv[2] if len(sys.argv) > 2 else "main"
    assert mode in ("explore", "validate")
    assert not (mode == "validate" and which != "main")
    outp = HERE / f"results-{mode}-{which}.json"
    if mode == "validate" and outp.exists():
        raise SystemExit("截面验证只跑一次，结果已存在")
    P = EventPanel(part=mode)
    results = []
    if which == "main":
        results.append(run_one(P, "R16_H1_gdhs", gdhs_events(-10, True), 60, "long", mode, which, {"drop": -10, "consec": True}))
        results.append(run_one(P, "R16_H2_lhb_inst_buy", drop_close_limit_up(P, lhb_events("buy", 5, 2)), 5, "long", mode, which,
                               {"ratio": 5, "n_inst": 2, "drop_close_limit_up": True}))
        results.append(run_one(P, "R16_H3_lhb_inst_sell", lhb_events("sell", 5, 2), 10, "short", mode, which, {"ratio": 5, "n_inst": 2}))
    else:
        R = lambda *a, **k: results.append(run_one(P, *a, mode=mode, which=which, **k))
        for d, c in [(-5, True), (-20, True), (-10, False)]:
            R(f"R16r_H1_d{abs(d)}_{'c' if c else 's'}", gdhs_events(d, c), 60, "long", params={"drop": d, "consec": c})
        h1 = gdhs_events(-10, True)
        for H in (20, 120):
            R(f"R16r_H1_H{H}", h1, H, "long", params={"drop": -10, "consec": True, "H": H})
        # 公告前 60 日涨幅分层
        t_pos = P.days.searchsorted(h1["known_date"].to_numpy(), side="right") - 1
        j = h1["code"].map(P.col)
        r60 = []
        for ti, jj in zip(t_pos, j):
            if ti < 60 or pd.isna(jj):
                r60.append(np.nan); continue
            r60.append(P.close_adj[ti, int(jj)] / P.close_adj[ti - 60, int(jj)] - 1)
        h1 = h1.assign(r60=r60)
        R("R16r_H1_flat", h1[h1["r60"] <= 0], 60, "long", params={"sub": "r60<=0"})
        R("R16r_H1_up", h1[h1["r60"] > 0], 60, "long", params={"sub": "r60>0"})
        for ratio, n in [(2, 2), (10, 2), (5, 1), (5, 3)]:
            R(f"R16r_H2_r{ratio}_n{n}", drop_close_limit_up(P, lhb_events("buy", ratio, n)), 5, "long", params={"ratio": ratio, "n_inst": n})
            R(f"R16r_H3_r{ratio}_n{n}", lhb_events("sell", ratio, n), 10, "short", params={"ratio": ratio, "n_inst": n})
        h2 = drop_close_limit_up(P, lhb_events("buy", 5, 2))
        R("R16r_H2_H10", h2, 10, "long", params={"H": 10})
        R("R16r_H2_with_limitup", lhb_events("buy", 5, 2), 5, "long", params={"drop_close_limit_up": False})
        for key, pat in [("rise", "涨幅偏离"), ("turn", "换手率"), ("amp", "振幅"), ("cum3", "三个交易日")]:
            R(f"R16r_H2_reason_{key}", h2[h2["reason"].fillna("").str.contains(pat)], 5, "long", params={"reason": key})
        R("R16r_H2_ctrl_lt1", drop_close_limit_up(P, lhb_events("ctrl")), 5, "long", params={"ctrl": "inst_net<1%"})
        h3 = lhb_events("sell", 5, 2)
        for H in (5, 20):
            R(f"R16r_H3_H{H}", h3, H, "short", params={"H": H})
    outp.write_text(json.dumps(results, ensure_ascii=False, indent=1, default=float), encoding="utf-8")
    print("写入", outp)


if __name__ == "__main__":
    main()
