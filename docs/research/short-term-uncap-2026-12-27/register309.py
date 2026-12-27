"""Register only the six pre-specified rules in the append-only history."""

import json

from study309 import HERE, TESTS, base, digest

ROOT, guard = base.ROOT, base.guard


def register():
    result = json.loads((HERE / "results.json").read_text())
    sha = digest()
    assert result["hash"] == sha and list(result["tests"]) == TESTS
    ledger = guard.TrialLedger()
    with ledger.locked():
        old = {
            x["factor"]: x for x in ledger.read("cn") if x.get("family") == "L309-uncap"
        }
        for k, r in result["tests"].items():
            stats = {
                key: r[key] for key in ["matched", "dates", "net", "holm", "watch"]
            }
            stats.update({key: r[key]["mean"] for key in ["style", "industry", "tape"]})
            factor = "L309_" + k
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
                    "family": "L309-uncap",
                    "motivation": "风险警示撤销后的延续或反转",
                    "source_hash": sha,
                    "params": params,
                    "params_hash": h(params, 64),
                    "config": cfg,
                    "config_hash": h(cfg, 64),
                    "trial_id": factor + "-" + h([params, cfg]),
                    "stats": stats,
                    "note": "L-309 六项探索，按原状态、首日表现和原文核对分组，未读个股锁箱。",
                },
                _locked=True,
            )
    print("verified", len(TESTS))


if __name__ == "__main__":
    register()
