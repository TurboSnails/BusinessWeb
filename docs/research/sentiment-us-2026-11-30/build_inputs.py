#!/usr/bin/env python3
"""L-097 取数整理：把 2026-11-30 下载的公开数据整理成本目录 inputs/ 下的冻结快照。

用法（下载的原始文件放在独立目录，路径作参数传入）：
  research-py/.venv/bin/python -I docs/research/sentiment-us-2026-11-30/build_inputs.py \
      <SENTIMENT.xlsx> <tbmics.csv>

来源：
- Baker-Wurgler 情绪数据 https://pages.stern.nyu.edu/~jwurgler/data/SENTIMENT.xlsx（README 写 UPDATED: March, 2026；
  1958-01 至 2025-12；含 SENT、SENT_ORTH 与五个原始代理 pdnd / ripo / nipo / cefd / s）。原文件一并复制到 inputs/。
- 密歇根大学消费者信心指数 ICS https://www.sca.isr.umich.edu/files/tbmics.csv（1978-01 起逐月；之前为季度，不用）。
  FRED UMCSENT 当天下载超时，改用发布方原表（同一序列）。
- AAII 每周牛熊调查：本仓库 public/data/us-market-data.json 的 retailBull / retailBear（1987-07-22 起，
  站内已展示，**只作描述 / 探索**），复制当日快照。

只写原始读数，不含任何收益。
"""
import csv
import hashlib
import json
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUT = HERE / "inputs"
MONTHS = {m: i + 1 for i, m in enumerate(["January", "February", "March", "April", "May", "June", "July", "August",
                                           "September", "October", "November", "December"])}


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def main(xlsx, umich):
    import openpyxl
    OUT.mkdir(exist_ok=True)
    shutil.copyfile(xlsx, OUT / "SENTIMENT.xlsx")
    wb = openpyxl.load_workbook(xlsx, read_only=True, data_only=True)
    rows = list(wb["DATA"].iter_rows(values_only=True))
    head = list(rows[0])
    want = ["SENT", "SENT_ORTH", "pdnd", "ripo", "nipo", "cefd", "s"]
    idx = {k: head.index(k) for k in want}
    bw = []
    for r in rows[1:]:
        if r[0] is None:
            continue
        ym = int(r[0])
        m = f"{ym // 100:04d}-{ym % 100:02d}"
        bw.append([m] + [None if r[idx[k]] is None else float(r[idx[k]]) for k in want])
    readme = [str(x[0]) for x in wb["README"].iter_rows(values_only=True) if x[0]]
    upd = next(x for x in readme if x.startswith("UPDATED"))

    um = []
    with open(umich, newline="") as f:
        for rec in csv.DictReader(f):
            y, mo = int(rec["YYYY"]), MONTHS[rec["Month"].strip()]
            if y >= 1978:
                um.append([f"{y:04d}-{mo:02d}", float(rec["ICS_ALL"])])

    us = json.loads((ROOT / "public/data/us-market-data.json").read_text())["series"]
    bull = dict(map(tuple, us["retailBull"]["history"]))
    bear = dict(map(tuple, us["retailBear"]["history"]))
    aaii = [[d, bull[d], bear[d]] for d in sorted(set(bull) & set(bear))]

    meta = {
        "downloaded": "2026-11-30",
        "bw": {"url": "https://pages.stern.nyu.edu/~jwurgler/data/SENTIMENT.xlsx", "sha256": sha(xlsx), "updated": upd,
               "columns": ["month"] + want, "first": bw[0][0], "last": bw[-1][0]},
        "umich": {"url": "https://www.sca.isr.umich.edu/files/tbmics.csv", "sha256": sha(umich),
                  "first": um[0][0], "last": um[-1][0]},
        "aaii": {"source": "public/data/us-market-data.json retailBull / retailBear（站内已展示）",
                 "first": aaii[0][0], "last": aaii[-1][0], "n": len(aaii)},
    }
    (OUT / "bw.json").write_text(json.dumps({"meta": meta["bw"], "rows": bw}, ensure_ascii=False) + "\n")
    (OUT / "umich.json").write_text(json.dumps({"meta": meta["umich"], "rows": um}, ensure_ascii=False) + "\n")
    (OUT / "aaii_weekly.json").write_text(json.dumps({"meta": meta["aaii"], "rows": aaii}, ensure_ascii=False) + "\n")
    meta["sha256"] = {p.name: sha(p) for p in sorted(OUT.glob("*.json")) if p.name != "manifest.json"}
    meta["sha256"]["SENTIMENT.xlsx"] = sha(OUT / "SENTIMENT.xlsx")
    (OUT / "manifest.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n")
    print(json.dumps(meta, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
