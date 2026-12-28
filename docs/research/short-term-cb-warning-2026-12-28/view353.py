"""Bundle only the fields needed for the interactive lot comparison."""

import json
import re

from audit353 import HERE, table


def render():
    e = table("events")
    assert e.path.str.fullmatch(
        r"finalpage/\d{4}-\d{2}-\d{2}/\d+\.pdf", flags=re.IGNORECASE
    ).all()
    assert not e.name.str.contains("[<>&]").any()
    keys = [
        "code",
        "name",
        "day",
        "path",
        "entry",
        "sell",
        "buyDay",
        "buy",
        "net",
        "pnl",
        "fee",
        "base",
        "premium",
        "H",
        "lateDays",
        "coupon",
    ]
    data = json.dumps(
        e[keys].to_dict("records"),
        ensure_ascii=False,
        allow_nan=False,
        separators=(",", ":"),
    )
    return (HERE / "viewer.tpl").read_text().replace("__DATA__", data)


if __name__ == "__main__":
    (HERE / "viewer.html").write_text(render())
