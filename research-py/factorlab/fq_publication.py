"""Print the reviewed website contract from code only. No panels, ledger or performance data."""

import json

from . import fq_site as site


def publication():
    items = []
    for kind, keys in (("factor", site.FACTORS), ("preset", site.PRESETS), ("neutral_ref", ["cn_bp"])):
        for key in keys:
            factor = site.registered_factor(key)
            pin = site._PUBLISHED[factor, kind == "neutral_ref" or key == site.NEUTRAL_EP]
            decision = site.NEUTRAL_VERDICT if kind == "neutral_ref" else site.VERDICTS[key]
            row = dict(kind=kind, key=key, direction=site.get(factor).direction,
                       sourceHash=pin.source, paramsHash=pin.params, configHash=pin.config,
                       dataSnapshot=pin.snapshot, explore=pin.trial_id(factor, "explore"),
                       validate=pin.trial_id(factor, "validate"), **site.verdict_fields(decision))
            # 展示文案里含有研究统计值，不进身份表。
            del row["verdictNote"]
            if kind == "preset":
                meta = site.preset_meta(key, "")
                row.update(label=meta["label"], components=[[c["factor"], c["sign"]] for c in meta["components"]],
                           since=meta.get("since"))
            else:
                meta = site.factor_meta(key)
                row.update(label=meta["label"] + ("（行业与规模中性对照）" if kind == "neutral_ref" else ""),
                           group=meta["group"], unit=meta["unit"])
            items.append(row)
    return items


if __name__ == "__main__":
    print("[\n  " + ",\n  ".join(json.dumps(row, ensure_ascii=False) for row in publication()) + "\n]")
