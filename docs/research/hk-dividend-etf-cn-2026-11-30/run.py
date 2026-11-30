"""L-111 主实现：境内港股通高股息 / 港股红利类 ETF 实盘复核（审计 / 描述，不设门槛）。
按 SPEC.md（预注册冻结提交）执行。用法（研究目录内）：
  ../../../research-py/.venv/bin/python -I run.py      （worktree 里没有 .venv 时用主仓库的 research-py/.venv）
输出同目录 results.json。"""
import gzip
import hashlib
import json
import math
import os

import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
L083 = os.path.join(HERE, "..", "hk-timing-2026-11-30")
END = pd.Timestamp("2026-11-27")
W2_START = pd.Timestamp("2024-09-02")
W3_START = pd.Timestamp("2022-12-30")
LAST1Y = pd.Timestamp("2025-11-28")
CONTROL = "159920"
TAX = {"qdii_h_10": 0.10, "connect_20": 0.20, "redchip_28": 0.28}


def load(path, manifest):
    raw = gzip.open(path).read()
    want = json.load(open(manifest))["_file"][os.path.basename(path) + "_sha256_uncompressed"]
    assert hashlib.sha256(raw).hexdigest() == want, path
    return json.loads(raw)


D = load(os.path.join(HERE, "inputs.json.gz"), os.path.join(HERE, "inputs-manifest.json"))
O = load(os.path.join(L083, "inputs.json.gz"), os.path.join(L083, "inputs-manifest.json"))
U = D["universe"]
SEL = U["selected"]
META = {c["code"]: c for c in U["candidates"]}


def ser(rows, col=1):
    s = pd.Series({pd.Timestamp(r[0]): float(r[col]) for r in rows}).sort_index()
    s = s[~s.index.duplicated(keep="last")]
    return s[s.index <= END]


def pct(x):
    return None if x is None or (isinstance(x, float) and math.isnan(x)) else round(float(x) * 100, 4)


def r6(x):
    return None if x is None or (isinstance(x, float) and math.isnan(x)) else round(float(x), 6)


# ------------------------------------------------------------------ 事件与比例复权
def events(code):
    f = D[f"fhsp_{code}"]
    dv = {}
    for d in f["dividends"]:
        t = pd.Timestamp(d["ex"])
        dv[t] = dv.get(t, 0.0) + d["per10"] / 10.0
    sp = {}
    for s in f["splits"]:
        a, b = s["ratio"].split(":")
        sp[pd.Timestamp(s["date"])] = float(b) / float(a)
    return dv, sp


def tr_level(close, dv, sp):
    """比例复权总收益水平（首日 = 1）：r_t = (C_t·m_t + D_t)/C_{t−1} − 1。
    事件日不在序列里时落到其后第一个有数据的日子。"""
    idx = close.index
    Dt = pd.Series(0.0, index=idx); Mt = pd.Series(1.0, index=idx)
    for t, v in dv.items():
        j = idx.searchsorted(t)
        if 0 < j < len(idx):
            Dt.iloc[j] += v
    for t, k in sp.items():
        j = idx.searchsorted(t)
        if 0 < j < len(idx):
            Mt.iloc[j] *= k
    r = (close * Mt + Dt) / close.shift(1) - 1
    r.iloc[0] = 0.0
    return (1 + r).cumprod()


# ------------------------------------------------------------------ 指数与对照
h20915 = ser(D["csi_h20915"]); h20914 = ser(D["csi_h20914"]); p930915 = ser(D["csi_930915"])
h20840 = ser(D["csi_h20840"]); p930840 = ser(D["csi_930840"])
fx = (h20915 / h20914).dropna()  # 港元 → 人民币（比例常数无关）

hsi = ser(O["yahoo_hsi_daily"])
p2800, q2800 = ser(O["em_2800_fqt0"]), ser(O["em_2800_fqt2"])
j2800 = (q2800 - p2800).diff()
d2800 = j2800[j2800.abs() > 1e-6].dropna()  # 除息日 → 每单位分红（L-075 / L-083 / L-098 同法）
hr = hsi.pct_change()
p28_prev = p2800.reindex(hsi.index).ffill().shift(1)
div_y = pd.Series(0.0, index=hsi.index)
for t, v in d2800.items():
    j = hsi.index.searchsorted(t)
    if 0 < j < len(hsi.index):
        div_y.iloc[j] += v / p28_prev.iloc[j]
