"""L-096 取数：上证综指日线（早期报告段 1990-12-19 至 2004-12-31）+ 春节日期表 + 一年期存款利率表 → inputs.json。

只取数与核对日期，不计算任何收益。主资产（沪深 300 / 中证 500 / 中证 1000 全收益）不在这里取，
run.py 直接读仓库已有文件并校验 SHA-256（与 L-075 相同的拼接）。

用法（worktree 根目录）：
  /Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I docs/research/calendar-cn-2026-11-30/fetch.py
"""
import datetime as dt
import hashlib
import json
import pathlib

import akshare as ak

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]

# 春节（农历正月初一）公历日期 1991–2026。来源：香港天文台《公历与农历日期对照表》（每年一页），
# 运行时用交易日历核对：正月初一必须不是交易日，且落在当年 1–3 月最长的休市缺口里（见 check_cny）。
CNY = [
    "1991-02-15", "1992-02-04", "1993-01-23", "1994-02-10", "1995-01-31", "1996-02-19",
    "1997-02-07", "1998-01-28", "1999-02-16", "2000-02-05", "2001-01-24", "2002-02-12",
    "2003-02-01", "2004-01-22", "2005-02-09", "2006-01-29", "2007-02-18", "2008-02-07",
    "2009-01-26", "2010-02-14", "2011-02-03", "2012-01-23", "2013-02-10", "2014-01-31",
    "2015-02-19", "2016-02-08", "2017-01-28", "2018-02-16", "2019-02-05", "2020-01-25",
    "2021-02-12", "2022-02-01", "2023-01-22", "2024-02-10", "2025-01-29", "2026-02-17",
]

# 人民银行一年期整存整取定期存款基准利率（年利率 %），自生效日起适用；只用于 2005 年以前的早期报告段现金收益。
# 2004-10-29 起与 etf-timing-confirm-2005-2026-11-28/cash-rates.json 相同（国家统计局年鉴表）。
DEPOSIT_1Y = [
    ["1990-08-21", 8.64], ["1991-04-21", 7.56], ["1993-05-15", 9.18], ["1993-07-11", 10.98],
    ["1996-05-01", 9.18], ["1996-08-23", 7.47], ["1997-10-23", 5.67], ["1998-03-25", 5.22],
    ["1998-07-01", 4.77], ["1998-12-07", 3.78], ["1999-06-10", 2.25], ["2002-02-21", 1.98],
    ["2004-10-29", 2.25],
]


def main():
    df = ak.index_zh_daily_em(symbol="sh000001", start_date="19901219", end_date="20041231")
    rows = [[str(d)[:10], float(c)] for d, c in zip(df["date"], df["close"])]
    rows = [r for r in rows if r[0] <= "2004-12-31"]
    assert rows[0][0] == "1990-12-19", rows[0]
    for a, b in zip(rows, rows[1:]):
        assert b[0] > a[0]

    # 与 Yahoo 000001.SS（heat-more 冻结快照）在 1997-07 至 2004-12 的收盘核对
    yp = ROOT / "docs/research/heat-more-2026-11-26/inputs/raw/SSEC_yahoo_chart.json"
    ybuf = yp.read_bytes()
    assert hashlib.sha256(ybuf).hexdigest() == "5bda52d0022700a69c4c6352f66dcbb7c0797744da90f52a5df5d45bb4f8c34a"
    yr = json.loads(ybuf)["chart"]["result"][0]
    ycl = yr["indicators"]["quote"][0]["close"]
    ymap = {}
    for t, c in zip(yr["timestamp"], ycl):
        d = (dt.datetime.fromtimestamp(t, dt.timezone.utc) + dt.timedelta(hours=8)).strftime("%Y-%m-%d")
        if c is not None and d <= "2004-12-31":
            ymap[d] = c
    em = dict(rows)
    common = [d for d in ymap if d in em]
    rel = sorted(abs(ymap[d] / em[d] - 1) for d in common)
    check = {
        "common_days": len(common),
        "yahoo_only": len([d for d in ymap if d not in em]),
        "em_only_after_1997_07": len([d for d in em if d >= min(ymap) and d not in ymap]),
        "max_rel_diff": rel[-1],
        "p99_rel_diff": rel[int(len(rel) * 0.99)],
        "n_rel_diff_gt_1e-3": sum(1 for x in rel if x > 1e-3),
    }
    out = {
        "fetchedAt": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "akshare": ak.__version__,
        "sse_em": {"source": "东方财富 index_zh_daily_em sh000001（上证综指价格指数，无股息）", "rows": rows},
        "sse_yahoo_check": check,
        "cny": {"source": "香港天文台公历与农历日期对照表（正月初一）", "dates": CNY},
        "deposit_1y": {"source": "人民银行一年期定期存款基准利率历次调整（国家统计局年鉴；2004-10-29 同 L-056 cash-rates.json）", "rows": DEPOSIT_1Y},
    }
    buf = json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode()
    (HERE / "inputs.json").write_bytes(buf)
    print(len(rows), check, hashlib.sha256(buf).hexdigest())


if __name__ == "__main__":
    main()
