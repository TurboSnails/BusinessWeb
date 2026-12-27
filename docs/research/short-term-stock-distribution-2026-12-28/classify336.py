"""Extract explicit per-ten-share proposals. Unresolved text remains unclassified."""

import json
import re
import sys
from collections import Counter
from hashlib import sha256
from pathlib import Path

HERE = Path(__file__).resolve().parent
UNIT = r"每(?:10|十)(?:\.0+)?股"
NUM = r"([0-9]+(?:\.[0-9]+)?)"
TRANSFER = r"转[赠增](?:股本|股份|股票|红股)?"
GIFT = r"(?:派?送|送派)(?:红股|股|股票股利|股票|股份)?"
CASH = r"(?:派发?|分派|发放|分配)(?:现金(?:红利|股利|股息)?|红利|息|人民币){0,2}"


def classify(s):
    # Do not infer per-ten values from totals or collapsed table cells.
    parts = [p[:98] for p in re.split(UNIT, s)[1:]]

    def numbers(pattern, unit):
        return sorted(
            {
                float(n)
                for p in parts
                for n in re.findall(
                    r"(?<!不)(?<!共计)(?<!合计)" + pattern + NUM + unit, p
                )
            }
        )

    transfer = numbers(TRANSFER, "股")
    gift = numbers(GIFT, "股")
    cash = numbers(CASH, "元")
    out = {"transfer": transfer, "gift": gift, "cash": cash}
    qty = sum(transfer + gift)
    if (
        max(map(len, [transfer, gift, cash])) > 1
        or max(transfer + gift + [0]) > 40
        or any(
            re.search(
                r"(?:转[赠增]|送红股|派现|现金红利|现金股利).{0,5}(?:不低于|不超过|至少|至多)",
                p,
            )
            for p in parts
        )
    ):
        label = "conflict"
    elif qty > 0:
        label = "PC" if qty >= 10 else "PN"
    elif sum(cash) > 0 and (
        not re.search("转[增赠]|送股|送红股|送转|股票股利", s)
        or (
            re.search(r"不[^,。;]{0,13}转[增赠]", s)
            and not re.search(r"(?:转[增赠]|送红股|送股)(?:股本|股份)?[1-9]", s)
        )
    ):
        label = "LN"
    else:
        label = "unclear"
    return dict(out, label=label)


def run(cache):
    rows = json.loads((HERE / "docs.json").read_text())
    out = {}
    for r in rows:
        p = cache / r["id"]
        if not r.get("codeFound"):
            out[r["id"]] = {"label": r.get("error", "code")}
            continue
        assert sha256(p.read_bytes()).hexdigest() == r["sha256"]
        s = p.with_suffix(".txt").read_text()
        out[r["id"]] = dict(classify(s), textHash=sha256(s.encode()).hexdigest())
    print(Counter(q["label"] for q in out.values()))
    (HERE / "labels.json").write_text(json.dumps(out, indent=1) + "\n")


if __name__ == "__main__":
    run(Path(sys.argv[1]))
