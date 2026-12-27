"""Register only the eight pre-specified rules in the append-only history."""

import json

from cash294 import HERE, RULES, H, digest

# isort: split
from scan import ROOT, guard


def register():
    result = json.loads((HERE / "results.json").read_text())
    sha = digest()
    assert result["hash"] == sha and list(result["results"]) == RULES
    ledger = guard.TrialLedger()
    with ledger.locked():
        old = {
            x["factor"]: x for x in ledger.read("cn") if x.get("family") == "L294-cash"
        }
        for k, r in result["results"].items():
            stats = {key: r[key] for key in ["n", "days", "net", "holm", "watch"]}
            stats.update({key: r[key]["mean"] for key in ["style", "industry", "tape"]})
            factor = "L294_" + k
            if factor in old:
                assert (
                    old[factor]["stats"] == stats and old[factor]["source_hash"] == sha
                )
                continue
            params = {"rule": k}
            cfg = {
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
                "hold": H,
                "market": "cn",
            }
            h = guard.stable_hash
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": factor,
                    "family": "L294-cash",
                    "motivation": "现金分红后填息状态与短期回流、反转",
                    "source_hash": sha,
                    "params": params,
                    "params_hash": h(params, 64),
                    "config": cfg,
                    "config_hash": h(cfg, 64),
                    "trial_id": factor + "-" + h([params, cfg]),
                    "stats": stats,
                    "note": "L-294 沪深旧史八项探索，账户、滑点和时点均为执行复核。",
                },
                _locked=True,
            )
    print("verified", len(RULES))


if __name__ == "__main__":
    register()
