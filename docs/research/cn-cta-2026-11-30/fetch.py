"""L-101 取数第 2 步：把南华指数日线整理成 inputs.json，并与官方研究页 HTTP 接口逐日核对。

只取数与核对数据质量，不计算任何信号、候选或对照的收益。

输入：fetch_nh.mjs 写出的 raw json（行情站 websocket 网关，2004-06-01 起）。
另取：mall.nanhua.net/research-api/analyst/indexTrend?productIds=XXX（南华「南华指数」研究页的公开接口，
      2012-07-17 起，只用于核对与 RESULTS 的数据稳健性报告项）。
沪深 300 全收益、上证国债指数、Shibor 不在这里取：run.py 直接读仓库已有冻结文件并校验 SHA-256。

用法（worktree 根目录）：
  node docs/research/cn-cta-2026-11-30/fetch_nh.mjs <raw.json>
  /Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I docs/research/cn-cta-2026-11-30/fetch.py <raw.json>
"""
import hashlib
import json
import pathlib
import sys

import requests

HERE = pathlib.Path(__file__).resolve().parent
END = "2026-11-27"  # 与沪深 300 全收益冻结文件的最后一天对齐；当天（2026-11-30）是盘中未收盘的 K 线，丢掉
TICKERS = ["NHCI", "NHII", "NHAI", "NHMI", "NHECI"]
API = "https://mall.nanhua.net/research-api/analyst/indexTrend?productIds={}"


def get_api(tk):
    r = requests.get(API.format(tk), headers={"User-Agent": "Mozilla/5.0", "Referer": "https://mall.nanhua.net/rsh/nhzc/"}, timeout=60)
    r.raise_for_status()
    d = r.json()
    rows = [(x["tradingDay"], float(x["value"])) for x in d["data"][0]["datas"]]
    return sorted(r for r in rows if r[0] <= END)


def main():
    raw = json.loads(pathlib.Path(sys.argv[1]).read_text())
    out = {"source_gateway": raw["source"], "fetchedAt_gateway": raw["fetchedAt"], "source_api": API.format("…"), "gateway": {}, "api": {}, "check": {}}
    for tk in TICKERS:
        g = [(d, float(c)) for d, c, _s in raw["series"][tk] if d <= END]
        for a, b in zip(g, g[1:]):
            assert b[0] > a[0], (tk, a, b)
        assert g[0] == ("2004-06-01", 1000.0), (tk, g[0])
        a = get_api(tk)
        out["gateway"][tk] = g
        out["api"][tk] = a
        gm, am = dict(g), dict(a)
        common = [d for d in am if d in gm]
        rel = sorted(abs(gm[d] / am[d] - 1) for d in common)
        big = [(d, gm[d], am[d]) for d in common if abs(gm[d] / am[d] - 1) > 0.005]
        stale = [g[i][0] for i in range(1, len(g)) if g[i][1] == g[i - 1][1]]
        out["check"][tk] = {
            "gateway_rows": len(g), "gateway_first": g[0][0], "gateway_last": g[-1][0],
            "api_rows": len(a), "api_first": a[0][0], "common": len(common),
            "only_api": [d for d in am if d not in gm], "only_gateway_after_api_start": [d for d in gm if d >= a[0][0] and d not in am],
            "rel_median": rel[len(rel) // 2], "rel_p99": rel[int(0.99 * len(rel))], "rel_max": rel[-1],
            "days_gt_0.5pct": len(big), "first_big": big[:3], "stale_repeats_gateway": stale,
        }
        print(tk, json.dumps(out["check"][tk], ensure_ascii=False)[:400])
    b = json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode()
    (HERE / "inputs.json").write_bytes(b)
    print("inputs.json sha256", hashlib.sha256(b).hexdigest(), len(b), "bytes")


if __name__ == "__main__":
    main()
