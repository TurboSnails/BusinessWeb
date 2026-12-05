"""L-140 核对（Python 一侧）：复现 L-135 探索格 E9「ERP 便宜时满仓、否则 RSRS」，并为前推准备冻结预热快照与参照序列。
用法（仓库根目录）：research-py/.venv/bin/python -I docs/research/erp-rsrs-forward-2026-12-06/check_formula.py
输出：
  check-reference.json                         E9 / RSRS 逐日参照（日期、RSRS 值、RSRS 状态、ERP 便宜、目标仓位、净值），供 check-formula.mjs 与 JS 前推库逐日对照
  check-python.json                            Python 一侧的核对结论（E9 与 L-135 results.json 一致性、口径替换的历史差异、滚动 36 个月回放）
  ../../../scripts/research/erp-rsrs-forward/warmup.json   前推冻结预热快照（只在 --write-warmup 时写；SPEC 冻结后不再改）
只读 L-135 的 inputs/ 快照与本目录 inputs/csindex-000300-ohlc.json（中证官网 000300 开高低收，fetch_hl.py 取），不联网、不读锁箱。
口径照 L-135 run.py（84dd14442 冻结）原样：直接 import 它的 load / sig_c1 / run_weights / metrics / cell。"""
import hashlib
import importlib.util
import json
import pathlib
import sys

import numpy as np
import pandas as pd

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
SRC = ROOT / "docs/research/cn-timing-frontier-2026-12-06"
WARMUP = ROOT / "scripts/research/erp-rsrs-forward/warmup.json"
WARMUP_END = "2026-12-04"   # 预热快照最后一个交易日（L-135 数据截止日）
WARMUP_BARS = 640            # 18 + 600 − 1 = 617 根即可算出最后一天的 RSRS；多留一些
ERP_MONTHS = 72              # 预热快照保留的 ERP 月数（z 只用最近 60 个）
CASH_FWD = 1.5               # 一年期定存基准利率（2015-10-24 起未调整）

spec = importlib.util.spec_from_file_location("l135run", SRC / "run.py")
run = importlib.util.module_from_spec(spec)
spec.loader.exec_module(run)


def sha(p):
    return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()


def erp_monthly(df):
    """与 run.py explore() 的 E9 段逐行相同：乐咕滚动 PE（月行）与东财 10 年国债（按交易日历前值填充后取当月最后一个交易日）"""
    y = pd.Series({pd.Timestamp(d): v for d, v in json.load(open(SRC / "inputs/em-cgb10y.json"))})
    y = y.reindex(y.index.union(df.index)).ffill().reindex(df.index)
    pe_rows = json.load(open(SRC / "inputs/lg-pe-csi300.json"))
    pe = pd.Series({pd.Timestamp(d): v for d, v in pe_rows})
    pe.index = pe.index.to_period("M")
    ym = y.groupby([y.index.year, y.index.month]).last()
    ym.index = pd.PeriodIndex([pd.Period(year=a_, month=b_, freq="M") for a_, b_ in ym.index])
    erp = (100 / pe - ym.reindex(pe.index)).dropna()
    zz = (erp - erp.rolling(60, min_periods=60).mean()) / erp.rolling(60, min_periods=60).std(ddof=1)
    cheap_m = (zz >= 1).astype(float).where(zz.notna(), 0.0)
    pe_date = {pd.Timestamp(d).to_period("M"): d for d, _ in pe_rows}
    ydate = y.groupby([y.index.year, y.index.month]).apply(lambda s: str(s.index[-1].date()))
    ydate.index = ym.index
    return erp, zz, cheap_m, pe, ym, pe_date, ydate


def e9_signal(df, c1sig, cheap_m):
    me = pd.DatetimeIndex(run.month_ends(df.index))
    me_dates = pd.Series(me, index=me.to_period("M"))
    cheap = pd.Series(cheap_m.values, index=pd.DatetimeIndex(me_dates.reindex(cheap_m.index).values))
    cheap = cheap[cheap.index.notna()].reindex(df.index).ffill().fillna(0.0)
    return np.maximum(cheap, c1sig), cheap


def stats(net):
    m = run.metrics(net)
    return {"cagr": m["cagr"], "mdd": m["mdd"]}


