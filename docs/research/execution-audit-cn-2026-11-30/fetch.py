"""L-108 取数：A 股前推规则实盘可执行性审计的输入快照（只取数，不算任何收益）。

用法（worktree 根目录）：
    <主仓库>/research-py/.venv/bin/python -I docs/research/execution-audit-cn-2026-11-30/fetch.py

取：
1. 新浪日线（不复权开高低收 + 成交量）：L-003 冻结名单 76 只 ETF + 择时用 510300 / 510880 / 159915；
   L-093 C1 在 2018-01 至 2026-10 共 107 个排序日名单涉及的全部转债（名单用 L-093 冻结数据层与规则重算，只算名单）。
2. 天天基金 pingzhongdata：上述 79 只 ETF 的单位净值序列（算场内溢价 / 折价）。
截至 2026-11-27（与 L-093 / L-095 / L-096 的数据末一致），写 inputs.json.gz 与 inputs-manifest.json。
外部请求不带任何个人信息（通用 User-Agent）。
"""
import datetime as dt
import gzip
import hashlib
import json
import pathlib
import re
import sys
import time
import urllib.request

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
END = "2026-11-27"
UA = {"User-Agent": "Mozilla/5.0 (research script)", "Referer": "https://finance.sina.com.cn/"}


def get(url, tries=4, sleep=0.5):
    last = None
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=40) as r:
                b = r.read()
            time.sleep(sleep)
            return b
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(3 * (k + 1))
    raise RuntimeError(f"{url}: {last}")


def sina_daily(sym):
    url = f"https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol={sym}&scale=240&ma=no&datalen=6000"
    raw = json.loads(get(url).decode("utf-8") or "null") or []
    out = []
    for r in raw:
        if r["day"] > END:
            continue
        out.append([r["day"], float(r["open"]), float(r["high"]), float(r["low"]), float(r["close"]), float(r["volume"])])
    return out


def nav_series(code):
    txt = get(f"https://fund.eastmoney.com/pingzhongdata/{code}.js", sleep=0.3).decode("utf-8", "ignore")
    m = re.search(r"Data_netWorthTrend\s*=\s*(\[.*?\]);", txt, re.S)
    if not m:
        return []
    rows = json.loads(m.group(1))
    out = []
    for r in rows:
        d = (dt.datetime.utcfromtimestamp(r["x"] / 1000) + dt.timedelta(hours=8)).strftime("%Y-%m-%d")
        if d > END:
            continue
        out.append([d, r["y"], r.get("unitMoney") or ""])
    return out


def c1_bond_codes():
    """L-093 C1 在 107 个排序日的名单（冻结数据层 + 原规则；只算名单，不算收益）。"""
    sys.path.insert(0, str(ROOT / "docs/research/cbond-double-low-2026-11-30"))
    import numpy as np
    import pandas as pd
    from common_data import Data  # noqa: E402

    D = Data()
    cal = D.cal
    s = pd.Series(range(len(cal)), index=cal)
    g = s.groupby(cal.to_period("M")).max()
    codes = set()
    months = 0
    for t in g.values:
        t = int(t)
        if t + 1 >= len(cal):
            continue
        e = t + 1
        if cal[e] < pd.Timestamp("2018-01-02") or cal[e] > pd.Timestamp(END):
            continue
        el = D.eligible(t)
        sc = D.close[t, el] + D.prem[t, el]
        order = np.lexsort((np.array([D.codes[k] for k in el]), sc))
        for k in el[order[:20]]:
            codes.add(D.codes[k])
        months += 1
    return sorted(codes), months


def main():
    uni = json.loads((ROOT / "scripts/research/etf-strategy-oos/universe.json").read_text())
    etfs = [x["code"] for x in uni["items"]] + ["510300", "510880", "159915"]
    assert len(etfs) == 79
    bonds, months = c1_bond_codes()
    print("C1 名单月数", months, "涉及转债", len(bonds))
    snap = {"etf": {}, "nav": {}, "bond": {}}
    miss = {"etf": [], "nav": [], "bond": []}
    for c in etfs:
        sym = ("sh" if c.startswith("5") else "sz") + c
        rows = sina_daily(sym)
        if rows:
            snap["etf"][c] = rows
        else:
            miss["etf"].append(c)
        nv = nav_series(c)
        if nv:
            snap["nav"][c] = nv
        else:
            miss["nav"].append(c)
        print("etf", c, len(rows), len(nv))
    for c in bonds:
        sym = ("sh" if c.startswith("11") else "sz") + c
        rows = sina_daily(sym)
        if rows:
            snap["bond"][c] = rows
        else:
            miss["bond"].append(c)
        print("bond", c, len(rows))
    b = gzip.compress(json.dumps(snap, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), mtime=0)
    (HERE / "inputs.json.gz").write_bytes(b)
    man = {
        "fetched_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "end": END,
        "sha256": hashlib.sha256(b).hexdigest(),
        "sources": {
            "etf": "新浪 CN_MarketData.getKLineData scale=240（不复权开高低收、成交量 = 份）",
            "nav": "天天基金 fund.eastmoney.com/pingzhongdata/<code>.js 的 Data_netWorthTrend（单位净值、分红 / 拆分说明）",
            "bond": "新浪 CN_MarketData.getKLineData scale=240（全价开高低收、成交量 = 张，成交额 ≈ 张 × 价格；已核对腾讯行情 1 手 = 10 张）",
        },
        "counts": {k: len(v) for k, v in snap.items()},
        "rows": {k: sum(len(x) for x in v.values()) for k, v in snap.items()},
        "missing": miss,
        "c1Months": months,
        "c1Bonds": bonds,
        "fields": {"etf/bond": ["date", "open", "high", "low", "close", "volume"], "nav": ["date", "unitNav", "unitMoney"]},
    }
    (HERE / "inputs-manifest.json").write_text(json.dumps(man, ensure_ascii=False, indent=1))
    print(json.dumps({k: man[k] for k in ("counts", "rows", "missing", "sha256")}, ensure_ascii=False))


if __name__ == "__main__":
    main()
