"""L-106 冻结前单序列数据核对（不算任何组合 / 组件 / 对照的收益、回撤、夏普或相对表现）。
输出 DATA-CHECK.json。"""
import gzip, json, os, hashlib
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
R = os.path.dirname(HERE)


def load(d):
    raw = gzip.open(os.path.join(R, d, "inputs.json.gz")).read()
    want = json.load(open(os.path.join(R, d, "inputs-manifest.json")))["_file"]["inputs.json.gz_sha256_uncompressed"]
    assert hashlib.sha256(raw).hexdigest() == want, d
    return json.loads(raw)


def daily(rows):
    s = pd.Series({pd.Timestamp(r[0]): r[1] for r in rows if r[1] is not None}).sort_index().astype(float)
    return s[~s.index.duplicated(keep="last")]


def miss(ps):
    return {"count": len(ps), "first": str(ps[0]) if ps else None, "last": str(ps[-1]) if ps else None}


def me(s):
    return s.groupby(s.index.to_period("M")).last()


A = load("cn-us-allocation-2026-11-30")
H = load("hk-dividend-2026-11-30")
O = load("hk-timing-2026-11-30")
N = load("cross-market-combo-2026-11-30")
out = {}
chus = me(daily(A["fred_dexchus"])); hkus = me(daily(N["fred_dexhkus"]))
hkcny = (chus / hkus).dropna()
h14 = me(daily(H["csi_h20914"])); h15 = me(daily(H["csi_h20915"]))
implied = (h15 / h14)
ratio_ret = (implied.pct_change() - hkcny.pct_change()).dropna()
win = pd.period_range("2014-12", "2026-10", freq="M")
rr = ratio_ret.reindex(win).dropna()
out["hkcny_vs_csi_implied"] = {"months": int(len(rr)), "mean_abs_monthly_diff": float(rr.abs().mean()),
                               "max_abs_monthly_diff": float(rr.abs().max()),
                               "cum_drift_implied_over_fred": float((implied.reindex(win).iloc[-1] / implied.loc[pd.Period('2014-11', 'M')]) /
                                                                     (hkcny.reindex(win).iloc[-1] / hkcny.loc[pd.Period('2014-11', 'M')]) - 1)}
cov = {}
for k, s in {"H00300": me(daily(A["csi_h00300"])), "SP500TR": me(daily(A["yh_sp500tr"])), "DEXCHUS": chus, "DEXHKUS": hkus,
             "H20915": h15, "H20914": h14, "HSHDYI": me(daily(H["em_hshdyi_daily"])), "HSI": me(daily(O["yahoo_hsi_daily"])),
             "2800": me(daily(O["em_2800_fqt0"]))}.items():
    cov[k] = {"first": str(s.index[0]), "last": str(s.index[-1]),
              "missing_in_2007-06..2026-10": miss([p for p in pd.period_range("2007-06", "2026-10", freq="M") if p not in s.index])}
cnr = {pd.Period(r[0][:7], "M"): r[1] for r in A["fred_ir3tib01cnm156n"] if r[1] is not None}
cov["IR3TIB"] = {"first": str(min(cnr)), "last": str(max(cnr)),
                 "missing_in_2007-06..2026-10": miss([p for p in pd.period_range("2007-06", "2026-10", freq="M") if p not in cnr])}
out["coverage"] = cov
t = json.load(open(os.path.join(R, "robustness-2026-11-25/inputs.json")))["realtime"]
tier = {r["d"]: r["pageFinal"] for r in t}
w = [tier[str(p)] for p in pd.period_range("2014-11", "2026-09", freq="M")]
out["v22_tiers_signal_2014-11..2026-09"] = {k: w.count(k) for k in sorted(set(w))}
out["v22_tiers_last"] = t[-1]["d"]
cb = json.load(open(os.path.join(R, "cbond-double-low-2026-11-30/results.json")))["navMonthly"]
out["cbond_navMonthly_keys"] = {k: (type(v).__name__, (v[:2] if isinstance(v, list) else list(v)[:3])) for k, v in cb.items()}
json.dump(out, open(os.path.join(HERE, "DATA-CHECK.json"), "w"), ensure_ascii=False, indent=1, default=str)
print(json.dumps(out, ensure_ascii=False, indent=1, default=str)[:4000])
