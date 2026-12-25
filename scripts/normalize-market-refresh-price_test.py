"""价格一份为准（审计 3.5）：行情快照只放收盘价，收盘前取到的报价记在 live，不覆盖收盘价。

python3 -m unittest scripts/normalize-market-refresh-price_test.py
"""
import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    'normalize_market_refresh', Path(__file__).with_name('normalize-market-refresh.py'))
normalize = importlib.util.module_from_spec(spec)
spec.loader.exec_module(normalize)


def quote(price, market_time, checked_at):
    return {'price': price, 'currency': 'CNY', 'marketTime': market_time, 'date': market_time[:10], 'checkedAt': checked_at,
            'provider': '腾讯延迟行情', 'source': 'research/data-refresh-2026-11-30/tencent-quotes.json', 'session': '供应商最后报价，非交易所认证收盘'}


class IntradayTest(unittest.TestCase):
    def test_close_rules_per_market(self):
        # A 股：北京 15:00 收盘；14:30 取到的是盘中价，15:20 取到的是收盘价
        self.assertTrue(normalize.is_intraday('600519.SS', quote(1, '2026-11-30T14:29:00+08:00', '2026-11-30T06:30:00Z')))
        self.assertFalse(normalize.is_intraday('600519.SS', quote(1, '2026-11-30T15:00:02+08:00', '2026-11-30T07:20:00Z')))
        # 港股：16:10 收市竞价结束前算盘中
        self.assertTrue(normalize.is_intraday('0700.HK', quote(1, '2026-11-30T16:05:00+08:00', '2026-11-30T08:06:00Z')))
        self.assertFalse(normalize.is_intraday('0700.HK', quote(1, '2026-11-30T16:08:00+08:00', '2026-11-30T09:00:00Z')))
        # 美股：周五（感恩节次日半日市 13:00 收盘）的报价，周六取到 → 收盘价
        self.assertFalse(normalize.is_intraday('MSFT', quote(1, '2026-11-27T13:00:01-05:00', '2026-11-28T18:13:38.263361+00:00')))
        # 美股盘中：纽约 11:00 取数
        self.assertTrue(normalize.is_intraday('MSFT', quote(1, '2026-11-30T10:59:00-05:00', '2026-11-30T16:00:00.000Z')))
        # 时间读不出：沿用原逻辑当收盘价
        self.assertFalse(normalize.is_intraday('MSFT', quote(1, 'bad', '2026-11-30T16:00:00Z')))

    def test_snapshot_keeps_previous_close_and_stores_live(self):
        quotes = {
            '600519.SS': quote(1480.0, '2026-11-30T14:29:00+08:00', '2026-11-30T06:30:00Z'),
            '000001.SZ': quote(11.2, '2026-11-27T15:00:02+08:00', '2026-11-28T18:13:42Z'),
            '300750.SZ': quote(250.0, '2026-11-30T10:00:00+08:00', '2026-11-30T02:01:00Z'),
        }
        live = normalize.split_intraday(quotes)
        self.assertEqual(sorted(quotes), ['000001.SZ'])
        self.assertEqual(sorted(live), ['300750.SZ', '600519.SS'])
        previous = {'price': 1472.36, 'date': '2026-11-27', 'marketTime': '2026-11-27T16:14:54+08:00', 'live': {'price': 1}}
        record = normalize.snapshot_record('600519.SS', quotes, live, previous)
        self.assertEqual((record['price'], record['date']), (1472.36, '2026-11-27'))
        self.assertEqual((record['live']['price'], record['live']['at']), (1480.0, '2026-11-30T14:29:00+08:00'))
        # 只有盘中价、没有上一版收盘价：不进快照（不把盘中价当收盘价）
        self.assertIsNone(normalize.snapshot_record('300750.SZ', quotes, live, None))
        # 收盘价照常，不带 live
        self.assertNotIn('live', normalize.snapshot_record('000001.SZ', quotes, live, previous))


class TrustedPeTest(unittest.TestCase):
    def test_drops_vendor_pe_that_disagrees_with_filings(self):
        # 富途 2026-12-24：雅虎写 26.6 倍，按财报每份赚 10.09 美元只有 9.1 倍
        self.assertIsNone(normalize.trusted_pe(91.78, 26.6, 10.09))
        self.assertEqual(normalize.trusted_pe(100, 21, 5), 21)
        # 没有自己的数、或雅虎没给，照旧
        self.assertEqual(normalize.trusted_pe(100, 300, None), 300)
        self.assertIsNone(normalize.trusted_pe(100, None, 5))


if __name__ == '__main__':
    unittest.main()
