"""SZSE block disclosures with a second source for publication dates. No names exported."""

import gzip
import json
import sys
from collections import Counter, defaultdict
from decimal import Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
PRIOR = HERE.parent / "short-term-stake-2026-12-25"
BLOCK = HERE.parent / "short-term-block-2026-12-25"
HOLDER = HERE.parent / "short-term-volume-2026-12-25/holders"
RAW = ROOT / "data-raw/insider-buyback-cn/raw/cninfo_p_sysapi1030"
sys.path[:0] = [str(HOLDER), str(PRIOR)]
from holder_direction_l173 import number, person, source_rows

START = "2010-01-04"
END = "2023-08-11"


def read(p):
    b = p.read_bytes()
    return json.loads(gzip.decompress(b) if p.suffix == ".gz" else b)


def write(name, obj):
    b = (
        json.dumps(
            obj,
            ensure_ascii=False,
            indent=None if name.endswith(".gz") else 2,
            allow_nan=False,
            default=float,
        )
        + "\n"
    ).encode()
    (HERE / name).write_bytes(gzip.compress(b, mtime=0) if name.endswith(".gz") else b)


def key(k, d, who, n, p):
    return (k, d, person(who), round(Decimal(n) / 100), round(Decimal(str(p)) * 100))


def cninfo():
    dates = defaultdict(set)
    cnt = Counter()
    for path in sorted(RAW.glob("[BS]_*.json")):
        if not "2010" <= path.name[2:6] <= "2023":
            continue
        z = read(path)
        assert len(z["records"]) == z["count"]
        for r in z["records"]:
            if not (
                START <= r["ENDDATE"] <= END
                and r["SECCODE"].startswith(("00", "30"))
                and r["F010V"] == "大宗交易"
            ):
                continue
            cnt["reported"] += 1
            if (
                not r["F008N"]
                or not r["F006N"]
                or not r["HUMANNAME"]
                or not r["DECLAREDATE"]
                or not r["ENDDATE"] <= r["DECLAREDATE"] <= END
            ):
                continue
            dates[
                key(r["SECCODE"], r["ENDDATE"], r["HUMANNAME"], r["F006N"], r["F008N"])
            ].add(r["DECLAREDATE"])
    return dates, cnt


def select():
    dates, cnt = cninfo()
    seen = set()
    rows = []
    for r in source_rows("szse"):
        k, d = r["zqdm"], r["jyrq"][:10]
        if not (
            START <= d <= END and k.startswith(("00", "30")) and r["bdyy"] == "大宗交易"
        ):
            continue
        n = number(r["bdgs"]) * 10000
        p = number(r["bdjj"])
        cnt["exchange"] += 1
        if not p or p <= 0 or not n or not person(r["gdxm"]):
            cnt["invalid"] += 1
            continue
        assert n == int(n)
        ident = key(k, d, r["gdxm"], n, p)
        if ident in seen:
            cnt["duplicates"] += 1
            continue
        seen.add(ident)
        ds = dates.get(ident, set())
        self_ = r.get("gxlb") == "本人" and person(r["ggxm"]) == person(r["gdxm"])
        rows.append(
            {
                "code": k,
                "trade": d,
                "notice": min(ds) if ds else None,
                "qty": int(n),
                "price": float(p),
                "direct": self_,
                "multiple": len(ds) > 1,
            }
        )
    return rows, dict(cnt)


if __name__ == "__main__":
    rows, cnt = select()
    print(cnt, Counter((r["qty"] > 0, r["direct"], bool(r["notice"])) for r in rows))
    print("multi", sum(r["multiple"] for r in rows))
    write("disclosures.json.gz", rows)
