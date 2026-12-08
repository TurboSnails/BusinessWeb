"""cn_disclose 解析单测：写死样例行，不联网。"""

import numpy as np
import pandas as pd

from factorlab.sources import cn_disclose as c


def _jgdy_rows():
    base = {"SECUCODE": "002249.SZ", "SECURITY_CODE": "002249", "SECURITY_NAME_ABBR": "大洋电机", "ORG_CODE": "10118621",
            "NOTICE_DATE": "2024-03-05 00:00:00", "RECEIVE_START_DATE": "2024-03-01 00:00:00",
            "RECEIVE_END_DATE": "2024-03-01 00:00:00", "RECEIVE_OBJECT_TYPE": "001", "OBJECT_CODE": "1",
            "SOURCE": "007", "RECEIVE_PLACE": "会议室", "RECEIVE_WAY": "001", "RECEIVE_WAY_EXPLAIN": "特定对象调研",
            "INVESTIGATORS": "x", "RECEPTIONIST": "y", "IS_MAX_REPORT": "0", "EUTIME": "2024-03-05 20:00:00",
            "SUM": 3, "ORG_TYPE_CODE": "004001", "IS_SOURCE": "1", "NUMBERNEW": "1"}
    return pd.DataFrame([
        {**base, "RECEIVE_OBJECT": "长安基金", "ORG_TYPE": "基金管理公司", "NUM": 1},
        {**base, "RECEIVE_OBJECT": "中泰证券", "ORG_TYPE": "证券公司", "NUM": 2},
        {**base, "RECEIVE_OBJECT": "中泰证券", "ORG_TYPE": "证券公司", "NUM": 2},  # 重复行应被去重
        {**base, "RECEIVE_OBJECT": "某私募", "ORG_TYPE": "资产管理公司", "NUM": 3},
    ])


def test_parse_jgdy_and_events():
    df = c.parse_jgdy(_jgdy_rows())
    assert len(df) == 3
    assert df["code"].iloc[0] == "002249"
    assert df["ann_date"].dtype.kind == "M" and df["survey_start"].dtype.kind == "M"
    ev = c.jgdy_events(df)
    assert len(ev) == 1
    r = ev.iloc[0]
    assert r["n_org"] == 3 and r["n_fund"] == 1 and r["n_broker"] == 1 and r["n_private"] == 1
    assert r["ann_lag_days"] == 4


def test_parse_seo():
    raw = pd.DataFrame([{
        "SECURITY_CODE": "2205", "SECURITY_NAME_ABBR": "国统股份", "SEO_TYPE": "1", "ISSUE_NUM": 16152018,
        "ISSUE_PRICE": 27, "ISSUE_DATE": "2010-12-16 00:00:00", "ISSUE_LISTING_DATE": "2011-01-11 00:00:00",
        "LOCKIN_PERIOD": "1年", "CLOSE_PRICE": 99.0, "CHANGE_RATE": 5.0,
    }])
    out = c.parse_seo(raw)
    assert out["code"].iloc[0] == "002205"
    assert out["seo_type"].iloc[0] == "定向增发"
    assert out["lockin_months"].iloc[0] == 12
    assert "close_price" not in out.columns and "CLOSE_PRICE" not in out.columns  # 价量列丢弃


def test_lockin_months():
    assert c.parse_lockin_months("1年") == 12
    assert c.parse_lockin_months("6个月") == 6
    assert c.parse_lockin_months("36个月") == 36
    assert c.parse_lockin_months("1-3年") == 36 and c.parse_lockin_months("1-3年", "min") == 12
    assert c.parse_lockin_months("0.5-1.5年") == 18 and c.parse_lockin_months("0.5年", "min") == 6
    assert np.isnan(c.parse_lockin_months(None))
    assert np.isnan(c.parse_lockin_months("不适用"))