hsi_tr_hkd = (1 + (hr + div_y).fillna(0.0)).cumprod()
hsi_tr_cny = (hsi_tr_hkd.reindex(fx.index) * fx).dropna()
gtr = ser(O["em_hsigtri_daily"])
gtr_cny = (gtr.reindex(fx.index) * fx).dropna()

# CLARIFY-1：港币兑人民币中间价（国家外汇管理局），基金估值汇率口径；中证人民币版指数的换算汇率与之逐年不同
FXD = load(os.path.join(HERE, "inputs-fx.json.gz"), os.path.join(HERE, "inputs-fx-manifest.json"))
mid = ser(FXD["safe_hkdcny_mid"])


def times_mid(s):
    m = mid.reindex(s.index.union(mid.index)).ffill().reindex(s.index)  # 港股交易日而内地无中间价时沿用上一个中间价
    return (s * m).dropna()


h20914_mid = times_mid(h20914); h20839_mid = times_mid(ser(D["csi_h20839"])); gtr_mid = times_mid(gtr)
hsi_tr_mid = times_mid(hsi_tr_hkd)

ETF = {}
for c in SEL + [CONTROL]:
    tx = D[f"tx_{c}_daily"]
    close = ser(tx, 2)
    amount = ser(tx, 6)  # 万元
    nav = ser(D[f"nav_{c}"], 1)
    dv, sp = events(c)
    first = close.index[0]
    ETF[c] = {"close": close, "amount": amount, "nav": nav, "dv": dv, "sp": sp, "first": first,
              "P": tr_level(close, dv, sp), "N": tr_level(nav[nav.index >= first], dv, sp)}

OWN = {c: ("H20915", h20915) for c in SEL if (META[c]["trackIndex"] or "").startswith("中证港股通高股息投资")}
OWN.update({c: ("H20840", h20840) for c in SEL if (META[c]["trackIndex"] or "").startswith("中证港股通高股息精选")})
OWN[CONTROL] = ("HSIGTRI×FX", gtr_cny)
OWN_MID = {c: ("H20914×中间价", h20914_mid) for c in OWN if OWN[c][0] == "H20915"}
OWN_MID.update({c: ("H20839×中间价", h20839_mid) for c in OWN if OWN[c][0] == "H20840"})
OWN_MID[CONTROL] = ("HSIGTRI×中间价", gtr_mid)


# ------------------------------------------------------------------ 指标
def cut(s, a, b=END):
    return s[(s.index >= a) & (s.index <= b)]


def ann_of(s):
    if len(s) < 2:
        return None
    days = (s.index[-1] - s.index[0]).days
    return (s.iloc[-1] / s.iloc[0]) ** (365.25 / days) - 1


def mdd_of(s):
    v = s / s.cummax() - 1
    t = v.idxmin()
    peak = s[:t].idxmax()
    return float(v.min()), peak.strftime("%Y-%m-%d"), t.strftime("%Y-%m-%d")


def pair(a, b, start):
    a, b = cut(a, start), cut(b, start)
    common = a.index.intersection(b.index)
    return a.reindex(common), b.reindex(common)


def te_weekly(a, b):
    k = a.index.to_period("W-SUN")
    wa, wb = a.groupby(k).last(), b.groupby(k).last()
    d = wa.pct_change() - wb.pct_change()
    return float(d.dropna().std(ddof=1) * math.sqrt(52))


