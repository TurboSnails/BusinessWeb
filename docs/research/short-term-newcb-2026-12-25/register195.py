"""Append only the six trading trials, linked to their descriptive diagnostics."""

import hashlib
import json

from newcb195 import CALLS, HERE, ROOT, RULES, SNAP, Q

# isort: split
from factorlab import guard


def register():
    paths = [SNAP, Q, CALLS] + [
        HERE / q
        for q in [
            "PLAN.md",
            "ATTRIBUTION.md",
            "fetch195.py",
            "newcb195.py",
            "stats195.py",
            "attribute195.py",
            "calendar.json",
            "events.json.gz",
            "accounts.json.gz",
            "results.json",
            "attribution.json",
            "REPLAY.md",
            "fetch_replay.py",
            "replay195.py",
            "audit195.py",
            "audit.json",
            "later_quotes.json.gz",
            "later_calendar.json",
            "later_events.json.gz",
            "later_results.json",
            "later_access.json",
            "later_accounts.json.gz",
            "EXECUTION.md",
            "execution195.py",
            "execution.json",
            "execution.json.gz",
            "later_execution.json.gz",
        ]
    ]
    source = hashlib.sha256(b"".join(p.read_bytes() for p in paths)).hexdigest()
    rows = json.loads((HERE / "results.json").read_text())
    later = json.loads((HERE / "later_results.json").read_text())
    assert list(rows) == list(RULES)
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r for r in ledger.read("cn") if r.get("family") == "L195-newcb"
        }
        for k, row in rows.items():
            name = "L195_" + k
            stats = {s: row[s] for s in ("n", "dates", "holm", "watch")}
            stats["net"] = row.get("avg", {}).get("net")
            stats["later_net"] = later[k].get("avg", {}).get("net")
            stats["later_dates"] = later[k]["dates"]
            if name in prior:
                assert (
                    prior[name]["stats"] == stats
                    and prior[name]["source_hash"] == source
                )
                continue
            cfg = {
                "market": "cn",
                "hold": 10 if k == "R10" else 5,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            params = {"rule": k}
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": name,
                    "family": "L195-newcb",
                    "motivation": "可转债上市首日卖压与次日买入，同期老券双对照",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-195 六项历史探索。R10 另附同一账户及转股价值分解，不新增候选。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
