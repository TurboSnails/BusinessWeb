"""Bundle only numeric series. The viewer does not fetch data or run tests."""

import json

from run318 import PRIOR, ROOT


def data():
    checks = json.loads((ROOT / "checks.json").read_text())
    out = []
    for name, root in (("318", ROOT), ("266", PRIOR)):
        record = checks[name]
        rules = json.loads((root / "results.json").read_text())["rules"]
        returns = {
            k: {
                **{
                    key: r[key]
                    for key in ("n", "days", "diff", "control", "ci", "holm")
                },
                "treated": r["net"],
            }
            for k, r in rules.items()
        }
        out.append(
            {"all": record["all"], "spaced": record["spaced"], "returns": returns}
        )
    return out


if __name__ == "__main__":
    html = (ROOT / "viewer.tpl").read_text()
    (ROOT / "viewer.html").write_text(
        html.replace(
            "__DATA__", json.dumps(data(), allow_nan=False, separators=(",", ":"))
        )
    )
