"""providers/cni_turn.py 单元测试（离线，假 get）：
python3 -m unittest discover -s tests -p 'test_cni_turn.py'

口径：换手率 = 国证本指数成交量 ÷ 成份股流通股本合计 × 100；流通股本由个股日K 成交量 ÷ 换手率反推；
成份股成交量合计必须与本指数成交量一致（校验不过的日子不写）。下列行情均为合成 fixture。
"""
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from providers import cni_turn as ct  # noqa: E402

D = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]


def kl(vol_lots, turn_pct):
    """同一只股票逐日 (成交量手, 换手率%)。"""
    return {d: (v, t) for d, v, t in zip(D, vol_lots, turn_pct)}


def tencent_payload(sym, rows):
    """newfqkline 不复权日K：[日期, 开, 收, 高, 低, 成交量(手), {}, 换手率, 成交额(万元)]"""
    day = [[d, "1", "1", "1", "1", f"{v:.2f}", {}, f"{t:.2f}", "100.0"] for d, v, t in rows]
    return json.dumps({"code": 0, "data": {sym: {"day": day}}}).encode()


class TestFloatEstimate(unittest.TestCase):
    def test_median_of_neighbours_removes_rounding_noise(self):
        # 真实流通股本 1 亿股；换手率只给两位小数，单日反推有误差，取前后中位数后回到 1 亿
        k = kl([100000, 123400, 98700, 101000, 100000], [10.0, 12.34, 9.87, 10.1, 10.0])
        est = ct.float_estimates(k, half_window=2)
        for d in D:
            self.assertAlmostEqual(est[d], 1e8, delta=1e8 * 0.001)

    def test_step_change_not_lagged(self):
        # 限售股解禁：流通股本当天从 1 亿跳到 4 亿（如 001280 于 2026-12-03 解禁）。
        # 前后中位数会把跳变拖后好几天；估计须当天即切到新水平，跳变前一天仍是旧水平
        ds = [f"2026-11-{i:02d}" for i in range(16, 28)]
        k = {d: (100000 if i < 9 else 400000, 10.0) for i, d in enumerate(ds)}
        est = ct.float_estimates(k, half_window=5)
        self.assertAlmostEqual(est[ds[8]], 1e8)
        self.assertAlmostEqual(est[ds[9]], 4e8)
        self.assertAlmostEqual(est[ds[-1]], 4e8)

    def test_single_day_outlier_ignored(self):
        # 单日换手率异常（数据错）：仍取邻近日的水平
        ds = [f"2026-11-{i:02d}" for i in range(16, 27)]
        k = {d: (100000, 10.0) for d in ds}
        k[ds[5]] = (100000, 5.0)  # 反推出 2 亿
        est = ct.float_estimates(k, half_window=5)
        self.assertAlmostEqual(est[ds[5]], 1e8)

    def test_zero_volume_or_missing_turn_skipped_and_carried(self):
        k = kl([100000, 0, 100000, 100000, 100000], [10.0, 0.0, 10.0, None, 10.0])
        est = ct.float_estimates(k, half_window=1)
        self.assertNotIn("2026-12-01", est)
        self.assertNotIn("2026-12-03", est)
        series = ct.FloatSeries(est)
        self.assertAlmostEqual(series.on("2026-12-01"), 1e8)  # 停牌日沿用最近值
        self.assertAlmostEqual(series.on("2026-11-01"), 1e8)  # 早于首个观测时用首个观测
        self.assertIsNone(ct.FloatSeries({}).on("2026-12-01"))


class TestMembers(unittest.TestCase):
    def test_periods_lookup(self):
        periods = [("2019-12-16", ["000001", "000002"]), ("2026-12-01", ["000001", "000003"])]
        self.assertEqual(ct.members_on(periods, "2026-11-30"), {"000001", "000002"})
        self.assertEqual(ct.members_on(periods, "2026-12-01"), {"000001", "000003"})
        self.assertIsNone(ct.members_on(periods, "2019-12-13"))

    def test_members_csv_roundtrip(self):
        periods = [("2019-12-16", ["000002", "000001"]), ("2026-12-01", ["300750"])]
        with tempfile.TemporaryDirectory() as tmp:
            p = os.path.join(tmp, "m.csv")
            ct.write_members(p, periods, source="测试")
            self.assertEqual(ct.load_members(p), [("2019-12-16", ["000001", "000002"]), ("2026-12-01", ["300750"])])

    def test_parse_cni_members(self):
        payload = json.dumps({"code": 200, "data": {"total": 2, "rows": [
            {"dateStr": "2026-12-04", "seccode": "300750"}, {"dateStr": "2026-12-04", "seccode": "300308"}]}}).encode()
        self.assertEqual(ct.parse_cni_members(payload, expect=2), ("2026-12-04", ["300308", "300750"]))
        with self.assertRaises(ct.FetchError):
            ct.parse_cni_members(payload, expect=100)  # 条数不对：分页没取全或接口异常，不能当成新名单


