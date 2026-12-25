"""One diagnostic, no additional trading rule."""

import hashlib
import sys

from market196 import HERE, NOTICE, OLD, SNAP, read

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = [SNAP, NOTICE] + [
        OLD / (s + q)
        for s in ("", "later_")
        for q in [
            "calendar.json",
            "quotes.json.gz",
            "events.json.gz",
            "execution.json.gz",
        ]
    ]
    files += [
        HERE / q
        for q in [
            "PLAN.md",
            "VALUATION.md",
            "market196.py",
            "account196.py",
            "report196.py",
            "trades.json.gz",
            "book.json.gz",
            "results.json",
        ]
    ]
    source = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()
    name = "L196_newcb_audit"
    r = read(HERE / "results.json")["all"]
    stats = {
        "n": r["total"]["n"],
        "same_marked": r["total"]["matched_mark"]["excess"],
        "cagr": r["fees"]["15"]["cagr"],
    }
    config = {
        "market": "cn",
        "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
        "hold": 10,
    }
    params = {"rule": "L195_R10_execution", "kind": "audit"}
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = [v for v in ledger.read("cn") if v.get("factor") == name]
        if prior:
            assert (
                len(prior) == 1
                and prior[0]["stats"] == stats
                and prior[0]["source_hash"] == source
            )
            return
        ledger.append(
            "cn",
            {
                "event": "evaluate",
                "mode": "explore",
                "factor": name,
                "family": "L196-newcb-audit",
                "motivation": "新券十日开盘压力账户与老券行情、盈利集中度归因",
                "params": params,
                "params_hash": guard.stable_hash(params, 64),
                "config": config,
                "config_hash": guard.stable_hash(config, 64),
                "trial_id": name + "-" + guard.stable_hash([params, config]),
                "source_hash": source,
                "stats": stats,
                "note": "L-196 旧史解释，不增加交易候选。",
            },
            _locked=True,
        )


if __name__ == "__main__":
    register()
