"""R16 只报告项（5 分钟线，2020-01 起）：H4 聪明钱、尾盘拉抬。用法（research-py 目录）：
    PYTHONPATH=. uv run python ../docs/research/zhuli-orderflow-2026-12-08/R16_min5.py
只读 2023-10-31 及以前的 5 分钟线（锁箱起点之前），只用探索区代码。结果写 results-explore-min5.json，记入登记簿。

H4（PLAN 第二节）：每根 5 分钟 K 线 S = |收益| / √成交量（收益 = 本根收盘 / 上一根收盘 − 1，当日第一根用开盘价）；
  过去 10 个交易日的全部 K 线按 S 降序，累计成交量达到总量 20% 为止的 K 线 = 「聪明钱」K 线；
  Q = 聪明钱 K 线的成交量加权均价 ÷ 全部 K 线的成交量加权均价。原报告方向：Q 高（聪明钱在高价成交）→ 之后收益低，
  因此因子值取 −Q。月末截面，evaluate_factor 主口径（剔除最小 30%、前 20%、次日开盘），只报告。
尾盘拉抬：当日涨幅 ≥ 3%、14:30 以后的涨幅（收盘 / 14:30 那根收盘 − 1）≥ 当日涨幅 × 60%、收盘未封涨停；
  持有 1 日（次日开盘买、再下一日开盘卖），events.py 口径，只报告。
"""
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from factorlab import store
from factorlab.calendar import month_end_dates
from factorlab.evaluate import evaluate_factor
from factorlab.events import EventPanel, record, summarize
from factorlab.guard import split_codes

HERE = Path(__file__).resolve().parent
MIN5 = store.market_dir("cn") / "min5"
CUT = pd.Timestamp("2023-11-01")
SIG_SRC = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()


def per_stock(code: str):
    p = MIN5 / f"{code}.parquet"
    if not p.exists():
        return None
    d = pd.read_parquet(p)
    d["date"] = pd.to_datetime(d["date"])
    d = d[(d["date"] < CUT) & (d["volume"] > 0)].sort_values(["date", "bar"])
    if d.empty:
        return None
    prev = d.groupby("date")["close"].shift(1)
    prev = prev.fillna(d["open"])
    r = d["close"].astype(float) / prev.astype(float) - 1
    d["S"] = r.abs() / np.sqrt(d["volume"].astype(float))
    # 日度：全部与（按天排好的）尾盘信息
    g = d.groupby("date")
    day = pd.DataFrame({"close": g["close"].last().astype(float)})
    c1430 = d[d["bar"] == 14 * 60 + 30].set_index("date")["close"].astype(float)
    day["c1430"] = c1430
    # 聪明钱：滚动 10 个交易日
    dates = day.index
    q = pd.Series(np.nan, index=dates)
    vol = d["volume"].to_numpy(float)
    amt = d["amount"].to_numpy(float)
    S = d["S"].to_numpy(float)
    dpos = dates.get_indexer(d["date"])
    starts = np.searchsorted(dpos, np.arange(len(dates)), side="left")
    ends = np.searchsorted(dpos, np.arange(len(dates)), side="right")
    for k in range(9, len(dates)):
        a, b = starts[k - 9], ends[k]
        v, m, s = vol[a:b], amt[a:b], S[a:b]
        tot_v = v.sum()
        if tot_v <= 0:
            continue
        o = np.argsort(-s, kind="stable")
        cv = np.cumsum(v[o])
        n = int(np.searchsorted(cv, 0.2 * tot_v)) + 1
        sel = o[:n]
        vs = v[sel].sum()
        if vs <= 0:
            continue
        q.iloc[k] = (m[sel].sum() / vs) / (m.sum() / tot_v)
    day["Q"] = q
    return day


def main():
    codes = split_codes(pd.Index(store.read_securities("cn")["code"].astype(str)), "explore")
    days = {}
    for i, c in enumerate(codes):
        r = per_stock(c)
        if r is not None:
            days[c] = r
        if i % 500 == 0:
            print("读入", i, len(codes), flush=True)
    print("有 5 分钟线的探索区股票", len(days))
    Q = pd.DataFrame({c: d["Q"] for c, d in days.items()}).sort_index()
    me = month_end_dates(Q.index)
    fac = -Q.reindex(me)
    out = []
    r = evaluate_factor("cn", fac, name="R16r_H4_smart_money", mode="explore", start="2020-02-01",
                        family="R16-zhuli", motivation="literature: 开源证券 聪明钱因子（5 分钟近似）",
                        note="R16 explore report min5（只报告）", params={"window": 10, "vol_share": 0.2, "bar": "5min"})
    s = r.summary
    keep = ["rank_ic_mean", "rank_ic_t_nw", "tmu_cap_mean", "tmu_cap_t_nw", "tmu_ew_mean", "tmu_ew_t_nw",
            "bt_cap_excess_cagr", "bt_equal_excess_cagr", "n_periods"]
    out.append({"name": "R16r_H4_smart_money", "summary": {k: s.get(k) for k in keep}})
    print("H4", {k: s.get(k) for k in keep}, flush=True)

    # 尾盘拉抬
    P = EventPanel(part="explore")
    rows = []
    for c, d in days.items():
        if c not in P.col:
            continue
        j = P.col[c]
        dd = d.dropna(subset=["c1430"])
        ti = P.days.get_indexer(dd.index)
        ok = ti > 0
        dd, ti = dd[ok], ti[ok]
        prevc = P.close_adj[ti - 1, j] / P.close_adj[ti, j] * dd["close"].to_numpy()   # 不复权口径的昨收
        day_ret = dd["close"].to_numpy() / prevc - 1
        tail = dd["close"].to_numpy() / dd["c1430"].to_numpy() - 1
        m = (day_ret >= 0.03) & (tail >= 0.6 * day_ret) & ~P.close_limit_up[ti, j]
        for dt in dd.index[m]:
            rows.append((c, dt))
    ev = pd.DataFrame(rows, columns=["code", "known_date"])
    res = P.run(ev, 1)
    st = summarize(res, 1, col="ex_net")
    out.append({"name": "R16r_tail_pump", "H": 1, "stats": st})
    record("R16r_tail_pump", {"day_ret": 0.03, "tail_share": 0.6, "H": 1}, "explore", 1, st, "R16-zhuli",
           "panel: 尾盘拉抬（只报告）", note="R16 explore report min5", signal_source=SIG_SRC)
    print("尾盘拉抬", {k: st.get(k) for k in ("n_ok", "no_fill_rate", "mean_gross", "mean_ctrl", "mean_ex_gross", "mean_ex_net", "t_nw", "hit_ex_net")})
    (HERE / "results-explore-min5.json").write_text(json.dumps(out, ensure_ascii=False, indent=1, default=float), encoding="utf-8")


if __name__ == "__main__":
    sys.exit(main())
