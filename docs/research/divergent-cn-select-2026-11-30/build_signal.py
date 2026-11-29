#!/usr/bin/env python3
"""L-076 信号层：把巨潮董监高买卖记录与 L-054 事件表聚合成月度计数（不读任何收益）。

输入：
  data-raw/divergent-cn-select/raw/cninfo_p_sysapi1030/{B,S}_*.json（本机，SHA-256 见 SOURCES.md）
  docs/research/insider-buyback-cn-2026-11-28/events-e1.csv / events-e2.csv（L-054 冻结）
  docs/research/etf-volume-2026-11-25/inputs.json（只取 H00300 的交易日历，不读收盘价）
输出：signal-monthly.csv（每个月末决策日一行），signal-meta.json（行数、筛选计数、SHA-256）

用法：python3 build_signal.py
"""
from __future__ import annotations

import csv
import glob
import hashlib
import json
import os
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
RAW = ROOT / "data-raw/divergent-cn-select/raw/cninfo_p_sysapi1030"
E1 = ROOT / "docs/research/insider-buyback-cn-2026-11-28/events-e1.csv"
E2 = ROOT / "docs/research/insider-buyback-cn-2026-11-28/events-e2.csv"
L018 = ROOT / "docs/research/etf-volume-2026-11-25/inputs.json"
CUT = "2023-10-31"
OPEN_MARKET = {"竞价交易", "二级市场买卖"}
WINDOWS = (1, 3, 6)  # 聚合月数（3 为主口径，1 / 6 为 E8 探索）


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def calendar() -> list[str]:
    rows = json.loads(L018.read_text(encoding="utf-8"))["targets"]["H00300"]["rows"]
    days = sorted({r[0] for r in rows if not r[0].endswith("-01-01")})  # 剔除查询起始日假行
    return [d for d in days if d <= CUT]


def month_ends(days: list[str]) -> list[str]:
    last = {}
    for d in days:
        last[d[:7]] = d
    return [last[m] for m in sorted(last)]


def load_records():
    files = sorted(glob.glob(str(RAW / "*.json")))
    files = [f for f in files if not os.path.basename(f).startswith("_")]
    stats = defaultdict(int)
    recs = []  # (declare, code, signed_shares)
    shas = {}
    for f in files:
        p = Path(f)
        shas[p.name] = sha(p)
        side = p.name[0]
        j = json.loads(p.read_text(encoding="utf-8"))
        for r in j.get("records") or []:
            stats["rows"] += 1
            if (r.get("ENDDATE") or "") > CUT:
                stats["after_cut"] += 1
                continue
            if r.get("F010V") not in OPEN_MARKET:
                stats["not_open_market"] += 1
                continue
            dec, end = (r.get("DECLAREDATE") or "")[:10], (r.get("ENDDATE") or "")[:10]
            if not dec or not end or dec < end:
                stats["bad_date"] += 1
                continue
            sh = r.get("F006N")
            if sh is None or float(sh) == 0:
                stats["zero_shares"] += 1
                continue
            sh = float(sh)
            if (side == "B" and sh < 0) or (side == "S" and sh > 0):
                stats["sign_mismatch_kept_by_sign"] += 1
            recs.append((dec, r["SECCODE"], sh))
            stats["kept"] += 1
    return recs, dict(stats), shas, len(files)


def main() -> None:
    days = calendar()
    mends = [d for d in month_ends(days) if d >= "2005-01-01"]
    recs, stats, shas, nfiles = load_records()
    recs.sort()
    e1d = [r["event_date"] for r in csv.DictReader(E1.open(encoding="utf-8"))]
    e2d = [r["event_date"] for r in csv.DictReader(E2.open(encoding="utf-8"))]
    out = []
    for i, d in enumerate(mends):
        row = {"ym": d[:7], "decision_day": d}
        for w in WINDOWS:
            lo = mends[i - w] if i - w >= 0 else "0000-00-00"
            net = defaultdict(float)
            for dec, code, sh in recs:
                if lo < dec <= d:
                    net[code] += sh
            nb = sum(1 for v in net.values() if v > 0)
            ns = sum(1 for v in net.values() if v < 0)
            row[f"buy{w}"] = nb
            row[f"sell{w}"] = ns
            row[f"npr{w}"] = "" if nb + ns == 0 else f"{(nb - ns) / (nb + ns):.12f}"
        prev = mends[i - 1] if i >= 1 else "0000-00-00"
        row["e1_events"] = sum(1 for x in e1d if prev < x <= d)  # 事件日落在 (d_{t-1}, d_t]
        row["e2_events"] = sum(1 for x in e2d if prev < x <= d)
        out.append(row)
    cols = list(out[0].keys())
    with (HERE / "signal-monthly.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=cols, lineterminator="\n")
        w.writeheader()
        w.writerows(out)
    manifest = "\n".join(f"{v}  {k}" for k, v in sorted(shas.items())) + "\n"
    (HERE / "cninfo-sha256.txt").write_text(manifest, encoding="utf-8")
    meta = {
        "files": nfiles,
        "manifestSha256": hashlib.sha256(manifest.encode()).hexdigest(),
        "recordStats": stats,
        "e1Sha256": sha(E1),
        "e2Sha256": sha(E2),
        "months": len(out),
        "signalSha256": sha(HERE / "signal-monthly.csv"),
    }
    (HERE / "signal-meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(meta, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
