"""Append the two preregistered dividend exit choices once."""

import json
import sys

from study385 import HERE, TESTS, digest

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
# isort: split
from factorlab import guard


def register():
    result = json.loads((HERE / "results.json").read_text())
    source = digest()
    assert result["hash"] == source and list(result["tests"]) == TESTS
    rows = {
        k: {m: r[m] for m in ("n", "days", "net", "tax", "holm", "watch")}
        for k, r in result["tests"].items()
    }
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r for r in ledger.read("cn") if r.get("family") == "L385-clock"
        }
        for k, stats in rows.items():
            name = "L385_" + k
            plan = "PLAN.md"
            cfg = {
                "market": "cn",
                "hold": None,
                "plan": str((HERE / plan).relative_to(ROOT)),
            }
            params = {"rule": k, "kind": "exit"}
            if name in prior:
                assert (
                    prior[name]["stats"] == stats
                    and prior[name]["source_hash"] == source
                )
                continue
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": name,
                    "family": "L385-clock",
                    "motivation": "分红持仓的跨月税差",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-385 两项探索，净增量和税差均为计划日等权基点。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
