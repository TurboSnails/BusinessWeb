#!/usr/bin/env python3
"""L-081 输入：ETF 日线（Yahoo 公共 chart 接口，通用 UA）+ 冻结 KF 腿的 SHA 记录。

- KF 大市值组合：直接复用 L-042 已冻结、截到 2023-10 的 `style-rotation-2026-11-28/inputs/legs_us.csv`
  （M+ = 6 Portfolios ME×Prior 12-2 的 BIG HiPRIOR，P+ = ME×OP 的 BIG HiOP，I+ = ME×INV 的 BIG LoINV；value-weighted）。
  本研究**不读** `confirm/legs_us_full.csv` 或 factorlab us_kf 2023-11 以后的任何截面组合。
- ETF：MTUM、QUAL、SPY 复权日线，只用于「ETF 上市后」的描述性对照。

用法：python -I fetch_inputs.py [--no-download]  （下载 raw/*.json，写 MANIFEST.json；不计算任何收益）
"""
import hashlib
import json
import sys
import time
import urllib.request
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
RAW = HERE / "inputs" / "raw"
LEGS = HERE.parent / "style-rotation-2026-11-28" / "inputs" / "legs_us.csv"
LEGS_SHA = "b22f82514b32f1038bfe9bf559b4f1f0210327e45669a4c16be5160409f159a3"
URL = "https://query1.finance.yahoo.com/v8/finance/chart/{s}?period1=0&period2=1800000000&interval=1d&events=div"
ETFS = ["MTUM", "QUAL", "SPY"]


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def main(download=True):
    RAW.mkdir(parents=True, exist_ok=True)
    if sha(LEGS) != LEGS_SHA:
        raise SystemExit("legs_us.csv SHA 不符")
    man = {"legs_us.csv": LEGS_SHA, "legs_us.csv_note": "style-rotation-2026-11-28/inputs/legs_us.csv，L-042 冻结，cutoff 2023-10"}
    for s in ETFS:
        p = RAW / f"{s}_yahoo_chart.json"
        if download:
            req = urllib.request.Request(URL.format(s=s), headers={"User-Agent": "Mozilla/5.0"})
            p.write_bytes(urllib.request.urlopen(req, timeout=60).read())
            time.sleep(1)
        man[f"raw/{p.name}"] = sha(p)
    man["downloaded"] = "2026-11-30"
    man["source"] = URL
    (HERE / "inputs" / "MANIFEST.json").write_text(json.dumps(man, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main(download="--no-download" not in sys.argv)