def test_parse_incentive():
    ev = pd.DataFrame([{
        "SECURITY_CODE": "600754", "NOTICE_DATE": "2025-09-05 00:00:00", "ORG_NAME": "锦江", "EI_TARGET": "003",
        "INITIAL_EXERCISE_PRICE": "11.85", "TOTAL_INCENTIVE_SHARES": "800", "EI_TARGET_CH": "股票",
        "PLAN_PROCESS": "004", "PLAN_PROCESS_CH": "实施", "RELINFOCODE": "AN1",
        "PLAN_NOTICE_DATE": "2024-08-10 00:00:00", "NOTICE_TITLE": "t", "EI_NUM": "108",
    }])
    e = c.parse_inc_event(ev)
    assert e["initial_price"].iloc[0] == 11.85 and e["n_grantee"].iloc[0] == 108
    assert e["plan_ann_date"].iloc[0] == pd.Timestamp("2024-08-10")
    plan = pd.DataFrame([{"SECURITY_CODE": "430462", "LASTEST_NOTICE_DATE": "2017-04-11 00:00:00", "INCENTIVE_SHARES": 200,
                          "EXERCISE_PRICE": 7.5, "AUTHORIZE_DATE": None}])
    p = c.parse_inc_plan(plan)
    assert p["code"].iloc[0] == "430462" and p["grant_date"].isna().all()


def test_parse_top10():
    raw = pd.DataFrame([{
        "SECURITY_CODE": "000518", "SECURITY_NAME_ABBR": "四环生物", "END_DATE": "2024-09-30 00:00:00",
        "UPDATE_DATE": "2024-10-30 00:00:00", "NOTICE_DATE": "2024-10-30 00:00:00", "HOLDER_RANK": 1,
        "HOLDER_NAME": "郁琴芬", "HOLD_NUM": 147381643, "FREE_HOLDNUM_RATIO": 14.3, "XZCHANGE": 0,
        "HOLD_NUM_CHANGE": "不变", "HOLDNUM_CHANGE_NAME": "不变",
    }])
    t = c.parse_top10(raw)
    assert t["code"].iloc[0] == "000518" and t["ann_date"].iloc[0] == pd.Timestamp("2024-10-30")
    assert t["hold_shares"].iloc[0] == 147381643


def test_quarter_ends():
    from datetime import date

    q = c.quarter_ends(date(2025, 12, 31), date(2026, 9, 30))
    assert q == [date(2025, 12, 31), date(2026, 3, 31), date(2026, 6, 30), date(2026, 9, 30)]


def test_classify_esop_title():
    f = c.classify_esop_title
    assert f("第一期员工持股计划（草案）") == "draft"
    assert f("2015年度员工持股计划（草案）摘要") == "draft_summary"
    assert f("关于公司2014年员工持股计划完成股票购买的公告") == "complete"
    assert f("关于公司员工持股计划完成非交易过户的公告") == "complete"
    assert f("北京市中伦律师事务所关于公司第一期员工持股计划之法律意见书") == "other"
    assert f("关于筹划员工持股计划股票停牌的公告") == "prep"
    assert f("关于第一期员工持股计划实施进展的公告") == "progress"
    assert f("关于第一期员工持股计划锁定期届满的提示性公告") == "lock_expire"
    assert f("年度报告") == "other"


def test_parse_esop_ann():
    raw = pd.DataFrame([{
        "secCode": "600388", "secName": "龙净环保", "announcementId": "1", "announcementTime": 1796659200000,
        "announcementTitle": "关于<em>第一期</em>员工持股计划实施进展的公告", "adjunctUrl": "finalpage/2026-12-08/1.PDF",
    }])
    a = c.parse_esop_ann(raw)
    assert a["ann_date"].iloc[0] == pd.Timestamp("2026-12-08")  # 毫秒时间戳按北京时间取日
    assert a["kind"].iloc[0] == "progress" and a["plan_name"].iloc[0] == "第一期员工持股计划"
    assert a["pdf_url"].iloc[0].startswith("http://static.cninfo.com.cn/finalpage/")


def test_parse_esop_complete_text():
    t = ("截至2026年5月8日，本员工持股计划已通过二级市场集中竞价交易方式累计买入公司股票32,810,000股，"
         "占公司总股本的2.74%，成交金额为 150,000,000 元，成交均价为 4.57 元/股。锁定期为12个月。")
    r = c.parse_esop_complete_text(t)
    assert r["shares"] == 32810000 and r["pct_total"] == 2.74
    assert r["amount"] == 150000000 and r["avg_price"] == 4.57 and r["lock_months"] == 12


def test_parse_esop_draft_text():
    t = ("本员工持股计划的资金来源为员工合法薪酬、自筹资金。股票来源为二级市场购买。参加对象不超过 200 人。"
         "本员工持股计划锁定期为36个月。资金总额不超过 5,000 万元。")
    r = c.parse_esop_draft_text(t)
    assert "薪酬" in r["fund_source"] and "二级市场" in r["stock_source"]
    assert r["lock_months"] == 36 and r["max_holders"] == 200 and r["max_amount_wan"] == 5000