def window_metrics(c, start):
    e = ETF[c]
    P, N = cut(e["P"], start), cut(e["N"], start)
    out = {"start": P.index[0].strftime("%Y-%m-%d"), "end": P.index[-1].strftime("%Y-%m-%d"),
           "days": int((P.index[-1] - P.index[0]).days)}
    out["price_ann"] = pct(ann_of(P)); m = mdd_of(P); out["price_mdd"] = pct(m[0]); out["price_mdd_peak"], out["price_mdd_trough"] = m[1], m[2]
    out["nav_ann"] = pct(ann_of(N)); m = mdd_of(N); out["nav_mdd"] = pct(m[0])
    out["price_cum"] = pct(P.iloc[-1] / P.iloc[0] - 1)
    # 对 H20915（L-098 指数，人民币全收益）
    a, b = pair(e["P"], h20915, start)
    out["vs_h20915_price"] = {"etf_ann": pct(ann_of(a)), "idx_ann": pct(ann_of(b)), "diff_pp": pct(ann_of(a) - ann_of(b)),
                              "te_weekly": pct(te_weekly(a, b)), "n": len(a)}
    a, b = pair(e["N"], h20915, start)
    out["vs_h20915_nav"] = {"etf_ann": pct(ann_of(a)), "idx_ann": pct(ann_of(b)), "diff_pp": pct(ann_of(a) - ann_of(b)),
                            "te_weekly": pct(te_weekly(a, b)), "n": len(a)}
    # 自身跟踪指数
    if c in OWN:
        name, idx = OWN[c]
        a, b = pair(e["N"], idx, start)
        if len(a) > 20:
            out["own_index"] = {"index": name, "nav_ann": pct(ann_of(a)), "idx_ann": pct(ann_of(b)),
                                "td_pp": pct(ann_of(a) - ann_of(b)), "te_weekly": pct(te_weekly(a, b)), "n": len(a),
                                "start": a.index[0].strftime("%Y-%m-%d")}
            if c != CONTROL:
                pi, pp = (p930915, h20915) if name == "H20915" else (p930840, h20840)
                ti, tp = pair(pp, pi, start)  # 全收益 vs 价格（同日）
                y = ann_of(ti) - ann_of(tp)
                fee = (float(META[c]["mgmtFee"].rstrip("%")) + float(META[c]["custodyFee"].rstrip("%"))) / 100
                implied = -(ann_of(a) - ann_of(b)) - fee
                out["tax"] = {"index_div_part_pp": pct(y), "fee_pp": pct(fee),
                              **{f"est_drag_{k}_pp": pct(y * v) for k, v in TAX.items()},
                              "implied_drag_ex_fee_pp": pct(implied), "implied_rate": r6(implied / y) if y > 0 else None}
    # CLARIFY-1 补充：港元全收益 × 中间价（基金估值汇率口径）
    a, b = pair(e["P"], h20914_mid, start)
    out["vs_h20914mid_price"] = {"etf_ann": pct(ann_of(a)), "idx_ann": pct(ann_of(b)), "diff_pp": pct(ann_of(a) - ann_of(b)),
                                 "te_weekly": pct(te_weekly(a, b)), "n": len(a)}
    a, b = pair(e["N"], h20914_mid, start)
    out["vs_h20914mid_nav"] = {"etf_ann": pct(ann_of(a)), "idx_ann": pct(ann_of(b)), "diff_pp": pct(ann_of(a) - ann_of(b)),
                               "te_weekly": pct(te_weekly(a, b)), "n": len(a)}
    if c in OWN_MID:
        name, idx = OWN_MID[c]
        a, b = pair(e["N"], idx, start)
        if len(a) > 20:
            td = ann_of(a) - ann_of(b)
            out["own_index_mid"] = {"index": name, "nav_ann": pct(ann_of(a)), "idx_ann": pct(ann_of(b)), "td_pp": pct(td),
                                    "te_weekly": pct(te_weekly(a, b)), "n": len(a), "start": a.index[0].strftime("%Y-%m-%d")}
            if "tax" in out:
                y = out["tax"]["index_div_part_pp"] / 100
                implied = -td - out["tax"]["fee_pp"] / 100
                out["tax"]["implied_drag_ex_fee_mid_pp"] = pct(implied)
                out["tax"]["implied_rate_mid"] = r6(implied / y) if y > 0 else None
    a, b = pair(h20914_mid, hsi_tr_mid, start)
    a, b = a[a.index >= P.index[0]], b[b.index >= P.index[0]]
    out["index_excess_mid"] = {"h20914mid_ann": pct(ann_of(a)), "hsi_tr_mid_ann": pct(ann_of(b)), "excess_pp": pct(ann_of(a) - ann_of(b))}
    # 恒指含息（人民币）与 159920
    a, b = pair(h20915, hsi_tr_cny, start)
    a, b = a[a.index >= P.index[0]], b[b.index >= P.index[0]]
    idx_ex = ann_of(a) - ann_of(b)
    out["index_excess"] = {"h20915_ann": pct(ann_of(a)), "hsi_tr_cny_ann": pct(ann_of(b)), "excess_pp": pct(idx_ex)}
    if c != CONTROL:
        res = {}
        for lab, S, K in (("price", e["P"], ETF[CONTROL]["P"]), ("nav", e["N"], ETF[CONTROL]["N"])):
            x, y = pair(S, K, start)
            ex = ann_of(x) - ann_of(y)
            res[lab] = {"etf_ann": pct(ann_of(x)), "c159920_ann": pct(ann_of(y)), "excess_pp": pct(ex),
                        "retention": r6(ex / idx_ex) if idx_ex is not None and idx_ex > 0.01 else None}
        out["vs_159920"] = res
    # 溢价折价
    cl, nv = cut(e["close"], start), cut(e["nav"], start)
    common = cl.index.intersection(nv.index)
    prem = cl.reindex(common) / nv.reindex(common) - 1
    l1 = prem[prem.index >= LAST1Y]
    out["premium"] = {"n": len(prem), "mean": pct(prem.mean()), "median": pct(prem.median()), "p05": pct(prem.quantile(0.05)),
                      "p95": pct(prem.quantile(0.95)), "max": pct(prem.max()), "max_date": prem.idxmax().strftime("%Y-%m-%d"),
                      "min": pct(prem.min()), "min_date": prem.idxmin().strftime("%Y-%m-%d"), "mean_abs": pct(prem.abs().mean()),
                      "last1y_mean": pct(l1.mean()), "last1y_max": pct(l1.max()), "last1y_min": pct(l1.min())}
    # 补充：只看港股开市日（中证港股通指数当天有点位）；港股休市而 A 股开市时净值不更新、也无法经港股通申赎套利，极值多在这些日子
    ph = prem[prem.index.isin(h20914.index)]
    out["premium_hk_open"] = {"n": len(ph), "mean": pct(ph.mean()), "p05": pct(ph.quantile(0.05)), "p95": pct(ph.quantile(0.95)),
                              "max": pct(ph.max()), "max_date": ph.idxmax().strftime("%Y-%m-%d"), "min": pct(ph.min()),
                              "min_date": ph.idxmin().strftime("%Y-%m-%d"), "mean_abs": pct(ph.abs().mean()),
                              "last1y_mean": pct(ph[ph.index >= LAST1Y].mean()), "hk_closed_days": int(len(prem) - len(ph))}
    am = cut(e["amount"], start)
    out["adv_yi"] = r6(am.mean() / 1e4)
    out["adv_last250_yi"] = r6(cut(e["amount"], start).iloc[-250:].mean() / 1e4)
    dv = {t: v for t, v in e["dv"].items() if P.index[0] < t <= END}
    out["dividends"] = {"count": len(dv), "sum_per_unit": r6(sum(dv.values()))}
    return out


