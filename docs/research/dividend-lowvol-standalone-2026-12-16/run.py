#!/usr/bin/env python3
"""L-149 红利低波单独持有：描述性回测（不判定）。只读仓库里的冻结快照，输出同目录 results.json。

运行：research-py/.venv/bin/python -I docs/research/dividend-lowvol-standalone-2026-12-16/run.py
"""
import gzip
import json
import math
from pathlib import Path

HERE = Path(__file__).resolve().parent
R = HERE.parent
END = "2026-11-30"

L145 = json.loads(gzip.decompress((R / "shibor-rotation-cn-2026-12-14/inputs.json.gz").read_bytes()))
AUD = json.loads(gzip.decompress((R / "etf-adjust-audit-2026-11-30/inputs-raw.json.gz").read_bytes()))


def series(rows):
    return {r[0]: float(r[1]) for r in rows if r[0] <= END}


IDX = {"LV": series(L145["csi_H20269"]), "H": series(L145["csi_H00300"]), "DIV": series(L145["csi_H00922"])}
ETF = {r[0]: float(r[2]) for r in AUD["kline"]["512890_fqt2"] if r[0] <= END}  # [date, open, close, high, low]
CAL = sorted(set(IDX["LV"]) & set(IDX["H"]) & set(IDX["DIV"]))
assert CAL[0] == "2005-12-30" and CAL[-1] == END, (CAL[0], CAL[-1])
LABEL = {"LV": "红利低波全收益", "H": "沪深 300 全收益", "DIV": "中证红利全收益", "ETF": "512890 红利低波 ETF（实际价格）"}


def years(d0, d1):
    from datetime import date
    a, b = date.fromisoformat(d0), date.fromisoformat(d1)
    return (b - a).days / 365.25


def stats(px, dates):
    """px: dict date→价格；dates：升序交易日（首日为起点收盘）。"""
    v = [px[d] for d in dates]
    cagr = (v[-1] / v[0]) ** (1 / years(dates[0], dates[-1])) - 1
    peak, mdd = v[0], 0.0
    for x in v:
        peak = max(peak, x)
        mdd = min(mdd, x / peak - 1)
    rets = [v[i] / v[i - 1] - 1 for i in range(1, len(v))]
    mu = sum(rets) / len(rets)
    sd = math.sqrt(sum((r - mu) ** 2 for r in rets) / (len(rets) - 1))
    vol = sd * math.sqrt(252)
    return {"cagr": cagr, "mdd": mdd, "vol": vol, "sharpe": (mu * 252) / vol if vol else None, "days": len(dates), "from": dates[0], "to": dates[-1]}


def window(d0, d1, keys=("LV", "H", "DIV")):
    ds = [d for d in CAL if d0 <= d <= d1]
    out = {k: stats(IDX[k], ds) for k in keys}
    lv, h = out["LV"], out["H"]
    out["vsH"] = {"dCagr": (lv["cagr"] - h["cagr"]) * 100, "dMdd": (abs(lv["mdd"]) - abs(h["mdd"])) * 100}
    out["vsH"]["pass"] = out["vsH"]["dCagr"] > out["vsH"]["dMdd"] and out["vsH"]["dCagr"] >= -1
    return out


WINDOWS = [
    ("全期（含发布前回填）", "2005-12-30", END),
    ("回填段（指数发布前）", "2005-12-30", "2013-12-31"),
    ("指数发布后", "2013-12-31", END),
    ("L-053 窗口", "2014-01-02", "2023-10-31"),
    ("L-053 之后", "2023-10-31", END),
    ("2020 年起", "2019-12-31", END),
]
windows = [{"name": n, "d0": a, "d1": b, **window(a, b)} for n, a, b in WINDOWS]

# L-053 核对（已发布：C1 12.46% / −42.62%，B 6.67% / −46.16%）
w053 = next(w for w in windows if w["name"] == "L-053 窗口")
recon = {"LV": [round(w053["LV"]["cagr"] * 100, 2), round(w053["LV"]["mdd"] * 100, 2)], "H": [round(w053["H"]["cagr"] * 100, 2), round(w053["H"]["mdd"] * 100, 2)],
         "pub": {"LV": [12.46, -42.62], "H": [6.67, -46.16]}}

# 512890 实盘段
eds = [d for d in sorted(ETF) if d in IDX["LV"]]
etf = {"ETF": stats(ETF, eds), "LV": stats(IDX["LV"], eds), "H": stats(IDX["H"], eds)}
etf["gapPerYear"] = (etf["ETF"]["cagr"] - etf["LV"]["cagr"]) * 100
eds22 = [d for d in eds if d >= "2021-12-31"]
etf["since2022"] = {"ETF": stats(ETF, eds22), "LV": stats(IDX["LV"], eds22)}
etf["since2022"]["gapPerYear"] = (etf["since2022"]["ETF"]["cagr"] - etf["since2022"]["LV"]["cagr"]) * 100
etf["yearly"] = []
_prev = eds[0]
for y in sorted({d[:4] for d in eds}):
    _last = max(d for d in eds if d[:4] == y)
    etf["yearly"].append({"year": y, "from": _prev, "to": _last, "ETF": ETF[_last] / ETF[_prev] - 1, "LV": IDX["LV"][_last] / IDX["LV"][_prev] - 1})
    _prev = _last

# 逐年
yearly = []
ylist = sorted({d[:4] for d in CAL})
for y in ylist[1:]:
    prev = max(d for d in CAL if d[:4] < y)
    last = max(d for d in CAL if d[:4] == y)
    yearly.append({"year": y, "partial": last < f"{y}-12-28", **{k: IDX[k][last] / IDX[k][prev] - 1 for k in ("LV", "H", "DIV")}})

