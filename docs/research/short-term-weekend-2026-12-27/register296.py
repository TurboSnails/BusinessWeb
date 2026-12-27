"""Register only the four pre-specified rules in the append-only history."""

import json
import sys

from weekend296 import HERE, TESTS, digest

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
# isort: split
from factorlab import guard


def register():
    result = json.loads((HERE / "results.json").read_text())
    sha = digest()
    assert result["hash"] == sha and list(result["tests"]) == TESTS
    ledger = guard.TrialLedger()
    with ledger.locked():
        old = {
            x["factor"]: x
            for x in ledger.read("cn")
            if x.get("family") == "L296-weekend"
        }
        for k, r in result["tests"].items():
            stats = {key: r[key] for key in ["n", "holm", "watch"]}
            stats.update({key: r[key]["mean"] for key in ["A", "B"]})
            factor = "L296_" + k
            if factor in old:
                assert (
                    old[factor]["stats"] == stats and old[factor]["source_hash"] == sha
                )
                continue
            params = {"rule": k}
            cfg = {
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
                "hold": 1,
                "market": "cn",
            }
            h = guard.stable_hash
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": factor,
                    "family": "L296-weekend",
                    "motivation": "周末持仓风险与续做一天期回购",
                    "source_hash": sha,
                    "params": params,
                    "params_hash": h(params, 64),
                    "config": cfg,
                    "config_hash": h(cfg, 64),
                    "trial_id": factor + "-" + h([params, cfg]),
                    "stats": stats,
                    "note": "L-296 四项探索，共用历史，无个股输入。",
                },
                _locked=True,
            )
    print("verified", len(TESTS))


if __name__ == "__main__":
    register()
