#!/usr/bin/env python3
"""L-105 输入快照：VT3（L-019 只降不升、按月）对照所需的月末波动读数。

读 `data-raw/macro-posture-daily/spx-daily.json`（标普日收盘 1950-01-03 起，与 L-019 同一文件；该文件每日更新，
这里记录读入时的 SHA 并只保留 2026-10-31 及以前），按 L-019 PREREG 第 16–18 行：
  σ_t  = 截至第 t 日（含）最近 20 个交易日对数收益标准差 × √252；
  σ*_t = 1950-01-03 起到第 t 日为止所有 σ 的中位数（只用过去）；
  k_t  = min(1, σ*_t / σ_t)。
每个月取最后一个交易日的 σ、σ*、k 写入 inputs.json（信号月 m 的读数，收益月 m+1 使用）。
只是信号，不含任何组合收益。
"""
import bisect
import hashlib
import json
import math
import statistics
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
SRC = ROOT / "data-raw/macro-posture-daily/spx-daily.json"
LAST = "2026-10-31"


def main():
    raw = SRC.read_bytes()
    rows = [(d, float(c)) for d, c in json.loads(raw)["rows"] if d <= LAST]
    logs = [None] + [math.log(rows[i][1] / rows[i - 1][1]) for i in range(1, len(rows))]
    sig, srt, med = [None] * len(rows), [], [None] * len(rows)
    for i in range(20, len(rows)):
        s = statistics.stdev(logs[i - 19:i + 1]) * math.sqrt(252)
        sig[i] = s
        bisect.insort(srt, s)
        n = len(srt)
        med[i] = srt[n // 2] if n % 2 else (srt[n // 2 - 1] + srt[n // 2]) / 2
    last = {}
    for i, (d, _) in enumerate(rows):
        if sig[i] is not None:
            last[d[:7]] = i
    vt3 = {m: {"date": rows[i][0], "sigma": sig[i], "median": med[i], "k": min(1.0, med[i] / sig[i])} for m, i in sorted(last.items())}
    out = {
        "note": "L-105 VT3 对照的月末波动读数（信号月 → 收益月 +1 使用）；只是信号，不含组合收益",
        "source": str(SRC.relative_to(ROOT)),
        "sourceSha256AtRead": hashlib.sha256(raw).hexdigest(),
        "sourceLastRowUsed": rows[-1][0],
        "nDaily": len(rows),
        "vt3": vt3,
    }
    (HERE / "inputs.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    print(len(vt3), min(vt3), max(vt3), out["sourceSha256AtRead"][:12])


if __name__ == "__main__":
    main()
