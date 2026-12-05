"""L-139 取数：可转债正股的逐日收盘（不复权），用于由「正股收盘 × 100 / 转股价值」还原逐日转股价、找出转股价变化日。

为什么要：L-137 的波动率剔除「转股价变化当日」，转股价取自东财数据中心 RPTA_WEB_KZZ_LS 的 SWAPPRICE 字段；
该字段 2025-11 起几乎全空（实时也取不到），见 SPEC 第 2.3 节。前推改用正股收盘还原转股价，本文件只为在已看过的
历史窗口（2017-06-01 至 2026-11-27）上量化这个替换。

来源：
- 2018-01-02 起：东财数据中心 RPT_VALUEANALYSIS_DET（个股估值表的 CLOSE_PRICE，不复权；与前推脚本同一接口）。
- 2017-06-01 至 2017-12-29（该表没有这段）：新浪财经日线不复权（akshare.stock_zh_a_hist_sina），只取 2018-01-31 以前上市的转债的正股。
范围：L-093 快照转债清单里全部非 404 转债的 CONVERT_STOCK_CODE。只取 2026-11-27 及以前。
输出：本目录 inputs-stock-closes.json.gz（{代码: [[日期, 收盘], ...]}）与 inputs-stock-manifest.json。不计算任何收益。

    research-py/.venv/bin/python -I docs/research/cbond-bs-dl-forward-2026-12-06/fetch_stocks.py [缓存目录]
"""
import gzip
import hashlib
import json
import pathlib
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import requests

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "docs/research/cbond-double-low-2026-11-30"))
import common_data  # noqa: E402  只读复用 L-093 快照读取

DC = "https://datacenter-web.eastmoney.com/api/data/v1/get"
END = "2026-11-27"
CACHE = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None


def get_json(url, params=None, tries=6):
    s = requests.Session()
    s.headers["User-Agent"] = "Mozilla/5.0"
    for t in range(tries):
        try:
            return s.get(url, params=params, timeout=60).json()
        except Exception as e:  # noqa: BLE001
            print("retry", url[:50], e, flush=True)
            time.sleep(3 * (t + 1))
    return None


def dc_chunk(y, k, g):
    """一年、一组 40 只正股的收盘（有缓存就读缓存）。"""
    f = CACHE / f"dc_{y}_{k}.json" if CACHE else None
    if f and f.exists():
        return json.loads(f.read_text())
    a, b = f"{y}-01-01", min(f"{y}-12-31", END)
    inn = ",".join(f'"{c}"' for c in g)
    rows = []
    for pg in range(1, 30):
        j = get_json(DC, dict(reportName="RPT_VALUEANALYSIS_DET", columns="SECURITY_CODE,TRADE_DATE,CLOSE_PRICE",
                              filter=f"(SECURITY_CODE in ({inn}))(TRADE_DATE>='{a}')(TRADE_DATE<='{b}')",
                              pageNumber=str(pg), pageSize="5000", sortColumns="SECURITY_CODE,TRADE_DATE", sortTypes="1,1",
                              source="WEB", client="WEB"))
        if j is None:
            raise SystemExit(f"failed {y} {g[0]}")
        res = j.get("result") or {}
        rows += [[r["SECURITY_CODE"], r["TRADE_DATE"][:10], float(r["CLOSE_PRICE"])] for r in res.get("data") or [] if r.get("CLOSE_PRICE") is not None]
        if pg >= (res.get("pages") or 1):
            break
    if f:
        f.write_text(json.dumps(rows))
    return rows


def main():
    import akshare as ak
    if CACHE:
        CACHE.mkdir(parents=True, exist_ok=True)
    snap = common_data.load_snapshot()
    rows = [r for r in snap["cb_list"] if r.get("CONVERT_STOCK_CODE") and not str(r["SECURITY_CODE"]).startswith("404")]
    stocks = sorted({str(r["CONVERT_STOCK_CODE"]) for r in rows})
    early = sorted({str(r["CONVERT_STOCK_CODE"]) for r in rows if (r.get("LISTING_DATE") or "9999")[:10] <= "2018-01-31"})
    out = {c: {} for c in stocks}
    groups = [stocks[k:k + 40] for k in range(0, len(stocks), 40)]
    jobs = [(y, k, g) for y in range(2018, 2027) for k, g in enumerate(groups)]
    with ThreadPoolExecutor(4) as ex:
        for n, part in enumerate(ex.map(lambda a: dc_chunk(*a), jobs)):
            for c, d, v in part:
                out[c][d] = v
            if n % 25 == 0:
                print("dc", n, "/", len(jobs), flush=True)
    sina_missing = []
    for c in early:
        f = CACHE / f"sina_{c}.json" if CACHE else None
        if f and f.exists():
            got = json.loads(f.read_text())
        else:
            sym = ("sh" if c.startswith("6") else "sz") + c
            got = None
            for t in range(4):
                try:
                    d = ak.stock_zh_a_hist_sina(symbol=sym, start_date="20170601", end_date="20171231", adjust="")
                    got = [[str(r["date"])[:10], float(r["close"])] for _, r in d.iterrows()]
                    break
                except Exception as e:  # noqa: BLE001
                    print("sina retry", c, e, flush=True)
                    time.sleep(5 * (t + 1))
            if got is not None and f:
                f.write_text(json.dumps(got))
            time.sleep(1.0)
        if not got:
            sina_missing.append(c)
        for d, v in got or []:
            if "2017-06-01" <= d <= "2017-12-31":
                out[c][d] = v
    final = {c: sorted(v.items()) for c, v in out.items() if v}
    missing = [c for c in stocks if c not in final]
    blob = json.dumps(final, separators=(",", ":"), sort_keys=True)  # sha256 按这份明文算
    # 压缩存放：全局日期表 + 每只正股 [日期下标差分, 收盘（分）差分] 两列
    dates = sorted({d for v in final.values() for d, _ in v})
    pos = {d: i for i, d in enumerate(dates)}
    cols = {}
    for c, v in final.items():
        di, ci, pd_, pc = [], [], 0, 0
        for d, x in v:
            cents = round(x * 100)
            di.append(pos[d] - pd_)
            ci.append(cents - pc)
            pd_, pc = pos[d], cents
        cols[c] = [di, ci]
    packed = json.dumps({"format": "dates + 每只 [日期下标差分, 收盘（分）差分]", "dates": dates, "stocks": cols}, separators=(",", ":"), sort_keys=True)
    (HERE / "inputs-stock-closes.json.gz").write_bytes(gzip.compress(packed.encode(), compresslevel=9, mtime=0))
    (HERE / "inputs-stock-manifest.json").write_text(json.dumps({
        "source": {"2018-01-02 起": DC + "?reportName=RPT_VALUEANALYSIS_DET（CLOSE_PRICE，不复权）",
                   "2017-06-01 至 2017-12-29": "akshare.stock_zh_a_hist_sina（新浪财经日线，不复权；只取 2018-01-31 前上市转债的正股）"},
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "range": ["2017-06-01", END], "stocks": len(stocks), "withData": len(final), "missing": missing,
        "early": len(early), "earlyMissing": sina_missing,
        "rows": sum(len(v) for v in final.values()), "sha256": hashlib.sha256(blob.encode()).hexdigest(),
    }, ensure_ascii=False, indent=1) + "\n")
    print("stocks", len(stocks), "with data", len(final), "missing", missing, "early", len(early), "sina missing", sina_missing)


if __name__ == "__main__":
    main()
