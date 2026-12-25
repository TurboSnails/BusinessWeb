"""L-173 合成记录和匿名汇总核查，无需原始行情或披露。"""
import json
import pandas as pd
import pytest

import holder_direction_l173 as h


def test_roles_venue_units_identity_dedup_and_actual_date():
    sh = dict(COMPANY_CODE="600001", CHANGE_DATE=h.START, CHANGE_REASON="二级市场买卖",
              STOCK_TYPE="A股", NAME="A", DUTY="董事、核心技术人员", CHANGE_NUM="-1,100",
              CURRENT_AVG_PRICE="1", FORM_DATE="2010-01-12")
    kept, stats = h.select_rows("sse", [sh, sh, dict(sh, DUTY="核心技术人员"),
                                        dict(sh, STOCK_TYPE="B股"), dict(sh, CHANGE_DATE="2009-12-31")])
    assert kept == [("600001", h.START, -1100)]
    assert stats["duplicate"] == stats["other_role"] == stats["other_share_type"] == 1
    sz = dict(zqdm="000001", jyrq=h.END, bdyy="竞价交易", bdgs="-0.0101", bdjj="1",
              ggxm="A", gdxm="A", zw="董秘", gxlb="本人")
    kept, stats = h.select_rows("szse", [sz, dict(sz, gxlb="配偶"), dict(sz, gdxm="B"),
                                         dict(sz, zw="证券事务代表"), dict(sz, bdyy="大宗交易"),
                                         dict(sz, zqdm="200001"), dict(sz, jyrq="2023-08-16")])
    assert kept == [("000001", h.END, -101)]
    assert stats["in_period"] == 6 and stats["not_self_or_unknown"] == stats["identity_uncertain"] == 1


def test_net_is_share_weighted_and_zero_removed():
    events, zeros = h.net_days([("A", h.START, n) for n in (1, 2, -5)] +
                               [("A", h.END, n) for n in (100, -100)] + [("B", h.START, 1)])
    assert zeros == 1 and events.buy.tolist() == [False, True]


def bars():
    return pd.DataFrame(dict(date=pd.bdate_range("2020-05-11", periods=11), code="A", open=10,
                             close=[10, 11, 9, 11, 9, 10, 11, 10, 9, 10, 10],
                             volume=[13, 13, 10, 13, 10, 10, 13, 10, 10, 13, 10],
                             is_suspended=False))


def at_end(prices):
    events = pd.DataFrame(dict(code=["A"], date=[prices.date.max()], buy=[True]))
    return h.signals(events, prices).iloc[0]


def test_p2_exact_two_thirds_and_1_3_doji_excluded():
    p = bars()
    assert at_end(p).P2
    p.loc[6, "volume"] = 12
    assert not at_end(p).P2
    p = bars()
    p.loc[5, "volume"] = 13
    assert not at_end(p).P2
    p = bars()
    p.loc[8, "close"] = 10
    assert not at_end(p).mixed


def test_p0_strict_volume_and_body_not_previous_close():
    p = bars()
    p.loc[8:, "volume"] = [18, 10, 11]
    p.loc[9:, "open"] = [15, 8]
    p.loc[9:, "close"] = [14, 9]
    assert at_end(p).P0
    p.loc[10, "volume"] = 10
    assert not at_end(p).P0
    p.loc[10, "volume"] = 11
    p.loc[8, "volume"] = 10
    assert not at_end(p).P0


@pytest.mark.parametrize("column,value", [("is_suspended", True), ("open", 0),
                                          ("volume", 0), ("close", float("nan"))])
def test_windows_do_not_skip_bad_days(column, value):
    p = bars()
    p.loc[0, column] = value
    assert at_end(p).valid3 and not at_end(p).valid11
    p.loc[9, column] = value
    assert not at_end(p).valid3


def test_missing_stock_day_and_no_forward_roll():
    p = bars()
    p.loc[9, "code"] = "B"
    assert not at_end(p).valid3
    events = pd.DataFrame(dict(code=["A"], date=[pd.Timestamp("2020-05-23")], buy=[False]))
    assert not h.signals(events, p).iloc[0].valid3


def test_equal_company_weights_and_denominators():
    frame = pd.DataFrame(dict(code=list("AAAABBC"), buy=[True]*3 + [False, True, False, True],
                              P0=[True]*3 + [False, False, True, True]))
    p = h.paired(frame, "P0")
    assert p["companies"] == 2 and p["difference"] == 0 and p["p_two_sided"] == 1
    f = h.frequencies(frame, "P0")
    assert f["base_buy"] == 5/7 and f["buy_given_hit"] == 4/5 and f["hit_given_sell"] == .5


def test_read_bounds(monkeypatch):
    events, _ = h.net_days([("A", h.END, 1)])
    def fake_read(path, *, columns, filters):
        assert path == h.PRICES and columns == ["code", "date", "open", "close", "volume", "is_suspended"]
        assert filters[-1] == ("date", "<=", pd.Timestamp(h.END))
        raise StopIteration
    monkeypatch.setattr(h.pq, "read_table", fake_read)
    with pytest.raises(StopIteration):
        h.match(events)
    with pytest.raises(ValueError):
        h.match(events.assign(date=pd.Timestamp("2023-08-16")))


def test_report_reconciliation():
    report = json.loads((h.HERE / "holder_direction_l173.json").read_text(encoding="utf8"))
    for source in report["source_rows"].values():
        assert sum(source.values()) == 2 * source["in_period"]
    for name in ["P0", "P2", "P2_min3_each"]:
        group = report[name]
        assert len(group["by_year"]) == 14
        for key in ["net_buy", "net_sell", "buy_hits", "sell_hits"]:
            for split in ["by_year", "by_exchange"]:
                assert group["overall"][key] == sum(v[key] for v in group[split].values())
    for key in ["buy_hits", "sell_hits"]:
        assert report["P2"]["overall"][key] == report["P2_min3_each"]["overall"][key]
