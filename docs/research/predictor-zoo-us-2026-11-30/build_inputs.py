#!/usr/bin/env python3
"""L-090 取数：把 Amit Goyal 个人主页公开的月度预测变量表转成本目录的输入快照（只取数，不算任何预测或收益）。

来源（2026-11-30 下载，免费公开，https://sites.google.com/view/agoyal145）：
- GW_FILE：Goyal & Welch (2008) 更新版「Updated data (lty from FRED; ltr/corpr from Bloomberg indices from 2022)」，
  样本到 2025-12（Google Drive id 1qwpl2R_DNujpU5YUkk8lacP1tTeMb9iJ，Monthly 表）。
- GWZ_FILE：Goyal, Welch & Zafirov (2024) 「All data up to 2025, combining GW (2008) and GWZ (2024) in one file」
  （id 17mw_IpaiLFDrGnrPRQ2o1ugV5nJsZuD1）。只取 shtint（Rapach-Ringgenberg-Zhou 2016 卖空兴趣，ReadMe 注明
  「Only full-sample version here」，含前视，只作探索对照），另用 price / d12 / e12 / ret / Rfree 核对两份文件一致。

用法：python build_inputs.py <GW_FILE.xlsx> <GWZ_FILE.xlsx>
输出：inputs/gw-monthly-2025.csv、inputs/manifest.json
"""
from __future__ import annotations

import csv
import hashlib
import json
import math
import sys
import warnings
from pathlib import Path

import openpyxl

sys.dont_write_bytecode = True
warnings.filterwarnings("ignore")
HERE = Path(__file__).resolve().parent
OUT = HERE / "inputs"

GW_SHA = "8d210b779442a5a9206702060aac67c1de4283186c0f167ebdb4488d149be872"
GWZ_SHA = "be74347c37d387fcdeeaf1f24a1332a6382f47943dd331906a5f9de0a30fe480"
GW_COLS = ["Index", "D12", "E12", "b/m", "tbl", "AAA", "BAA", "lty", "ntis", "Rfree", "infl", "ltr", "corpr", "svar", "CRSP_SPvw"]
FIRST, LAST = "1925-01", "2025-12"


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def num(v):
    if v is None or v == "NaN" or (isinstance(v, str) and not v.strip()):
        return None
    v = float(v)
    return None if math.isnan(v) else v


def read_sheet(path, sheet):
    ws = openpyxl.load_workbook(path, read_only=True, data_only=True)[sheet]
    rows = list(ws.iter_rows(values_only=True))
    head = [str(h) if h is not None else "" for h in rows[0]]
    out = {}
    for r in rows[1:]:
        if r[0] is None:
            continue
        ym = int(r[0])
        key = f"{ym // 100:04d}-{ym % 100:02d}"
        out[key] = {h: num(v) for h, v in zip(head[1:], r[1:]) if h}
    return out


def main(gw_path, gwz_path):
    if sha(gw_path) != GW_SHA or sha(gwz_path) != GWZ_SHA:
        raise SystemExit("停止：下载文件 SHA 与登记不符")
    gw = read_sheet(gw_path, "Monthly")
    gwz = read_sheet(gwz_path, "Monthly")
    keys = [k for k in sorted(gw) if FIRST <= k <= LAST]
    worst = 0.0
    for k in keys:
        for a, b in [("Index", "price"), ("D12", "d12"), ("E12", "e12"), ("CRSP_SPvw", "ret"), ("Rfree", "Rfree")]:
            x, y = gw[k].get(a), gwz.get(k, {}).get(b)
            if x is None and y is None:
                continue
            if x is None or y is None:
                raise SystemExit(f"停止：{k} {a} 一边缺失")
            worst = max(worst, abs(x - y))
    rows = []
    for k in keys:
        rec = {"month": k}
        for c in GW_COLS:
            rec[c] = gw[k].get(c)
        rec["shtint_fullsample"] = gwz.get(k, {}).get("shtint")
        rows.append(rec)
    OUT.mkdir(exist_ok=True)
    cols = ["month"] + GW_COLS + ["shtint_fullsample"]
    path = OUT / "gw-monthly-2025.csv"
    with open(path, "w", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(cols)
        for rec in rows:
            w.writerow([rec["month"]] + ["" if rec[c] is None else repr(rec[c]) for c in cols[1:]])
    avail = {}
    for c in cols[1:]:
        ks = [r["month"] for r in rows if r[c] is not None]
        gaps = [r["month"] for r in rows if r[c] is None and ks and ks[0] <= r["month"] <= ks[-1]]
        avail[c] = {"first": ks[0] if ks else None, "last": ks[-1] if ks else None, "gapsInside": gaps}
    manifest = {
        "downloadedAt": "2026-11-30",
        "sources": {
            "gw": {"file": "Goyal-Welch updated monthly data (sample to 2025-12)", "driveId": "1qwpl2R_DNujpU5YUkk8lacP1tTeMb9iJ",
                   "page": "https://sites.google.com/view/agoyal145", "sha256": GW_SHA, "sheet": "Monthly"},
            "gwz": {"file": "GW (2008) + GWZ (2024) combined, full-sample version, to 2025-12", "driveId": "17mw_IpaiLFDrGnrPRQ2o1ugV5nJsZuD1",
                    "page": "https://sites.google.com/view/agoyal145", "sha256": GWZ_SHA, "sheet": "Monthly",
                    "used": ["shtint (exploration only; full-sample detrended = look-ahead)", "price/d12/e12/ret/Rfree cross-check"]},
        },
        "crossFileMaxDiff": worst,
        "csv": {"path": "inputs/gw-monthly-2025.csv", "sha256": sha(path), "rows": len(rows), "first": keys[0], "last": keys[-1]},
        "availability": avail,
    }
    (OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n")
    print(json.dumps({"rows": len(rows), "crossFileMaxDiff": worst, "csv_sha": manifest["csv"]["sha256"]}))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
