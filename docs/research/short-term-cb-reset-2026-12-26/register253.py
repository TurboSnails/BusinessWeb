"""Register the fixed three reset-event trials once each."""

import hashlib
import sys

from select253 import HERE, RULES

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
        HERE / name
        for name in [
            "PLAN.md",
            "timing253.py",
            "fetch253.py",
            "pdf253.py",
            "timestamps.json.gz",
            "search0.json.gz",
            "times.json.gz",
            "extracted.csv",
            "review.csv",
            "select253.py",
            "selection.csv",
            "run253.py",
            "events.csv",
            "orders.json.gz",
            "accounts.json.gz",
            "results.json",
        ]
    ]
    ref = HERE.parent / "short-term-cb-rating-2026-12-26"
    files += [ref / name for name in ["run248.py", "classify248.py", "pdf248.py"]]
    source = hashlib.sha256(b"".join(p.read_bytes() for p in files)).hexdigest()
    results = read(HERE / "results.json")
    assert list(results) == list(RULES)
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L253-cb-reset"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": 5,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L253_" + k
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
                    "family": "L253-cb-reset",
                    "motivation": "转股价下修结果公告后五日，全部及按下修幅度分组",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-253 三项探索。历史数据复用，标题检索有遗漏风险。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
