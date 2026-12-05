#!/usr/bin/env python3
"""L-130 取数：FRED 公开季度 / 月度序列快照（只取数，不算任何收益）。

用法：python build_inputs.py --fetch   # 联网下载并写 inputs/*.csv 与 manifest.json
      python build_inputs.py           # 只核对快照 SHA

序列（FRED fredgraph.csv，修订后的当前版本，不是实时版本；见 SPEC 第 1 节与保留意见）：
- TBSDODNS  非金融企业部门债务（债务证券 + 贷款，百万美元，季度末存量）
- CMDEBT    住户与非营利部门债务（百万美元，季度末存量）
- GDP       名义 GDP（十亿美元，季调年率，季度）
- QUSR628BIS 美国实际住宅价格指数（BIS，1970Q1 起，季度）
- CPIAUCNS  CPI（月度，未季调）
"""
from __future__ import annotations

import hashlib
import json
import sys
import subprocess
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
OUT = HERE / "inputs"
SERIES = ["TBSDODNS", "CMDEBT", "GDP", "QUSR628BIS", "CPIAUCNS"]
URL = "https://fred.stlouisfed.org/graph/fredgraph.csv?id={}"


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def fetch():
    OUT.mkdir(exist_ok=True)
    man = {"downloadedAt": "2026-12-06", "source": "FRED fredgraph.csv（当前修订版）", "files": {}}
    for s in SERIES:
        txt = subprocess.run(["curl", "-s", "-m", "60", URL.format(s)], check=True, capture_output=True,
                             text=True).stdout.replace("\r\n", "\n")
        rows = [r for r in txt.strip().split("\n")]
        p = OUT / f"{s}.csv"
        p.write_text("\n".join(rows) + "\n")
        man["files"][s] = {"sha256": sha(p), "rows": len(rows) - 1, "first": rows[1].split(",")[0], "last": rows[-1].split(",")[0]}
    (OUT / "manifest.json").write_text(json.dumps(man, ensure_ascii=False, indent=1))
    print(json.dumps(man, ensure_ascii=False, indent=1))


def check():
    man = json.loads((OUT / "manifest.json").read_text())
    for s, v in man["files"].items():
        if sha(OUT / f"{s}.csv") != v["sha256"]:
            raise SystemExit(f"停止：{s} SHA 不符")
    return man


if __name__ == "__main__":
    fetch() if "--fetch" in sys.argv else print(json.dumps(check(), ensure_ascii=False, indent=1))