def calendar_years(c):
    e = ETF[c]
    rows = {}
    for y in range(2021, 2027):
        a0 = pd.Timestamp(f"{y - 1}-12-31"); a1 = pd.Timestamp(f"{y}-12-31")
        P = e["P"]
        pre = P[P.index <= a0]
        seg = P[(P.index > a0) & (P.index <= a1)]
        if len(seg) < 20:
            continue
        base = pre.iloc[-1] if len(pre) else seg.iloc[0]
        partial = not len(pre)
        b0 = seg.index[0] if partial else pre.index[-1]

        def segret(S):
            s = S[(S.index >= b0) & (S.index <= a1)]
            return pct(s.iloc[-1] / s.iloc[0] - 1)
        rows[str(y)] = {"etf": pct(seg.iloc[-1] / base - 1), "h20915": segret(h20915), "c159920": segret(ETF[CONTROL]["P"]),
                        "hsi_tr_cny": segret(hsi_tr_cny), "partial_from": b0.strftime("%Y-%m-%d") if partial else None}
    return rows


# ------------------------------------------------------------------ 数据质量
def quality(c):
    tx = ser(D[f"tx_{c}_daily"], 2); sn = ser(D[f"sina_{c}_daily"], 1)
    com = tx.index.intersection(sn.index)
    diff = (tx.reindex(com) - sn.reindex(com)).abs()
    q = {"tx_rows": len(tx), "sina_rows": len(sn), "common": len(com), "tx_only": len(tx.index.difference(sn.index)),
         "sina_only": len(sn.index.difference(tx.index)), "max_abs_close_diff": r6(diff.max()), "n_diff_gt_0.0005": int((diff > 0.0005).sum())}
    if f"em_{c}_fqt0" in D:
        em = ser(D[f"em_{c}_fqt0"], 1); ce = tx.index.intersection(em.index)
        q["em_max_abs_close_diff"] = r6((tx.reindex(ce) - em.reindex(ce)).abs().max())
    # 分红送配表 vs 净值当日分红说明（pingzhongdata 的 unitMoney 只写「分红：每10份派现金元」、金额为空，只能核对日期）
    nav_div_dates = {r[0] for r in D[f"nav_{c}"] if "分红" in (r[2] or "")}
    dv, _ = events(c)
    ex_in = [t.strftime("%Y-%m-%d") for t in dv if t <= END]
    q["fhsp_divs_to_end"] = len(ex_in); q["nav_unitMoney_div_dates"] = len(nav_div_dates)
    q["fhsp_ex_matched_nav_date"] = sum(1 for d in ex_in if d in nav_div_dates)
    q["fhsp_unmatched"] = [d for d in ex_in if d not in nav_div_dates]
    q["nav_only"] = sorted(d for d in nav_div_dates if d not in ex_in)
    e = ETF[c]
    jumps = []
    for lab, S in (("price_tr", e["P"]), ("nav_tr", e["N"])):
        r = S.pct_change().dropna()
        for t, v in r[r.abs() > 0.12].items():
            jumps.append({"series": lab, "date": t.strftime("%Y-%m-%d"), "ret": pct(v)})
    q["jumps_gt_12pct"] = jumps
    return q