# 危机段与牛段（同 L-147）
SEGS = [("2008", "2007-10-17", "2008-11-04"), ("2015 股灾", "2015-06-15", "2016-01-28"), ("2018", "2018-01-02", "2018-12-28"),
        ("2021–24 慢熊", "2021-02-18", "2024-02-05"), ("牛 2006–07", "2006-01-04", "2007-10-16"), ("牛 2014–15", "2014-07-01", "2015-06-12"),
        ("牛 2024-09 起", "2024-09-23", END)]


def seg_ret(k, a, b):
    ds = [d for d in CAL if a <= d <= b]
    return IDX[k][ds[-1]] / IDX[k][ds[0]] - 1


segments = [{"name": n, "from": a, "to": b, **{k: seg_ret(k, a, b) for k in ("LV", "H", "DIV")}} for n, a, b in SEGS]

# 滚动 3 年（按月末起点）
month_ends = [max(d for d in CAL if d[:7] == m) for m in sorted({d[:7] for d in CAL})]
roll = []
for i, a in enumerate(month_ends):
    if i + 36 >= len(month_ends):
        break
    b = month_ends[i + 36]
    ds = [d for d in CAL if a <= d <= b]
    s = {k: stats(IDX[k], ds) for k in ("LV", "H")}
    roll.append({"from": a, "to": b, "lv": s["LV"]["cagr"], "h": s["H"]["cagr"], "lvMdd": s["LV"]["mdd"], "hMdd": s["H"]["mdd"]})


def roll_summary(rows):
    n = len(rows)
    return {"n": n, "beatCagr": sum(r["lv"] > r["h"] for r in rows) / n, "shallowerMdd": sum(r["lvMdd"] > r["hMdd"] for r in rows) / n,
            "worst": min(rows, key=lambda r: r["lv"]), "worstH": min(rows, key=lambda r: r["h"])}


rolling = {"all": roll_summary(roll), "post2014": roll_summary([r for r in roll if r["from"] >= "2013-12-31"])}

# 红利低波自身最深的 5 次回撤（不重叠）
v = [(d, IDX["LV"][d]) for d in CAL]
episodes, peak_d, peak_v, trough_d, trough_v = [], v[0][0], v[0][1], v[0][0], v[0][1]
for d, x in v[1:]:
    if x >= peak_v:
        if trough_v / peak_v - 1 < -0.10:
            episodes.append({"peak": peak_d, "trough": trough_d, "recover": d, "dd": trough_v / peak_v - 1})
        peak_d, peak_v, trough_d, trough_v = d, x, d, x
    elif x < trough_v:
        trough_d, trough_v = d, x
if trough_v / peak_v - 1 < -0.10:
    episodes.append({"peak": peak_d, "trough": trough_d, "recover": None, "dd": trough_v / peak_v - 1})
episodes = sorted(episodes, key=lambda e: e["dd"])[:5]

# 集中度：2021-02-18 至 2024-02-05 换成沪深 300 同期收益
A, B = "2021-02-18", "2024-02-05"


def swapped(d0, d1):
    ds = [d for d in CAL if d0 <= d <= d1]
    g = 1.0
    for i in range(1, len(ds)):
        k = "H" if A < ds[i] <= B else "LV"
        g *= IDX[k][ds[i]] / IDX[k][ds[i - 1]]
    return g ** (1 / years(ds[0], ds[-1])) - 1


conc = {}
for name, d0 in (("全期", "2005-12-30"), ("指数发布后", "2013-12-31")):
    w = window(d0, END)
    conc[name] = {"lv": w["LV"]["cagr"], "h": w["H"]["cagr"], "lvSwapped": swapped(d0, END)}

out = {"asOf": "2026-12-16", "end": END, "labels": LABEL, "recon053": recon, "windows": windows, "etf": etf, "yearly": yearly,
       "segments": segments, "rolling": rolling, "episodes": episodes, "concentration": conc}
(HERE / "results.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))

pc = lambda x: f"{x * 100:.2f}%"  # noqa: E731
for w in windows:
    print(f"{w['name']:<14} LV {pc(w['LV']['cagr'])} / {pc(w['LV']['mdd'])}  H {pc(w['H']['cagr'])} / {pc(w['H']['mdd'])}  DIV {pc(w['DIV']['cagr'])} / {pc(w['DIV']['mdd'])}  Δ {w['vsH']['dCagr']:+.2f} / {w['vsH']['dMdd']:+.2f} {'过线' if w['vsH']['pass'] else '不过'}")
print("L-053 核对", recon)
print("ETF", {k: (pc(etf[k]['cagr']), pc(etf[k]['mdd'])) for k in ('ETF', 'LV', 'H')}, f"跟踪差 {etf['gapPerYear']:+.2f}/年", etf["ETF"]["from"])
print("ETF 2022 起", f"{etf['since2022']['gapPerYear']:+.2f}/年", [(y["year"], round((y["ETF"] - y["LV"]) * 100, 2)) for y in etf["yearly"]])
print("滚动 3 年", {k: (v['n'], round(v['beatCagr'], 3), round(v['shallowerMdd'], 3), v['worst']['from'], pc(v['worst']['lv'])) for k, v in rolling.items()})
print("最深回撤", [(e["peak"], e["trough"], e["recover"], pc(e["dd"])) for e in episodes])
print("集中度", {k: {kk: pc(vv) for kk, vv in v.items()} for k, v in conc.items()})
print("段", [(s["name"], pc(s["LV"]), pc(s["H"]), pc(s["DIV"])) for s in segments])
