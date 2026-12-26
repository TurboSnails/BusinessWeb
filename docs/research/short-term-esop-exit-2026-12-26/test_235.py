from datetime import date, timedelta
from types import SimpleNamespace

import pandas as pd
import pytest

from fetch235 import KEYS
from replay235 import frame, reconcile
from run235 import END, HERE, START, align, first_only, label, mark
from source235 import classify, normalize, read, sample, source


@pytest.mark.parametrize(
    "title,cat",
    [
        ("锁定期届满的提示性公告", "unlock"),
        ("第一个锁定期届满的公告", "unlock"),
        ("存续期即将届满的公告", "warning"),
        ("存续期展期即将届满的提示性公告", "warning"),
        ("存续期届满暨延期的提示性公告", "extend"),
        ("所持股份出售完毕暨终止的公告", "sold"),
        ("股票出售完毕的更正公告", "exclude"),
        ("第二批股票出售完毕的公告", "ambiguous"),
        ("尚未全部出售的公告", "ambiguous"),
        ("存续期的公告", "other"),
        ("存续期展期的独立意见", "text"),
    ],
)
def test_group(title, cat):
    assert classify("600012", "关于第一期员工持股计划" + title) == cat


def test_plan_label():
    assert label("2020年第三期员工持股计划") == label("第3期员工持股计划") == "phase3"
    assert label("2020年度员工持股计划") == "year2020"
    assert label("关于员工持股计划第一个锁定期届满的公告") == ""


def test_clock():
    def ann(uid, day):
        return normalize(
            {
                "id": uid,
                "stock": "000001",
                "title": "员工持股计划出售完毕公告",
                "stamp": "2018-06-08T12:00:00",
                "path": "finalpage/2018-06-" + day + "/123.PDF",
            }
        )

    m = SimpleNamespace(
        days=pd.to_datetime(["2018-06-08", "2018-06-11"]), codes=pd.Index(["000001"])
    )
    f = align([ann("A", "10"), ann("B", "09")], m)
    assert list(f.id) == ["B", "A"] and list(f.duplicate) == [False, True]
    assert f.weekend.all() and (f.buy > f.date).all()


def test_marks():
    x = pd.DataFrame(
        {
            "group": ["unlock", "warning", "extend", "sold", "sold"],
            "Q": [True] * 5,
            "V": [True, True, False, False, True],
        }
    )
    y = mark(x)
    assert list(y.Q) == list(y.A) and y.V.sum() == 1 and y.U.sum() == 1


def test_first():
    x = pd.DataFrame({"id": list("abcd"), "t": [15, 17, 34, 35], "code": ["X"] * 4})
    assert list(first_only(x).id) == ["a", "d"]


def test_archive():
    blocks = read(HERE / "titles.json.gz")
    assert set(KEYS) == {b["key"] for b in blocks}
    for k in KEYS:
        start = date.fromisoformat(START)
        for b in [b for b in blocks if b["key"] == k]:
            assert start == date.fromisoformat(b["start"])
            start = date.fromisoformat(b["end"]) + timedelta(days=1)
            assert len({r["id"] for r in b["rows"]}) == b["n"]
        assert start == date.fromisoformat(END) + timedelta(days=1)
    assert source()[0] == read(HERE / "tags.json.gz")


def test_follow():
    sel = frame("selection.csv.gz")
    sold = sel[sel.group == "sold"]
    for g in ["extend", "warning", "unlock"]:
        f = frame("follow_" + g + ".csv.gz")
        for r in f.itertuples():
            assert date.fromisoformat(r.date) + timedelta(
                days=180
            ) <= date.fromisoformat(END)
            cand = [
                d
                for d, title in sold[sold.code == r.code][["date", "title"]].values
                if label(title) == r.plan
                and 0 < (date.fromisoformat(d) - date.fromisoformat(r.date)).days <= 180
            ]
            assert min(cand) == r.sale if cand else pd.isna(r.sale)


def test_all():
    e = frame("events.csv.gz")
    reconcile(e)
    docs = read(HERE / "documents.json.gz")
    expected = {r["id"] for r in sample(source()[0])} | set(e[e.V].id)
    assert not e.duplicated(["code", "buy"]).any()
    assert {r["id"] for r in docs} == expected
    assert set(frame("peers.csv.gz").id) == set(e[e.V].id)
    assert set(frame("check.csv").id) == expected


def test_check_links_and_days():
    import re

    report = (HERE / "RESULTS.md").read_text()
    paths = {r["path"] for r in read(HERE / "documents.json.gz")}
    refs = re.findall(r"https://static.cninfo.com.cn/(finalpage/[^)]+)", report)
    assert len(refs) == 8 and set(refs) <= paths
    c = frame("cases.csv")
    z = c[c.sold.notna()]
    assert len(z) == 3 and (z.close > z.open).all() and (z.change > 0).sum() == 2
    for r in z.itertuples():
        assert r.share == pytest.approx(r.sold / r.volume)
        assert str(r.id) + ".PDF" in report
    a = read(HERE / "attribution.json")
    assert sum(v["n"] for v in a["by_route"].values()) == 48
    assert a["trim_net"][5]["net"] < 0 and a["trim_net"][4]["net"] > 0


def test_summary_tables():
    s = read(HERE / "results.json")["tests"]
    rows = [
        x.replace("−", "-").split("|")[1:-1]
        for x in (HERE / "RESULTS.md").read_text().splitlines()
        if len(x) > 2 and x[0] == "|" and x[1] in s
    ]
    assert len(rows) == 12
    for row in rows:
        r = s[row[0][0]]
        if len(row) == 10:
            assert row[1] == f"{r['n']}/{r['dates']}"
            data = [
                r["gross"],
                r["net"],
                *[r[c]["mean"] for c in ["style", "industry", "tape"]],
                r["late"],
                r["stress"],
            ]
            assert row[2:-1] == [f"{x * 100:+.3f}" for x in data]
            assert float(row[-1]) == r["p"]
        else:
            a = r["account"]
            assert int(row[1]) == a["counts"]["buys"]
            assert row[2:5] == [
                f"{a['mean_exposure'] * 100:.3f}%",
                f"{a['cagr'] * 100:+.3f}%",
                f"{a['maxdd'] * 100:.3f}%",
            ]
            assert row[5:] == [
                f"{r[x]['net_profit']:+,.0f}" for x in ["account", "late_account"]
            ]
