"""Append the predeclared 14 exit tests. The timing checks are diagnostics only."""

from exit343 import digest
from original343 import HERE, RULES, lib, load


def register():
    r = load(HERE / "results.json")
    source = digest()
    assert r["hash"] == source and list(r["tests"]) == RULES
    guard = lib.guard
    ledger = guard.TrialLedger()
    family = "L343-notice-exit"
    cfg = {
        "market": "cn",
        "hold": 10,
        "plan": str((HERE / "PLAN.md").relative_to(lib.ROOT)),
    }
    with ledger.locked():
        old = {v["factor"]: v for v in ledger.read("cn") if v.get("family") == family}
        for k, b in r["tests"].items():
            stats = {
                f: b["base"][f]
                for f in ["hits", "days", "advanced", "gain", "end", "dd"]
            }
            stats.update(paired=b["pair"]["sum"], holm=b["holm"], watch=b["watch"])
            name = "L343_" + k
            if name in old:
                assert (
                    old[name]["stats"] == stats and old[name]["source_hash"] == source
                )
                continue
            params = {"rule": k, "kind": "early_exit"}
            h = guard.stable_hash
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": name,
                    "family": family,
                    "motivation": "异动公告后提前卖出原持仓，保留原始买单和股数",
                    "source_hash": source,
                    "params": params,
                    "params_hash": h(params, 64),
                    "config": cfg,
                    "config_hash": h(cfg, 64),
                    "trial_id": name + "-" + h([params, cfg]),
                    "stats": stats,
                    "note": "L-343 七户两方向，交易日口径。日历日期和按新净值定仓另作解释。旧史探索。",
                },
                _locked=True,
            )
    print("checked", len(RULES))


if __name__ == "__main__":
    register()
