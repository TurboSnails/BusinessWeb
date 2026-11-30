#!/usr/bin/env python3
"""L-091 共用：L-077 统一月末口径（modules.py）+ CBOE 卖期权指数月收益 + ETF 月收益。

- 主仓库才有的未入库文件（AQR 原始表）在 worktree 缺失时改指向主仓库同一相对路径（只读），SHA 由 modules.load() 核对。
- CBOE 月收益按 SPEC 第 1 节的拼接规则，由 inputs/processed/cboe_month_end.csv（build.py 生成，SHA 写死）构造：
  收益月 m 若「现行文件」在 m−1 与 m 都有月末水平就用现行文件，否则用旧站月末总表；
  CLL 的现行文件只从 2019-06 起采用（2009-10 以前是旧口径残留，见 L-029 审计）；SPTR 1988-01 起用 Yahoo ^SP500TR。
- 只在内存里构造序列。
"""
from __future__ import annotations

import csv
import datetime as dt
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

PROC = HERE / "inputs" / "processed" / "cboe_month_end.csv"
PROC_SHA = None  # 由 SPEC 冻结时写入 inputs/processed/SHA256
RAW = HERE / "inputs" / "raw"
IDX = ["PUT", "BXM", "BXMD", "CNDR", "CMBO", "CLL", "BXY", "SPTR"]
CDN_MIN = {"CLL": "2019-06"}  # 现行文件最早采用的月末水平
FEE = 0.004  # 期权指数腿每年费用（ETF 费率代理），SPEC 第 1 节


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


def check_processed():
    want = (HERE / "inputs" / "processed" / "SHA256").read_text().split()[0]
    if _sha(PROC) != want:
        M.stop("cboe_month_end.csv SHA 不符（重跑 build.py 后需与冻结值一致）")


def cboe_returns():
    """{指数: {收益月: 月收益}}（毛收益，未扣费）与 {指数: {收益月: 'cdn'|'master'|'yahoo'}}。"""
    check_processed()
    rows = {}
    with open(PROC, newline="") as f:
        for rec in csv.DictReader(f):
            rows[rec["month"]] = rec
    ms = sorted(rows)

    def lvl(m, k, src):
        if m not in rows:
            return None
        col = {"master": f"{k}_master", "cdn": f"{k}_cdn", "yahoo": "SPTR_yahoo"}[src]
        v = rows[m].get(col, "")
        if v == "":
            return None
        if src == "cdn" and m < CDN_MIN.get(k, "0000"):
            return None
        return float(v)

    out, srcs = {}, {}
    for k in IDX:
        alt = "yahoo" if k == "SPTR" else "cdn"
        out[k], srcs[k] = {}, {}
        for a, b in zip(ms, ms[1:]):
            la, lb = lvl(a, k, alt), lvl(b, k, alt)
            if la is not None and lb is not None:
                out[k][b], srcs[k][b] = lb / la - 1, alt
                continue
            la, lb = lvl(a, k, "master"), lvl(b, k, "master")
            if la is not None and lb is not None:
                out[k][b], srcs[k][b] = lb / la - 1, "master"
    return out, srcs


def net(series, fee=FEE):
    return {t: r - fee / 12 for t, r in series.items()}


def etf_monthly(sym):
    """月末复权收盘的月收益（纽约时区日期；只用完整月份）。返回 ({月: 收益}, 首个交易月)。"""
    man = json.loads((HERE / "inputs" / "MANIFEST.json").read_text())
    p = RAW / f"{sym}_yahoo_chart.json"
    if _sha(p) != man[p.name]["sha256"]:
        M.stop(f"{p.name} SHA 不符")
    r = json.loads(p.read_text())["chart"]["result"][0]
    off = r["meta"].get("gmtoffset", -18000)
    ts, adj = r["timestamp"], r["indicators"]["adjclose"][0]["adjclose"]
    last = {}
    for t, a in zip(ts, adj):
        if a is None:
            continue
        d = dt.datetime.fromtimestamp(t + off, dt.timezone.utc).strftime("%Y-%m-%d")
        last[d[:7]] = (d, a)
    ms = sorted(last)
    return {b: last[b][1] / last[a][1] - 1 for a, b in zip(ms, ms[1:])}, ms[0]


def daily_put_sptr():
    """[(日期, PUT, SPTR)]，build.py 生成的日线（PUT 旧表 + 现行文件；SPTR 为 Yahoo）。"""
    p = HERE / "inputs" / "processed" / "daily_put_sptr.csv"
    want = (HERE / "inputs" / "processed" / "SHA256").read_text().split()[1]
    if _sha(p) != want:
        M.stop("daily_put_sptr.csv SHA 不符")
    with open(p, newline="") as f:
        return [(r["date"], float(r["PUT"]), float(r["SPTR"])) for r in csv.DictReader(f)]
