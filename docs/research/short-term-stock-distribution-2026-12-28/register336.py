"""Register only the six pre-specified rules in the append-only history."""

import json

from study336 import HERE, TESTS, base, digest

ROOT, guard = base.ROOT, base.guard


def register():
    result = json.loads((HERE / "results.json").read_text())
    sha = digest()
    assert result["hash"] == sha and list(result["tests"]) == TESTS
    ledger = guard.TrialLedger()
    with ledger.locked():
        old = {
            x["factor"]: x
            for x in ledger.read("cn")
            if x.get("family") == "L336-stock-distribution"
        }
        for k, r in result["tests"].items():
            stats = {
                key: r[key] for key in ["matched", "dates", "net", "holm", "watch"]
            }
            stats.update({key: r[key]["mean"] for key in ["style", "industry", "tape"]})
            factor = "L336_" + k
            if factor in old:
                assert (
                    old[factor]["stats"] == stats and old[factor]["source_hash"] == sha
                )
                continue
            params = {"rule": k}
            cfg = {
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
                "hold": 10,
                "market": "cn",
            }
            h = guard.stable_hash
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": factor,
                    "family": "L336-stock-distribution",
                    "motivation": "送转与派现提议与阴缩阳放",
                    "source_hash": sha,
                    "params": params,
                    "params_hash": h(params, 64),
                    "config": cfg,
                    "config_hash": h(cfg, 64),
                    "trial_id": factor + "-" + h([params, cfg]),
                    "stats": stats,
                    "note": "L-336 六项探索，考察送转比例、现金分红及量价，未读个股锁箱。",
                },
                _locked=True,
            )
    print("verified", len(TESTS))


if __name__ == "__main__":
    register()
