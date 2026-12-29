"""Append the two preregistered subscription choices once."""

import json
import sys

from study384 import HERE, TESTS, digest

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
# isort: split
from factorlab import guard


def register():
    result = json.loads((HERE / "results.json").read_text())
    source = digest()
    assert result["hash"] == source and list(result["tests"]) == TESTS
    rows = {
        k: {m: r[m] for m in ("n", "days", "net", "delta", "holm", "watch")}
        for k, r in result["tests"].items()
    }
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L384-strike"
        }
        for k, stats in rows.items():
            name = "L384_" + k
            plan = "PLAN.md"
            cfg = {
                "market": "cn",
                "hold": None,
                "plan": str((HERE / plan).relative_to(ROOT)),
            }
            params = {"rule": k, "kind": "screen"}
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
                    "family": "L384-strike",
                    "motivation": "申购前转股价值与同日择券",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-384 两项探索，净额及差额均为期望累计元。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
