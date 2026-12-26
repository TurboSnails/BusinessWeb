"""Unregistered feed check using the already observed December close. Never writes to the live book."""

import json

from forward252 import HERE, capture, schedule


def main():
    row = schedule()["2026-12"]
    archive = json.loads((HERE / "history.json").read_text())["2026-12"]
    ticket = capture(row)
    assert ticket["orders"]["pairs"] == archive["pairs"]
    assert all(
        data == archive["daily"][k][row["signal"]]
        for k, (data, _) in ((k, ticket["prices"][k]) for k in archive["daily"])
    )
    print("historical feed rehearsal", len(ticket["prices"]), ticket["orders"]["qty"])


if __name__ == "__main__":
    main()
