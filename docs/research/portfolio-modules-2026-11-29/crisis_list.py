#!/usr/bin/env python3
"""L-061 危机段生成（DIAG.md 第 5 节）。只读 Ken French 市场序列，不读任何模块收益。

用法：python3 -I docs/research/portfolio-modules-2026-11-29/crisis_list.py [仓库根目录]
输出：标准输出打印 JSON（危机段清单）；diagnose.py 会重算并与 DIAG.md 冻结清单逐项比对。

规则：
- 市场月总收益 R(t) = (Mkt−RF + RF)/100，总收益指数 V(0)=1（1926-06 月末），V(t)=V(t−1)·(1+R(t))。
- 回撤段：从某个创新高的月末 P 开始，到指数第一次回到 ≥ V(P) 的月末之前结束；段内最低月末为谷 T。
- 入选：V(T)/V(P) − 1 ≤ −15%。段末仍未修复的也计入（标 recovered=false）。
- 段的收益月份为 P 的下一个月至 T（含），即「峰 → 谷」；months = 这些月份的个数。
- 只依赖标准库，数值用 IEEE 双精度逐月连乘。
"""
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parents[3]
FF = ROOT / "docs/research/trend-1871-2026-11-26/inputs/ff-factors.json"
FF_SHA = "018909a848fe11e6439f7799e2b4d989783f92b763de06d8191be288a2a629e8"
THRESH = -0.15


def add_month(d, k):
    y, m = map(int, d.split("-"))
    n = y * 12 + (m - 1) + k
    return f"{n // 12:04d}-{n % 12 + 1:02d}"


def crisis_windows(rows, thresh=THRESH):
    """rows：[(月份, 月总收益)]，按月份递增且连续。返回入选段列表。"""
    ms = [m for m, _ in rows]
    v = [1.0]
    for _, r in rows:
        v.append(v[-1] * (1 + r))
    # 位置 j 对应第 j 个月末（j=0 为首个收益月之前一个月末）
    label = [add_month(ms[0], -1)] + ms
    eps, pk, cur = [], 0, None
    for j in range(1, len(v)):
        if v[j] >= v[pk]:
            if cur:
                eps.append({**cur, "recovered": True})
                cur = None
            pk = j
            continue
        if cur is None:
            cur = {"p": pk, "t": j}
        elif v[j] < v[cur["t"]]:
            cur["t"] = j
    if cur:
        eps.append({**cur, "recovered": False})
    out = []
    for e in eps:
        depth = v[e["t"]] / v[e["p"]] - 1
        if depth <= thresh:
            out.append({"peak": label[e["p"]], "trough": label[e["t"]], "first": add_month(label[e["p"]], 1),
                        "months": e["t"] - e["p"], "depth": depth, "recovered": e["recovered"]})
    return out


def main():
    raw = FF.read_bytes()
    h = hashlib.sha256(raw).hexdigest()
    if h != FF_SHA:
        raise SystemExit(f"ff-factors.json SHA-256 {h} ≠ {FF_SHA}")
    rows = [(m, (x + rf) / 100) for m, x, rf in json.loads(raw)["rows"]]
    for a, b in zip(rows, rows[1:]):
        if add_month(a[0], 1) != b[0]:
            raise SystemExit(f"月份不连续：{a[0]} → {b[0]}")
    res = {"source": "Ken French Mkt−RF + RF（ff-factors.json，202609 版）", "sha256": h,
           "sample": [rows[0][0], rows[-1][0]], "threshold": THRESH, "windows": crisis_windows(rows)}
    print(json.dumps(res, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
