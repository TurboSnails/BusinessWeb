"""Register the fixed three pre-redemption warning trials once each."""

import hashlib
import sys

from study353 import HERE, RULES

# isort: split
from events209 import m, read
from quotes209 import HERE as old
from quotes209 import SRC

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = [
        m.SNAP,
        m.NOTICE,
        m.HERE / "market196.py",
        SRC / "events207.py",
        SRC / "pcf207.py",
    ]
    files += [
        m.OLD / name
        for name in [
            "calendar.json",
            "later_calendar.json",
            "quotes.json.gz",
            "later_quotes.json.gz",
        ]
    ]
    files += [
        old / name
        for name in ["events209.py", "trade209.py", "quotes209.py", "quotes.json.gz"]
    ]
    files += [
        old / "stats209.py",
        HERE.parent / "short-term-cb-coupon-2026-12-26/schedule.csv",
    ]
    files += [
        HERE / name
        for name in [
            "PLAN.md",
            "fetch353.py",
            "index.json.gz",
            "study353.py",
            "selection.csv.gz",
            "events.csv.gz",
            "legs.csv.gz",
            "results.json",
            "audit353.py",
            "audit.json",
        ]
    ]
    source = hashlib.sha256(b"".join(p.read_bytes() for p in files)).hexdigest()
    results = read(HERE / "results.json")
    assert list(results) == list(RULES)
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L353-cb-warning"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": 5,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L353_" + k
            stats = {
                "n": r["n"],
                "net": r["net"],
                "diff_a": r["A"]["diff"],
                "diff_b": r["B"]["diff"],
                "holm": r["holm"],
                "watch": r["watch"],
            }
            if name in prior:
                assert (
                    prior[name]["source_hash"] == source
                    and prior[name]["stats"] == stats
                )
                continue
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": name,
                    "family": "L353-cb-warning",
                    "motivation": "转债预计触发赎回提示公告，底仓暂卖五日",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-353 三项探索。增量相对原持仓，未读取股票锁箱。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