class TestComputeDay(unittest.TestCase):
    def setUp(self):
        # 两只成份股：流通股本 1 亿 + 3 亿；当日成交 10 万手 + 30 万手 = 4000 万股；换手 = 4000 万 / 4 亿 = 10%
        self.kls = {"000001": kl([100000] * 5, [10.0] * 5), "000002": kl([300000] * 5, [10.0] * 5)}
        self.floats = {c: ct.FloatSeries(ct.float_estimates(k)) for c, k in self.kls.items()}

    def test_turn_equals_index_volume_over_member_float(self):
        row, why = ct.compute_day("2026-12-04", 4e7, {"000001", "000002"}, self.kls, self.floats)
        self.assertIsNone(why)
        self.assertAlmostEqual(row["turn"], 10.0, places=6)
        self.assertAlmostEqual(row["liq_share"], 4e8)
        self.assertEqual(row["vol_check"], 0.0)

    def test_member_volume_mismatch_rejected(self):
        # 本指数成交量对不上成份股合计（名单错或数据缺）：当日不写，给出原因
        row, why = ct.compute_day("2026-12-04", 5e7, {"000001", "000002"}, self.kls, self.floats)
        self.assertIsNone(row)
        self.assertIn("成交量", why)

    def test_member_without_float_rejected(self):
        row, why = ct.compute_day("2026-12-04", 4e7, {"000001", "000002", "000009"}, self.kls, self.floats)
        self.assertIsNone(row)
        self.assertIn("000009", why)


class TestParseKline(unittest.TestCase):
    def test_parse(self):
        p = tencent_payload("sz300750", [("2026-12-03", 378264, 0.89), ("2026-12-04", 485596, 1.14)])
        self.assertEqual(ct.parse_kline(p, "sz300750"), {"2026-12-03": (378264.0, 0.89), "2026-12-04": (485596.0, 1.14)})

    def test_bad_payload(self):
        with self.assertRaises(ct.FetchError):
            ct.parse_kline(b"<html>", "sz300750")
        self.assertEqual(ct.parse_kline(json.dumps({"code": 0, "data": {}}).encode(), "sz300750"), {})


class TestFetchKlines(unittest.TestCase):
    def test_concurrent_fetch_same_as_serial_and_collects_failures(self):
        rows = {c: [(d, 1000 * (i + 1), 1.0) for d in D] for i, c in enumerate(["000001", "000002", "300750", "600000"])}

        def get(url, timeout=30):
            for c, r in rows.items():
                if f"param={ct.sym_of(c)}," in url:
                    return tencent_payload(ct.sym_of(c), r)
            raise ct.FetchError("无此股票")
        codes = list(rows) + ["000009"]
        serial = ct.fetch_klines(codes, "2026-12-04", get, 10, workers=1)
        para = ct.fetch_klines(codes, "2026-12-04", get, 10, workers=4)
        self.assertEqual(serial, para)
        self.assertEqual(sorted(para[0]), sorted(rows))
        self.assertEqual(para[1], ["000009"])
        self.assertEqual(para[0]["600000"]["2026-12-04"], (4000.0, 1.0))

    def test_pages_back_until_since(self):
        # 接口每次只按截止日往前给 N 条（上限约 2000）；回补到 2016 年须按截止日分页，直到覆盖 since 或没有更早数据
        import datetime as dt
        days = [(dt.date(2016, 11, 1) + dt.timedelta(i)).isoformat() for i in range(40)]
        listed = {"300001": days, "300002": days[25:]}  # 300002 上市较晚：取到上市首日即停
        urls = []

        def get(url, timeout=30):
            urls.append(url)
            for c, ds in listed.items():
                if f"param=sz{c}," in url:
                    end, n = url.split(",")[3], int(url.split(",")[4])
                    page = [d for d in ds if d <= end][-n:]
                    return tencent_payload("sz" + c, [(d, 100, 1.0) for d in page])
            raise AssertionError(url)
        kl, failed = ct.fetch_klines(["300001", "300002"], days[-1], get, 10, since=days[5], workers=1)
        self.assertEqual(failed, [])
        self.assertEqual(min(kl["300001"]), days[0])  # 第 4 页才越过 since（每页 10 条）
        self.assertEqual(sorted(kl["300001"]), days)
        self.assertEqual(sorted(kl["300002"]), days[25:])
        self.assertEqual(sum("sz300001" in u for u in urls), 4)
        self.assertEqual(sum("sz300002" in u for u in urls), 2)


