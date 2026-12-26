"""Register the fixed five rating-event trials once each."""

import hashlib
import sys

from select248 import HERE, RULES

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
            "CHECK.md",
            "fetch248.py",
            "pdf248.py",
            "classify248.py",
            "timing248.py",
            "search4.json.gz",
            "times.json.gz",
            "extracted.csv",
            "review.csv",
            "select248.py",
            "selection.csv",
            "run248.py",
            "events.csv",
            "orders.json.gz",
            "accounts.json.gz",
            "results.json",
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
            if r.get("family") == "L248-cb-rating"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": 5,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L248_" + k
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
                    "family": "L248-cb-rating",
                    "motivation": "转债债项评级变化、维持及低价或偏弱维持，结果公告后五日",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-248 五项探索。只含结果公告，沪深披露覆盖不均。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
