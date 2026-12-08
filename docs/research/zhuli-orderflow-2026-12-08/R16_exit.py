"""R16 用户追加（2026-12-08）：H1 买入条件不变，卖出改为「股东户数开始增加 5%」。用法（research-py 目录）：
    PYTHONPATH=. uv run python ../docs/research/zhuli-orderflow-2026-12-08/R16_exit.py <explore|validate>

买入：股东户数公告本期较上期降 ≥ 10% 且上一期也下降（同 H1），公告后下一个交易日开盘买（停牌 / 开盘 ≥ 涨停价买不进）。
卖出：买入后第一次公告「本期户数较上期增加 ≥ 5%」（公告日 ≥ 买入日），公告后下一个交易日开盘卖（停牌 / 跌停顺延）。
  - 持有期间同一股票再出现买入信号不加仓；卖出后再有买入信号可以重新买。
  - 到样本截止（锁箱起点前 1 个月，2023-10-01 之前最后一个交易日）还没卖的，按当天收盘估值，标「未卖出」。
  - 持有期间退市的，按最后一个收盘价卖出。
对照：同一信号日、同「流通市值五分位 × 20 日涨幅五分位」的合格股票，从同一天开盘拿到同一天（卖出日开盘）的平均毛收益。
组合：每天把资金等分给所有在手股票（没有在手股票时拿现金），扣买卖成本；对照为当天全部合格股票等权。
另附探索格（只报告）：卖出门槛 增加 > 0 / ≥ 3% / ≥ 10%，以及「增加 ≥ 5% 或满 250 个交易日」。
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from factorlab import store
from factorlab.evaluate import nw_tstat
from factorlab.events import EventPanel, record

HERE = Path(__file__).resolve().parent


def load_gdhs() -> pd.DataFrame:
    g = pd.read_parquet(store.market_dir("cn") / "gdhs.parquet").sort_values(["code", "end_date", "ann_date"])
    g = g.drop_duplicates(["code", "end_date"], keep="first").copy()
    g["prev_chg"] = g.groupby("code")["holders_chg_pct"].shift(1)
    g["prev_ann"] = g.groupby("code")["ann_date"].shift(1)
    g["known"] = g[["ann_date", "end_date"]].max(axis=1)
    g["buy_sig"] = (g["holders_chg_pct"] <= -10) & (g["prev_chg"] < 0) & (g["prev_ann"] <= g["ann_date"])
    return g


def simulate(P: EventPanel, g: pd.DataFrame, up: float, strict: bool, cap: int | None):
    T = len(P.days)
    cut_i = int(P.days.searchsorted(P.last_exit, side="right")) - 1     # 最后一个可估值日
    close_ff = pd.DataFrame(P.close_adj).ffill().to_numpy()
    open_ff = np.where(np.isfinite(P.open_adj), P.open_adj, close_ff)
    trades = []
    for code, d in g.groupby("code", sort=False):
        if code not in P.col:
            continue
        j = P.col[code]
        d = d.sort_values("known")
        kn = d["known"].to_numpy()
        tpos = P.days.searchsorted(kn, side="right") - 1
        buy = d["buy_sig"].to_numpy()
        chg = d["holders_chg_pct"].to_numpy(float)
        sell_sig = (chg > up) if strict else (chg >= up)
        k, hold_until = 0, -1
        while k < len(d):
            ti = tpos[k]
            if not buy[k] or ti < 0 or ti + 1 > cut_i or ti + 1 <= hold_until:
                k += 1; continue
            if not P.elig[ti, j]:
                trades.append({"code": code, "t": P.days[ti], "status": "ineligible"}); k += 1; continue
            ie = ti + 1
            if not P.can_buy[ie, j]:
                trades.append({"code": code, "t": P.days[ti], "status": "no_fill"}); k += 1; continue
            # 找卖出信号：公告（known）对应的交易日 ≥ ie 的第一条增加 ≥ up
            m = np.where(sell_sig & (tpos >= ie))[0]
            m = m[m > k]
            reason, ix = None, None
            if len(m):
                ix = tpos[m[0]] + 1
                reason = "signal"
            if cap is not None and (ix is None or ix > ie + cap):
                ix, reason = ie + cap, "cap"
            censored = False
            if ix is None or ix > cut_i:
                ix, reason, censored = cut_i, "open_at_cutoff", True
            else:
                while ix < cut_i and not P.can_sell[ix, j] and np.isfinite(P.close_adj[ix:, j]).any():
                    ix += 1
            # 退市：卖出日之前已没有价格 → 最后收盘
            last_px_i = ix
            seg = np.isfinite(P.close_adj[ie: ix + 1, j])
            delisted = not np.isfinite(P.open_adj[ix, j]) and not censored
            px_in = P.open_adj[ie, j]
            if censored:
                px_out = close_ff[ix, j]
            elif delisted:
                px_out = close_ff[ix, j]
            else:
                px_out = P.open_adj[ix, j]
            gross = px_out / px_in - 1
            b, _ = P.costs.rates(P.days[ie]); _, s = P.costs.rates(P.days[ix])
            b += float(P.slip.rate(np.array([P.adv[ie, j]]))[0])
            s = 0.0 if censored else s + float(P.slip.rate(np.array([P.adv[ix, j]]))[0])
            net = (1 + gross) * (1 - b) * (1 - s) - 1
            # 对照：同格股票同窗口
            sq, rq = int(P.size_q[ti, j]), int(P.ret_q[ti, j])
            ctrl = np.nan
            if sq > 0 and rq > 0:
                mask = P.elig[ti] & (P.size_q[ti] == sq) & (P.ret_q[ti] == rq) & P.can_buy[ie]
                pin = P.open_adj[ie, mask]
                pout = close_ff[ix, mask] if censored else open_ff[ix, mask]
                r = pout / pin - 1
                r = r[np.isfinite(r)]
                if len(r) >= 5:
                    ctrl = float(r.mean())
            trades.append({"code": code, "t": P.days[ti], "status": "ok", "entry": P.days[ie], "exit": P.days[ix],
                           "ie": ie, "ix": ix, "j": j, "ti": ti, "sq": sq, "rq": rq, "hold_days": ix - ie, "reason": reason, "censored": censored,
                           "delisted": delisted, "gross": gross, "net": net, "buy_cost": b, "sell_cost": s,
                           "ctrl": ctrl, "ex_net": net - ctrl, "ex_gross": gross - ctrl})
            hold_until = ix
            k += 1
    return pd.DataFrame(trades), close_ff, cut_i


def portfolio(P: EventPanel, tr: pd.DataFrame, close_ff: np.ndarray, cut_i: int) -> dict:
    ok = tr[tr["status"] == "ok"].copy()
    ok["censored"] = ok["censored"].astype(bool)
    T = cut_i + 1
    s = np.zeros(T); n = np.zeros(T); sc = np.zeros(T); nc = np.zeros(T)
    open_ff = np.where(np.isfinite(P.open_adj), P.open_adj, close_ff)
    for r in ok.itertuples():
        ie, ix, j = int(r.ie), int(r.ix), int(r.j)
        if ix == ie:
            continue
        c = close_ff[:, j]
        days = np.arange(ie, ix + 1)
        rets = np.empty(ix - ie + 1)
        # 买入日：开盘 → 收盘，扣买入成本；中间：收盘 → 收盘；最后一天：卖出（收盘 → 次日开盘，扣卖出成本）或未卖出（收盘 → 收盘）
        rets[0] = (c[ie] / P.open_adj[ie, j]) * (1 - r.buy_cost) - 1
        rets[1:-1] = c[ie + 1: ix] / c[ie: ix - 1] - 1
        if r.censored:
            rets[-1] = c[ix] / c[ix - 1] - 1
        else:
            rets[-1] = (open_ff[ix, j] / c[ix - 1]) * (1 - r.sell_cost) - 1
        s[days] += np.nan_to_num(rets); n[days] += 1
        # 影子组合：同信号日、同市值 × 20 日涨幅格的合格股票（买入日能买的），同一窗口等权，不扣成本
        if r.sq > 0 and r.rq > 0:
            ti = int(r.ti)
            mem = np.where(P.elig[ti] & (P.size_q[ti] == r.sq) & (P.ret_q[ti] == r.rq) & P.can_buy[ie])[0]
            if len(mem) >= 5:
                cm = close_ff[:, mem]
                cr = np.empty((ix - ie + 1, len(mem)))
                cr[0] = cm[ie] / P.open_adj[ie, mem] - 1
                cr[1:-1] = cm[ie + 1: ix] / cm[ie: ix - 1] - 1
                cr[-1] = (cm[ix] / cm[ix - 1] - 1) if r.censored else (open_ff[ix, mem] / cm[ix - 1] - 1)
                sc[days] += np.nanmean(cr, axis=1); nc[days] += 1
    port = np.where(n > 0, s / np.maximum(n, 1), 0.0)
    shadow = np.where(nc > 0, sc / np.maximum(nc, 1), 0.0)
    # 基准：前一日合格股票等权（收盘到收盘）
    c = close_ff[:T]
    dr = np.full_like(c, np.nan); dr[1:] = c[1:] / c[:-1] - 1
    el = np.zeros_like(P.elig[:T]); el[1:] = P.elig[: T - 1]
    bench = np.nanmean(np.where(el & np.isfinite(dr), dr, np.nan), axis=1)
    first = int(ok["ie"].min())
    idx = P.days[first:T]
    pr, br = pd.Series(port[first:T], idx), pd.Series(np.nan_to_num(bench[first:T]), idx)
    sr = pd.Series(np.nan_to_num(shadow[first:T]), idx)

    def stats(x):
        nav = (1 + x).cumprod()
        yrs = len(x) / 244
        return {"cagr": float(nav.iloc[-1] ** (1 / yrs) - 1), "maxdd": float((nav / nav.cummax() - 1).min()),
                "vol": float(x.std() * np.sqrt(244)), "total": float(nav.iloc[-1] - 1)}
    out = {"start": str(idx[0].date()), "end": str(idx[-1].date()), "strategy": stats(pr), "shadow": stats(sr), "bench_ew": stats(br),
           "invested_share": float((n[first:T] > 0).mean()), "avg_positions": float(n[first:T][n[first:T] > 0].mean()),
           "by_year": {}}
    ex = (pr - sr)
    out["vs_shadow"] = {"ann_mean_diff": float(ex.mean() * 244), "t_nw": float(nw_tstat(ex.to_numpy(), lag=20)),
                        "te": float(ex.std() * np.sqrt(244)),
                        "years_beat": int(sum(((1 + pr[idx.year == y]).prod() > (1 + sr[idx.year == y]).prod()) for y in set(idx.year))),
                        "n_years": int(len(set(idx.year)))}
    for y in sorted(set(idx.year)):
        m = idx.year == y
        out["by_year"][int(y)] = [round(float((1 + x[m]).prod() - 1), 4) for x in (pr, sr, br)]
    return out


def trade_stats(tr: pd.DataFrame) -> dict:
    ok = tr[tr["status"] == "ok"].dropna(subset=["ex_net"]).copy()
    ok["censored"] = ok["censored"].astype(bool); ok["delisted"] = ok["delisted"].astype(bool)
    st = tr["status"].value_counts().to_dict()
    if len(ok) < 30:
        return {"status": st, "n_ok": int(len(ok))}
    mon = ok.groupby(ok["t"].dt.to_period("M"))["ex_net"].mean()
    done = ok[~ok["censored"]]
    ann = (1 + ok["net"]).clip(lower=1e-6) ** (244 / ok["hold_days"].clip(lower=1)) - 1
    return {
        "status": st, "n_ok": int(len(ok)), "n_censored": int(ok["censored"].sum()), "n_delisted": int(ok["delisted"].sum()),
        "reasons": ok["reason"].value_counts().to_dict(),
        "hold_days_median": float(ok["hold_days"].median()), "hold_days_mean": float(ok["hold_days"].mean()),
        "hold_days_q": {q: float(ok["hold_days"].quantile(q)) for q in (0.25, 0.75, 0.9)},
        "mean_net": float(ok["net"].mean()), "median_net": float(ok["net"].median()),
        "mean_ctrl": float(ok["ctrl"].mean()), "mean_ex_net": float(ok["ex_net"].mean()),
        "median_ex_net": float(ok["ex_net"].median()), "hit_net": float((ok["net"] > 0).mean()),
        "hit_ex_net": float((ok["ex_net"] > 0).mean()), "t_nw_monthly": float(nw_tstat(mon.to_numpy(), lag=6)),
        "median_trade_annualized": float(ann.median()),
        "completed": {"n": int(len(done)), "mean_net": float(done["net"].mean()), "mean_ex_net": float(done["ex_net"].mean()),
                      "hit_ex_net": float((done["ex_net"] > 0).mean())} if len(done) else {},
        "segments": {k: {"n": int(m.sum()), "mean_ex_net": float(ok.loc[m, "ex_net"].mean())}
                     for k, m in {"<2017": ok["t"] < "2017-01-01", "2017+": ok["t"] >= "2017-01-01"}.items() if m.sum()},
        "by_year": {int(y): [int(len(v)), round(float(v["net"].mean()), 4), round(float(v["ex_net"].mean()), 4)]
                    for y, v in ok.groupby(ok["t"].dt.year)},
    }


def main():
    mode = sys.argv[1]
    assert mode in ("explore", "validate")
    P = EventPanel(part=mode)
    g = load_gdhs()
    grid = [("main_up5", 5.0, False, None), ("x_up0", 0.0, True, None), ("x_up3", 3.0, False, None),
            ("x_up10", 10.0, False, None), ("x_up5_cap250", 5.0, False, 250)]
    if mode == "validate":
        grid = grid[:1]
    out = {}
    for name, up, strict, cap in grid:
        tr, close_ff, cut_i = simulate(P, g, up, strict, cap)
        ts = trade_stats(tr)
        pf = portfolio(P, tr, close_ff, cut_i)
        out[name] = {"params": {"up": up, "strict": strict, "cap": cap}, "trades": ts, "portfolio": pf}
        record(f"R16u_H1_exit_{name}", {"buy": "gdhs<=-10 consec", "sell_up": up, "strict": strict, "cap": cap},
               mode, 0, {"trades": ts, "portfolio": pf}, "R16-zhuli", "user request 2026-12-08: 户数增加 5% 卖出",
               note=f"R16 user exit variant {mode}（只报告）")
        s, p = ts, pf
        print(f"{mode} {name}: n {s.get('n_ok')} 未卖出 {s.get('n_censored')} 持有中位 {s.get('hold_days_median')} 日 | "
              f"每笔净 {s.get('mean_net', np.nan)*100:+.2f}%（中位 {s.get('median_net', np.nan)*100:+.2f}%） 对照 {s.get('mean_ctrl', np.nan)*100:+.2f}% "
              f"比对照 {s.get('mean_ex_net', np.nan)*100:+.2f}% t {s.get('t_nw_monthly', np.nan):+.2f} 跑赢 {s.get('hit_ex_net', np.nan):.2f} | "
              f"组合 {p['strategy']['cagr']*100:+.2f}%/{p['strategy']['maxdd']*100:.1f}% 影子 {p['shadow']['cagr']*100:+.2f}%/{p['shadow']['maxdd']*100:.1f}% 等权 {p['bench_ew']['cagr']*100:+.2f}%/{p['bench_ew']['maxdd']*100:.1f}% "
              f"对影子 {p['vs_shadow']['ann_mean_diff']*100:+.2f}%/年 t {p['vs_shadow']['t_nw']:+.2f} 胜 {p['vs_shadow']['years_beat']}/{p['vs_shadow']['n_years']} 年 | 在场 {p['invested_share']:.2f} 平均持仓 {p['avg_positions']:.0f}", flush=True)
        if name == "main_up5":
            tr.to_csv(HERE / f"trades-exit-{mode}.csv", index=False)
    (HERE / f"results-exit-{mode}.json").write_text(json.dumps(out, ensure_ascii=False, indent=1, default=float), encoding="utf-8")


if __name__ == "__main__":
    main()