res = {"meta": {"spec": "SPEC.md", "end": END.strftime("%Y-%m-%d"), "w2_start": W2_START.strftime("%Y-%m-%d"),
                "w3_start_floor": W3_START.strftime("%Y-%m-%d"), "last1y_from": LAST1Y.strftime("%Y-%m-%d"),
                "inputs_sha256": json.load(open(os.path.join(HERE, "inputs-manifest.json")))["_file"]["inputs.json.gz_sha256_uncompressed"],
                "inputs_fx_sha256": json.load(open(os.path.join(HERE, "inputs-fx-manifest.json")))["_file"]["inputs-fx.json.gz_sha256_uncompressed"],
                "units": "百分数（年化、回撤、溢价、差）；adv 亿元；sum_per_unit 元/份"},
       "rule": U["rule"], "etfs": {}}
for c in SEL + [CONTROL]:
    m = META[c]
    e = ETF[c]
    w3s = max(W3_START, e["first"])
    res["etfs"][c] = {
        "name": m["listName"], "trackIndex": m["trackIndex"], "firstTrade": e["first"].strftime("%Y-%m-%d"),
        "netAssets": m["netAssets"], "mgmtFee": m["mgmtFee"], "custodyFee": m["custodyFee"],
        "fee_total_pct": round(float(m["mgmtFee"].rstrip("%")) + float(m["custodyFee"].rstrip("%")), 4),
        "qdiiStructure": m.get("qdiiStructure"), "qdiiQuotaInScope": "合格境内机构投资者" in D[f"jbgk_{c}"],
        "ownIndexAvailable": OWN.get(c, (None,))[0],
        "W1": window_metrics(c, e["first"]), "W2": window_metrics(c, W2_START),
        "W3": window_metrics(c, w3s), "W3_equals_W1": bool(w3s == e["first"]),
        "calendar": calendar_years(c), "quality": quality(c)}

