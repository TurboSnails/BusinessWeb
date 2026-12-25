"""Register the four original exploration rules once."""

import hashlib
import sys

from events207 import RULES
from fill207 import SRC
from pcf207 import HERE, PREV, m, read

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = [
        m.SNAP,
        m.NOTICE,
        PREV / "market196.py",
        PREV / "pnl.csv",
        SRC / "fetch199.py",
    ]
    files += [
        m.OLD / n
        for n in (
            "calendar.json",
            "later_calendar.json",
            "quotes.json.gz",
            "later_quotes.json.gz",
        )
    ]
    files += [
        HERE / n
        for n in [
            "PLAN.md",
            "CHECKS.md",
            "LAG.md",
            "FILL.md",
            "PATH.md",
            "pcf207.py",
            "verify_pcf207.py",
            "events207.py",
            "stats207.py",
            "mechanism207.py",
            "lag207.py",
            "stress207.py",
            "age207.py",
            "path207.py",
            "fill207.py",
            "pcf.json.gz",
            "extra.json.gz",
            "verified.json",
            "bars.json.gz",
            "orders.json.gz",
            "events.csv",
            "accounts.json.gz",
            "results.json",
            "mechanism.json",
            "changes.csv",
            "original.csv",
            "lag.csv",
            "lag.json",
            "stress.json",
            "stress_books.json.gz",
            "executions.csv",
            "age.csv",
            "age.json",
            "path.csv",
            "path.json",
            "fill.csv",
            "fill.json",
        ]
    ]
    source = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()
    results = read(HERE / "results.json")
    assert list(results) == RULES
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L207-cb-index"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": 5,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L207_" + k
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
                    "family": "L207-cb-index",
                    "motivation": "可转债上市后前两个月界的潜在配置需求及同日老券对照",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-207 四项探索。清单出现时间及同龄对照仅作事后核查，转债历史已用。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
