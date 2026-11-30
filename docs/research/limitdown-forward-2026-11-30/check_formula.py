"""L-087 口径核对第 1 步：从 factorlab cn prices.parquet 导出 2020-08-24 至 2023-10-31 的抽样交易日，
做成「东财 clist 快照」形状，交给 check-formula.mjs 用前推脚本同一份 JS 公式重算跌停占比，与 L-047 的 LD 逐日、逐股对照。

    research-py/.venv/bin/python docs/research/limitdown-forward-2026-11-30/check_formula.py <输出 fixture.json> [prices.parquet]

只读 2023-10-31 及以前（factorlab cn 锁箱 2023-11-01 起，不碰），代码里断言。
抽样：起点 2020-08-24（创业板 20% 规则生效，与前推规则相同）之后每 5 个交易日取 1 天，另加 L-047 LD ≥ 2% 的全部交易日。
"""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
CUT = pd.Timestamp("2023-10-31")
START = pd.Timestamp("2020-08-24")
AGE_MIN = 60
MANIFEST_SHA = "a14e30c0a1c1b0feccbd114c76f56d415c8a3cd8db34db2b861c571ca75758f6"


def find_parquet() -> Path:
    if len(sys.argv) > 2:
        return Path(sys.argv[2])
    for base in (ROOT, ROOT.parents[2]):
        p = base / "research-py/factor-data/cn/prices.parquet"
        if p.exists():
            return p
    raise SystemExit("找不到 prices.parquet")


def fnum(x):
    """NaN → None（JSON 里写 null）"""
    return None if x is None or x != x else float(x)


def main():
    out_path = Path(sys.argv[1])
    src = find_parquet()
    h = hashlib.sha256()
    with open(src, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 24), b""):
            h.update(chunk)
    assert h.hexdigest() == MANIFEST_SHA, "parquet SHA-256 与 MANIFEST 不符"
    cols = ["date", "code", "close", "close_adj", "ref_close", "amount", "limit_down", "is_st", "is_suspended"]
    d = pd.read_parquet(src, columns=cols, filters=[("date", "<=", CUT)])
    assert d.date.max() <= CUT
    d = d.sort_values(["code", "date"]).reset_index(drop=True)
    # L-047 的「上市满 60 日」：截至当日（含）有价格的行数 > 60（停牌日没有行）
    d["age"] = d.groupby("code")["close_adj"].transform(lambda s: s.notna().cumsum())
    first = d.groupby("code")["date"].transform("min")
    cal = sorted(d["date"].unique())
    ld = json.loads((ROOT / "docs/research/divergent-cn-timing-2026-11-30/ld-series.json").read_text())["rows"]
    ldmap = {r[0]: r[1] for r in ld}
    days = [x for x in cal if x >= START]
    pick = set(days[::5]) | {x for x in days if (ldmap.get(x.strftime("%Y-%m-%d")) or 0) >= 0.02}
    sel = d[d["date"].isin(pick)].copy()
    sel["list"] = first[sel.index].dt.strftime("%Y%m%d")
    sel.loc[first[sel.index] <= pd.Timestamp("2005-01-04"), "list"] = "20000101"  # 2005 年以前上市
    out = {"calendar": [x.strftime("%Y-%m-%d") for x in cal], "days": {}}
    for day, g in sel.groupby("date"):
        key = day.strftime("%Y-%m-%d")
        elig47 = (~g["is_st"].fillna(False).astype(bool)) & (~g["is_suspended"].fillna(False).astype(bool)) & (g["amount"] > 0) & (g["age"] > AGE_MIN)
        out["days"][key] = {
            "ld47": ldmap.get(key),
            # [代码, 是否 ST, 收盘, 昨收(基准价), 成交额, 首个交易日, L-047 样本, L-047 跌停]
            "rows": [[c, bool(st), fnum(cl), fnum(rf), fnum(am), li, bool(e), bool(dn) if dn is not pd.NA and dn == dn else False]
                     for c, st, cl, rf, am, li, e, dn in zip(g["code"], g["is_st"].fillna(False), g["close"], g["ref_close"], g["amount"],
                                                             g["list"], elig47, g["limit_down"].fillna(False))],
        }
    out_path.write_text(json.dumps(out, separators=(",", ":"), allow_nan=False))
    print(len(out["days"]), "天", sum(len(v["rows"]) for v in out["days"].values()), "行 →", out_path)


if __name__ == "__main__":
    main()