class TestUpdate(unittest.TestCase):
    """update()：取当前名单与成份股日K，重算最近几天并写 store；名单变化时新增一期。"""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = self.tmp.name
        self.code = "399006.SZ"
        ct.write_members(ct.members_path(self.dir, self.code), [("2019-12-16", ["000001", "000002"])], source="测试")
        # 本指数成交量：每天 4000 万股（= 两只成份股合计）
        self.volume = {d: 4e7 for d in D}
        self.rows = {"000001": [(d, 100000, 10.0) for d in D], "000002": [(d, 300000, 10.0) for d in D]}

    def tearDown(self):
        self.tmp.cleanup()

    def get(self, url, timeout=30):
        if "sample-detail" in url:
            rows = [{"dateStr": "2026-12-04", "seccode": c} for c in sorted(self.rows)]
            return json.dumps({"code": 200, "data": {"total": len(rows), "rows": rows}}).encode()
        for c, rows in self.rows.items():
            sym = "sz" + c
            if f"param={sym}," in url:
                return tencent_payload(sym, rows)
        if "newfqkline" in url:
            raise ct.FetchError("模拟：已调出的股票取不到日K")
        raise AssertionError(url)

    def test_writes_store_and_is_idempotent(self):
        notes = ct.update(self.code, "2026-12-04", self.get, self.volume, store_dir=self.dir, size=2)
        stored = ct.load_turn(ct.turn_path(self.dir, self.code))
        self.assertEqual([r["date"] for r in stored], D)
        self.assertAlmostEqual(stored[-1]["turn"], 10.0)
        self.assertEqual(notes, [])
        ct.update(self.code, "2026-12-04", self.get, self.volume, store_dir=self.dir, size=2)
        self.assertEqual(len(ct.load_turn(ct.turn_path(self.dir, self.code))), 5)

    def test_offline_reads_store_only(self):
        ct.update(self.code, "2026-12-04", self.get, self.volume, store_dir=self.dir, size=2)

        def boom(*a, **k):
            raise AssertionError("离线不得联网")
        out = ct.update(self.code, "2026-12-04", boom, self.volume, store_dir=self.dir, size=2, offline=True)
        self.assertEqual(out, [])

    def test_member_change_opens_new_period_and_gates_days(self):
        # 12-03 起成份股换成 000001 + 000003；国证名单已是新名单，旧日子用新名单校验不过就不写
        self.rows["000003"] = [(d, 300000, 10.0) for d in D]
        del self.rows["000002"]
        notes = ct.update(self.code, "2026-12-04", self.get, self.volume, store_dir=self.dir, size=2)
        periods = ct.load_members(ct.members_path(self.dir, self.code))
        self.assertEqual(periods[-1][1], ["000001", "000003"])
        stored = ct.load_turn(ct.turn_path(self.dir, self.code))
        self.assertTrue(stored, "新名单与成交量一致的日子照常写入")
        self.assertTrue(any("名单" in n for n in notes))

    def test_fetch_failure_keeps_store(self):
        ct.update(self.code, "2026-12-04", self.get, self.volume, store_dir=self.dir, size=2)

        def fail(url, timeout=30):
            raise ct.FetchError("网络错误")
        notes = ct.update(self.code, "2026-12-04", fail, self.volume, store_dir=self.dir, size=2)
        self.assertEqual(len(ct.load_turn(ct.turn_path(self.dir, self.code))), 5)
        self.assertTrue(any("保留已有数据" in n for n in notes))


if __name__ == "__main__":
    unittest.main()