# 最接近 L-098：W2 |年化差| 排序
rank = sorted(SEL, key=lambda c: abs(res["etfs"][c]["W2"]["vs_h20915_price"]["diff_pp"]))
res["closest_to_L098_W2"] = [{"code": c, "name": res["etfs"][c]["name"], "abs_diff_pp": abs(res["etfs"][c]["W2"]["vs_h20915_price"]["diff_pp"]),
                              "diff_pp": res["etfs"][c]["W2"]["vs_h20915_price"]["diff_pp"],
                              "te_weekly": res["etfs"][c]["W2"]["vs_h20915_price"]["te_weekly"],
                              "premium_last1y_mean": res["etfs"][c]["W2"]["premium"]["last1y_mean"]} for c in rank]
# 指数口径背景
ab = pair(h20915, p930915, pd.Timestamp("2014-11-28"))
res["background"] = {"L098_index_excess_pp_hkd_fee060": 8.11,
                     "h20915_div_part_pp_since_2014_11": pct(ann_of(ab[0]) - ann_of(ab[1])),
                     "fx_note": "汇率 = H20915 / H20914"}
json.dump(res, open(os.path.join(HERE, "results.json"), "w"), ensure_ascii=False, indent=1)
print("ok")
for c in SEL + [CONTROL]:
    r = res["etfs"][c]
    for w in ("W1", "W2", "W3"):
        x = r[w]
        print(c, w, x["start"], x["price_ann"], x["price_mdd"], x["nav_ann"], x["vs_h20915_price"]["diff_pp"],
              (x.get("own_index") or {}).get("td_pp"), (x.get("own_index") or {}).get("te_weekly"), x["premium"]["mean"],
              (x.get("vs_159920") or {}).get("price", {}).get("retention"), x["index_excess"]["excess_pp"])


# ------------------------------------------------------------------ 补充（报告项，SPEC 第 4 节之外的描述）：自身跟踪差逐年
def td_by_year(c, own=OWN):
    if c not in own:
        return None
    name, idx = own[c]
    a, b = pair(ETF[c]["N"], idx, ETF[c]["first"])
    out = {}
    for y in sorted(set(a.index.year)):
        a0 = a[a.index.year < y]
        seg = a[a.index.year == y]
        if len(seg) < 20:
            continue
        s0 = a0.index[-1] if len(a0) else seg.index[0]
        aa, bb = a[(a.index >= s0) & (a.index.year <= y)], b[(b.index >= s0) & (b.index.year <= y)]
        out[str(y)] = {"nav": pct(aa.iloc[-1] / aa.iloc[0] - 1), "index": pct(bb.iloc[-1] / bb.iloc[0] - 1),
                       "diff_pp": pct(aa.iloc[-1] / aa.iloc[0] - bb.iloc[-1] / bb.iloc[0]), "from": s0.strftime("%Y-%m-%d")}
    return out


for c in SEL + [CONTROL]:
    res["etfs"][c]["td_by_year"] = td_by_year(c)
    res["etfs"][c]["td_by_year_mid"] = td_by_year(c, OWN_MID)
json.dump(res, open(os.path.join(HERE, "results.json"), "w"), ensure_ascii=False, indent=1)
for c in SEL + [CONTROL]:
    if res["etfs"][c]["td_by_year"]:
        print(c, {y: v["diff_pp"] for y, v in res["etfs"][c]["td_by_year"].items()})
        print("  mid", {y: v["diff_pp"] for y, v in res["etfs"][c]["td_by_year_mid"].items()})
for c in SEL + [CONTROL]:
    for w in ("W1", "W2"):
        x = res["etfs"][c][w]
        print(c, w, "vsMidPx", x["vs_h20914mid_price"]["diff_pp"], "ownMidTD", (x.get("own_index_mid") or {}).get("td_pp"),
              (x.get("own_index_mid") or {}).get("te_weekly"), "tax", x.get("tax"), "R", (x.get("vs_159920") or {}).get("price"), x["index_excess_mid"])