def replay36(df, sig, c1sig):
    """滚动 36 个月回放（SPEC 第 6 节）：每个月末 s 收盘为基点（净值 1），区间到 s 之后第 36 个月同一日（不是交易日取其后第一个交易日）。
    仓位与成本照前推口径：第 d 日收益用 d−2 日收盘信号；基点建仓扣 0.1% × 仓位；现金按定存利率 × 日历天数 / 365。
    同平均仓位 K 每日调回、不扣成本。判定照 SPEC 第 5 节。"""
    idx = df.index
    me = pd.DatetimeIndex(run.month_ends(idx))
    out = []
    w_all = sig.shift(2).fillna(0.0)
    wr_all = c1sig.shift(2).fillna(0.0)
    for s in me:
        if s < pd.Timestamp("2008-01-01"):
            continue
        end_target = s + pd.DateOffset(months=36)
        later = idx[idx >= end_target]
        if not len(later):
            break
        e = later[0]
        win = idx[(idx > s) & (idx <= e)]
        r = df.r.loc[win].values
        c = df.cash.loc[win].values
        res = {}
        for name, wser in (("E9", w_all), ("RSRS", wr_all)):
            w = wser.loc[win].values
            prev = np.r_[0.0, w[:-1]]
            net = w * r + (1 - w) * c - run.COST * np.abs(w - prev)
            res[name] = (net, float(w.mean()))
        yrs = (e - s).days / 365.25

        def summ(net):
            nav = np.cumprod(1 + net)
            peak = np.maximum.accumulate(np.r_[1.0, nav])[1:]
            return nav[-1] ** (1 / yrs) - 1, float((nav / peak - 1).min())
        A, M = summ(res["E9"][0])
        AH, MH = summ(r)
        wbar = res["E9"][1]
        AK, MK = summ(wbar * r + (1 - wbar) * c)
        AR, MR = summ(res["RSRS"][0])
        out.append({"start": str(s.date()), "end": str(e.date()), "A": A, "M": M, "AH": AH, "MH": MH, "AK": AK, "AR": AR, "MR": MR,
                    "wbar": wbar, "verdict": verdict36(A, M, AH, MH, AK)})
    return out


def verdict36(A, M, AH, MH, AK):
    """SPEC 第 5 节第一次判定（年化、回撤都是小数）"""
    big = MH <= -0.20
    d1 = M - MH >= 0.10
    d2 = A >= AH - 0.01
    d3 = A > AK
    if big and d1 and d2 and d3:
        return "前推确认"
    if A < AH - 0.01 or M < MH or A < AK - 0.01:
        return "前推不成立"
    if (not big) and d2 and d3:
        return "暂未证伪"
    return "不确定"


