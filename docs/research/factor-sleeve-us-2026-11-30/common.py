#!/usr/bin/env python3
"""L-081 共用：在 L-077 统一月末口径（`strategy-optimize-2026-11-30/modules.py`）上加载 KF 大市值因子腿与 ETF 月收益。

- 主仓库才有的未入库文件（AQR 原始表）在 worktree 里缺失时，改指向主仓库同一相对路径（只读）；SHA 由 modules.load() 照常核对。
- KF 腿来自 L-042 冻结的 legs_us.csv（截到 2023-10），按 SHA 核对；本模块拒绝返回 2023-10 以后的任何 KF 腿收益。
- 只在内存里构造序列，不把月度序列写盘。
"""
from __future__ import annotations

import csv
import hashlib
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
MAIN = Path("/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb")
sys.path.insert(0, str(ROOT / "docs/research/strategy-optimize-2026-11-30"))
import modules as M  # noqa: E402

LEGS = ROOT / "docs/research/style-rotation-2026-11-28/inputs/legs_us.csv"
LEGS_SHA = "b22f82514b32f1038bfe9bf559b4f1f0210327e45669a4c16be5160409f159a3"
KF_CUTOFF = "2023-10"
RAW = HERE / "inputs" / "raw"


def _sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def load_modules():
    for k, p in list(M.P.items()):
        if not p.exists():
            alt = MAIN / p.relative_to(M.ROOT)
            if not alt.exists():
                M.stop(f"缺输入 {p}")
            M.P[k] = alt
    return M.load()


def load_legs():
    if _sha(LEGS) != LEGS_SHA:
        M.stop("legs_us.csv SHA 不符")
    out = {}
    with open(LEGS, newline="") as f:
        for rec in csv.DictReader(f):
            m = rec["month"]
            if m > KF_CUTOFF:
                M.stop("legs_us.csv 含 2023-10 以后的月份")
            for k in ("M+", "M-", "P+", "P-", "I+", "I-", "MKT", "RF"):
                if rec[k] != "":
                    out.setdefault(k, {})[m] = float(rec[k])
    return out


def etf_monthly(sym):
    """月末复权收盘的月收益（只用完整月份；纽约时区日期）。"""
    import datetime as dt
    man = json.loads((HERE / "inputs" / "MANIFEST.json").read_text())
    p = RAW / f"{sym}_yahoo_chart.json"
    if _sha(p) != man[f"raw/{p.name}"]:
        M.stop(f"{p.name} SHA 不符")
    r = json.loads(p.read_text())["chart"]["result"][0]
    off = r["meta"].get("gmtoffset", -18000)
    ts, adj = r["timestamp"], r["indicators"]["adjclose"][0]["adjclose"]
    last = {}
    for t, a in zip(ts, adj):
        if a is None:
            continue
        d = dt.datetime.utcfromtimestamp(t + off).strftime("%Y-%m-%d")
        last[d[:7]] = (d, a)
    ms = sorted(last)
    return {b: last[b][1] / last[a][1] - 1 for a, b in zip(ms, ms[1:])}, ms[0]
