"""Offline checks of the frozen sources, orders, returns and matched patterns."""
import unittest,csv,json,gzip,hashlib,statistics as st
from collections import defaultdict,Counter
from parse185 import HERE,check,included,chosen,records
from attribution185 import calculate,load

def artifact(name):
    return json.loads((HERE/(name+'.json')).read_text())

class Check(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.e=load('events')
        cls.r=artifact('results')['tests']

    def test_gate(self):
        ok=lambda title: included(dict(title=title,code='000001'))
        self.assertTrue(ok('关于首次以集中竞价交易方式回购股份的公告'))
        for s in ['首次出售已回购股份','首次回购境外B股','首次授予股票的回购注销','首次回购股份的公告（已取消）']:
            self.assertFalse(ok(s))

    def test_sources(self):
        blocks=json.loads(gzip.decompress((HERE/'titles.json.gz').read_bytes()))
        raw=[r for b in blocks for r in b['rows']]
        self.assertEqual(len(raw),2744)
        self.assertEqual(len({r['id'] for r in raw}),2744)
        self.assertEqual(len(records()),1617)
        self.assertEqual({k for k in records() if chosen(k)},{r['id'] for r in artifact('checks')})

    def test_units(self):
        t='2021年1月5日,首次回购股份2.5万股,总股本数12,500,000股,最高成交价为12.5元,最低成交价为12元,支付30.5万元'
        self.assertEqual(check(t,'2021-01-06'),{('2021-01-05',25000,305000,12,12.5)})
        self.assertFalse(check(t,'2021-01-04'))
        self.assertFalse(check(t.replace('30.5万元','50万元'),'2021-01-06'))

    def test_audit(self):
        with (HERE/'audit.csv').open() as f:a=list(csv.DictReader(f))
        self.assertEqual(len(a),204)
        premiums=[]
        for r in a:
            price=float(r['amount'])/float(r['qty'])
            self.assertTrue(float(r['low'])*.995<=price<=float(r['high'])*1.005)
            self.assertTrue(float(r['low'])>=float(r['low_day'])-.005 and float(r['high'])<=float(r['high_day'])+.005)
            self.assertTrue(float(r['qty'])<=float(r['volume'])+1)
            self.assertTrue(r['trade']<=r['notice']<r['buy'])
            premiums.append(float(r['open_buy'])/price-1)
        self.assertAlmostEqual(st.median(premiums),artifact('direction')['premium'])

    def test_timeline(self):
        self.assertEqual(len(self.e),1216)
        self.assertEqual(len({(r['code'],r['buy']) for r in self.e}),len(self.e))
        for r in self.e:
            self.assertTrue(r['day']<=r['date']<r['buy']<'2023-10-01')
            self.assertEqual(r['D']=='True',float(r['ret20'])<=-.10)
            self.assertEqual(r['Q']=='True',float(r['relative'])<=0 and float(r['amount_ratio'])<=1)
            self.assertEqual(r['U']=='True',float(r['relative'])>0 and float(r['amount_ratio'])>=1.5)

    def test_means(self):
        self.assertEqual(calculate(),artifact('attribution'))
        for k,a in self.r.items():
            e=[r for r in self.e if r[k]=='True']
            for name in ['style','industry','tape']:
                d=defaultdict(list)
                for r in e:d[r['day']].append(float(r[name]))
                self.assertAlmostEqual(st.mean(st.mean(x) for x in d.values()),a[name]['mean'])
            self.assertFalse(a['watch'])
            self.assertEqual(a['holm'],1)

    def test_orders(self):
        orders=load('orders')
        curves=load('curves')
        for k,result in self.r.items():
            z=[r for r in orders if r['rule']==k]
            y=[r for r in curves if r['rule']==k]
            a=result['account']
            nav=[float(r['nav']) for r in y]
            self.assertEqual(len(z),a['counts']['buys'])
            self.assertAlmostEqual(nav[-1],a['nav'])
            self.assertAlmostEqual(1e6+sum(float(r['pnl']) for r in z),a['nav'])
            self.assertTrue(all(r['buy']<r['sell']<'2023-10-01' and float(r['raw_open'])<=float(r['budgeted_limit']) for r in z))
            self.assertAlmostEqual(min(v/max(nav[:i+1])-1 for i,v in enumerate(nav)),a['maxdd'])

    def test_patterns(self):
        with (HERE/'patterns.csv').open() as f:records=list(csv.DictReader(f))
        for step in ('-1','0'):
            a=[r for r in records if r['step']==step]
            for k in ('0','2'):
                d=defaultdict(list)
                for r in a:
                    self.assertGreaterEqual(int(r['n']),5)
                    self.assertEqual(r['day']==r['trade'],step=='0')
                    d[r['day']].append(int(r['P'+k])-float(r['ctrl'+k]))
                self.assertAlmostEqual(st.mean(st.mean(x) for x in d.values()),artifact('direction')[step]['P'+k]['diff'])

    def test_common_dates(self):
        d=defaultdict(lambda:defaultdict(list))
        for x in self.e:d[x['day']][x['V']].append(float(x['net']))
        diff=[st.mean(y['True'])-st.mean(y['False']) for y in d.values() if len(y)==2]
        self.assertEqual(len(diff),72)
        self.assertAlmostEqual(st.mean(diff),artifact('within')['diff'])
if __name__=='__main__':unittest.main()