def main():
    write_warmup = "--write-warmup" in sys.argv
    df, miss_h = run.load()
    c1sig, c1score = run.sig_c1(df)
    erp, zz, cheap_m, pe, ym, pe_date, ydate = erp_monthly(df)
    sig, cheap = e9_signal(df, c1sig, cheap_m)

    # 1) E9 与 L-135 results.json 一致
    cell = run.cell(df, sig, "E9 ERP 便宜时满仓、否则 RSRS")
    ref = next(e for e in json.load(open(SRC / "results.json"))["explore"] if e["name"].startswith("E9"))
    e9 = {"cagr": cell["C"]["cagr"], "mdd": cell["C"]["mdd"], "avgW": cell["C"]["avgW"], "vsK": cell["vsK"],
          "since2020": cell["segments"]["2020"]["cagrDiff"], "since2023": cell["segments"]["2023"]["cagrDiff"]}
    e9_ref = {"cagr": ref["C"]["cagr"], "mdd": ref["C"]["mdd"], "avgW": ref["C"]["avgW"], "vsK": ref["vsK"],
              "since2020": ref["segments"]["2020"]["cagrDiff"], "since2023": ref["segments"]["2023"]["cagrDiff"]}
    same = all(abs(e9[k] - e9_ref[k]) < 1e-9 for k in e9)

    # 2) 口径替换：新浪开高低 → 中证官网开高低
    cs = pd.DataFrame(json.load(open(HERE / "inputs/csindex-000300-ohlc.json"))["rows"], columns=["d", "o", "h", "l", "c"])
    cs.index = pd.to_datetime(cs.d)
    j = df.join(cs, how="left")
    hl_missing = int(j.h.isna().sum())
    df2 = df.copy()
    df2["high"], df2["low"] = j.h.fillna(j.high), j.l.fillna(j.low)
    c1sig2, c1score2 = run.sig_c1(df2)
    sig2, _ = e9_signal(df2, c1sig2, cheap_m)
    cell2 = run.cell(df2, sig2, "E9 中证官网开高低")
    sub_hl = {
        "rows": len(df), "csindexMissing": hl_missing,
        "maxAbsDiff": {k: float((j[a] - j[b]).abs().max()) for k, a, b in (("high", "high", "h"), ("low", "low", "l"), ("close", "close", "c"))},
        "rsrsScoreMaxAbsDiff": float((c1score - c1score2).abs().max()),
        "rsrsStateDiffDays": int((c1sig != c1sig2).sum()), "e9SignalDiffDays": int((sig != sig2).sum()),
        "e9WithCsindex": {"cagr": cell2["C"]["cagr"], "mdd": cell2["C"]["mdd"]},
    }

    # 3) 口径替换：ERP 实时值改由 L-057 前推记录行提供；L-057 冻结快照与 L-135 输入逐月比较
    fw = json.load(open(ROOT / "scripts/research/erp-forward/frozen-window.json"))
    lg135 = {str(p): float(v) for p, v in pe.items()}
    y135 = {str(p): float(v) for p, v in ym.items()}
    diff_pe = [[r[0], r[2], lg135.get(r[0])] for r in fw["lg"] if lg135.get(r[0]) is None or abs(lg135[r[0]] - r[2]) > 1e-9]
    diff_y = [[r[0], r[2], y135.get(r[0])] for r in fw["y10"] if r[0] in y135 and abs(y135[r[0]] - r[2]) > 1e-9]
    # 若直接用 L-057 的口径（2026-11 用 11-27 值）算 2026-11 的 z，与 E9 口径（11-30）差多少
    erp_l057 = erp.copy()
    p11 = pd.Period("2026-11", "M")
    pe11 = next(r[2] for r in fw["lg"] if r[0] == "2026-11")
    y11 = next(r[2] for r in fw["y10"] if r[0] == "2026-11")
    erp_l057[p11] = 100 / pe11 - y11
    w = erp_l057.loc[:p11].iloc[-60:]
    z11_l057 = float((w.iloc[-1] - w.mean()) / w.std(ddof=1))
    sub_erp = {"peDiffMonths": diff_pe, "y10DiffMonths": diff_y,
               "nov2026": {"e9": {"pe": lg135["2026-11"], "y10": y135["2026-11"], "z": float(zz[p11])},
                           "l057Frozen": {"pe": pe11, "y10": y11, "z": z11_l057}}}

    # 4) 预热快照与「12-04 不是月末」的处理
    last = df.index[-1]
    assert str(last.date()) == WARMUP_END
    p12 = pd.Period("2026-12", "M")
    cheap_nov = float(cheap_m[p11])
    sig_0412_fwd = max(cheap_nov, float(c1sig.iloc[-1]))  # 前推口径：12 月未结束，12-04 用 11 月末的 ERP
    quirk = {"runPySignal20261204": float(sig.iloc[-1]), "runPyCheapDecPartial": float(cheap_m.get(p12, np.nan)),
             "forwardSignal20261204": sig_0412_fwd, "zDecPartial": float(zz.get(p12, np.nan))}

    # 5) 滚动 36 个月回放
    rp = replay36(df, sig, c1sig)
    counts = {}
    for r in rp:
        counts[r["verdict"]] = counts.get(r["verdict"], 0) + 1
    by_year = {}
    for r in rp:
        by_year.setdefault(r["start"][:4], {}).setdefault(r["verdict"], 0)
        by_year[r["start"][:4]][r["verdict"]] += 1
    big = sum(1 for r in rp if r["MH"] <= -0.2)

    # 参照序列（JS 对照用）：RSRS 值、状态、ERP 便宜、目标仓位、E9 与 RSRS 的净值（主窗口外也给，从 2005 起）
    w9, n9 = run.run_weights(df, sig)
    wr, nr = run.run_weights(df, c1sig)
    nav9 = (1 + n9).cumprod()
    navr = (1 + nr).cumprod()
    refrows = []
    for i, d in enumerate(df.index):
        sc = c1score.iloc[i]
        refrows.append([str(d.date()), None if np.isnan(sc) else round(float(sc), 10), int(c1sig.iloc[i]), int(cheap.iloc[i]), int(sig.iloc[i]),
                        float(f"{nav9.iloc[i]:.12g}"), float(f"{navr.iloc[i]:.12g}")])
    zmon = [[str(p), round(float(erp[p]), 10), None if np.isnan(zz[p]) else round(float(zz[p]), 10), int(cheap_m[p])] for p in erp.index]
    (HERE / "check-reference.json").write_text(json.dumps({
        "note": "L-135 run.py 口径（新浪开高低、乐咕 PE、东财 10 年国债、H00300、定存利率）逐日参照；行：[日期, RSRS 值, RSRS 状态, ERP 便宜(当日生效), E9 目标仓位, E9 净值(2005 起), RSRS 净值]",
        "inputs": {p.name: sha(p) for p in sorted((SRC / "inputs").glob("*.json"))},
        "rows": refrows, "erpMonths": zmon}, separators=(",", ":")) + "\n")

    out = {
        "study": "L-140", "source": "L-135 E9", "e9": e9, "e9ResultsJson": e9_ref, "e9MatchesResultsJson": same,
        "h00300MissingFilled": miss_h,
        "substitutionHL": sub_hl, "substitutionERP": sub_erp, "warmupEnd": quirk,
        "replay36": {"windows": len(rp), "counts": counts, "byStartYear": by_year, "hsDrawdown20Windows": big,
                     "first": rp[0]["start"] if rp else None, "last": rp[-1]["start"] if rp else None, "rows": rp},
        "latest": {"date": WARMUP_END, "rsrsScore": float(c1score.iloc[-1]), "rsrsState": int(c1sig.iloc[-1]),
                   "erpNov2026": float(erp[p11]), "zNov2026": float(zz[p11]), "cheapNov2026": cheap_nov},
    }
    (HERE / "check-python.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")

    if write_warmup:
        tail = cs.loc[:WARMUP_END].iloc[-WARMUP_BARS:]
        assert str(tail.index[-1].date()) == WARMUP_END
        months = list(erp.index[erp.index <= p11])[-ERP_MONTHS:]
        WARMUP.parent.mkdir(parents=True, exist_ok=True)
        WARMUP.write_text(json.dumps({
            "note": "L-140 前推冻结预热快照（SPEC 第 3 节）。bars：中证官网 000300 [日期, 最高, 最低, 收盘]，最后 640 个交易日至 2026-12-04；"
                    "erp：L-135 输入的月末 ERP 原料 [月份, 乐咕 PE 日期, 乐咕滚动 PE, 10 年国债日期, 10 年国债]，至 2026-11；"
                    "state：用 2005 年起的全历史（L-135 新浪序列，与中证官网逐日信号相同）算出的 2026-12-04 收盘 RSRS 状态与 E9 目标仓位。冻结后不改。",
            "study": "L-140", "generatedBy": "docs/research/erp-rsrs-forward-2026-12-06/check_formula.py --write-warmup",
            "sources": {"bars": "csindex index-perf 000300（docs/research/erp-rsrs-forward-2026-12-06/inputs/csindex-000300-ohlc.json）",
                        "erp": "docs/research/cn-timing-frontier-2026-12-06/inputs/lg-pe-csi300.json + em-cgb10y.json"},
            "bars": [[str(d.date()), float(r.h), float(r.l), float(r.c)] for d, r in tail.iterrows()],
            "erp": [[str(p), pe_date[p], float(pe[p]), ydate[p], float(ym[p])] for p in months],
            "state": {"date": WARMUP_END, "rsrsScore": round(float(c1score.iloc[-1]), 10), "rsrs": int(c1sig.iloc[-1]),
                      "cheapMonth": "2026-11", "cheap": int(cheap_nov), "erpZ": round(float(zz[p11]), 10), "signal": int(sig_0412_fwd)},
        }, ensure_ascii=False, indent=1) + "\n")

    print(json.dumps({k: out[k] for k in ("e9", "e9MatchesResultsJson", "warmupEnd", "latest")}, ensure_ascii=False, indent=1))
    print(json.dumps(sub_hl, ensure_ascii=False))
    print(json.dumps(sub_erp, ensure_ascii=False))
    print("replay", len(rp), counts, "bigdrop windows", big)
    print(json.dumps(by_year, ensure_ascii=False))


if __name__ == "__main__":
    main()