def test_limiter_spacing():
    import time

    lim = c.Limiter(0.05)
    t0 = time.monotonic()
    for _ in range(4):
        lim.wait()
    assert time.monotonic() - t0 >= 0.15 - 1e-3


def test_seo_extra():
    raw = pd.DataFrame([
        {"FINANCE_CODE": "3533", "TYPE": 3, "PROTYPE": "定向基准日类型", "DETAIL": "董事会决议公告日"},
        {"FINANCE_CODE": "3533", "TYPE": 9, "PROTYPE": "大股东认购比例", "DETAIL": "35.5"},
        {"FINANCE_CODE": "3533", "TYPE": 1, "PROTYPE": "增发价格", "DETAIL": "27"},
    ])
    w = c.seo_extra(raw)
    assert len(w) == 1 and w["base_date_type"].iloc[0] == "董事会决议公告日"
    assert w["major_holder_ratio"].iloc[0] == 35.5 and "增发价格" not in w.columns


def test_classify_inc_title():
    f = c.classify_inc_title
    assert f("金博股份2021年限制性股票激励计划（草案）") == "draft"
    assert f("2021年限制性股票激励计划(草案)摘要公告") == "draft_summary"
    assert f("2021年限制性股票激励计划（草案修订稿）") == "draft_revised"
    assert f("监事会关于公司2021年限制性股票激励计划（草案）的核查意见") == "other"
    assert f("启元律师事务所关于股权激励计划（草案）的法律意见书") == "other"


def test_stock_source():
    from factorlab.sources.cn_disclose import stock_source

    assert stock_source("本员工持股计划通过二级市场购买方式累计买入公司股票") == "二级市场"
    assert stock_source("受让公司回购专用证券账户所持有的公司股票") == "回购,股东转让"
    assert stock_source("无关文字") is None


def test_lock_months_variants():
    from factorlab.sources.cn_disclose import _lock_months, parse_esop_complete_text

    assert _lock_months("所购买的股票锁定期为2015年5月14日至2016年5月13日") == 12
    assert _lock_months("上述股票将按照规定予以锁定12个月") == 12
    assert _lock_months("分三期解锁，解锁时点分别为自公告之日起满12个月、24个月和36个月") == 12
    r = parse_esop_complete_text("累计从二级市场通过竞价交易方式买入公司股票34.85万股，占公司总股本的0.0160%，成交金额合计127.55万元")
    assert r["shares"] == 348500 and abs(r["avg_price"] - 1275500 / 348500) < 1e-9


def test_stock_source_variants():
    from factorlab.sources.cn_disclose import stock_source

    assert stock_source("通过二级市场完成公司股票购买") == "二级市场"
    assert stock_source("通过二级市场竞价方式共计买入国联水产股票") == "二级市场"


def test_esop_bracket_price_and_holder_block():
    from factorlab.sources.cn_disclose import parse_esop_complete_text, stock_source

    assert parse_esop_complete_text("成交均价为【8.525】元/股")["avg_price"] == 8.525
    assert "股东转让" in stock_source("通过大宗交易方式（控股股东大宗交易转让）购买")


def test_parse_jgdy_slim_columns():
    import pandas as pd
    from factorlab.sources.cn_disclose import jgdy_events, parse_jgdy

    raw = pd.DataFrame({"SECUCODE": ["000001.SZ"] * 2, "SECURITY_CODE": ["000001"] * 2, "SECURITY_NAME_ABBR": ["平安银行"] * 2,
                        "NOTICE_DATE": ["2022-05-06"] * 2, "RECEIVE_START_DATE": ["2022-05-05"] * 2,
                        "RECEIVE_END_DATE": ["2022-05-05"] * 2, "RECEIVE_OBJECT": ["甲基金", "乙证券"],
                        "RECEIVE_WAY_EXPLAIN": ["特定对象调研"] * 2, "NUM": [1, 2], "SUM": [2, 2],
                        "ORG_TYPE": ["基金管理公司", "证券公司"], "IS_SOURCE": ["1", "1"]})
    ev = jgdy_events(parse_jgdy(raw))
    assert len(ev) == 1 and ev.iloc[0]["n_fund"] == 1 and ev.iloc[0]["n_broker"] == 1 and ev.iloc[0]["ann_lag_days"] == 1
