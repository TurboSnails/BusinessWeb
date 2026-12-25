import unittest
from replay187 import *
from execution187 import fee,sizing,Book
from verify187 import compare
from check187 import check

class Test187(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.z=json.loads((HOME/'results.json').read_text())
        cls.paths=json.loads((HOME/'execution.json').read_text())
    def test_prior_replication(self):
        for c in ['510500','512100']:
            for a,b in zip(self.z[c]['rows'][-10:],OLD[c]['years']):
                for k in ['net','double','next_open']:self.assertAlmostEqual(a[k],b[k],places=12)
    def test_holiday_extension(self):
        a=self.z['510500']['rows'][6]
        self.assertEqual((a['start'],a['last'],a['resume'],a['end']),('2020-01-20','2020-01-23','2020-02-03','2020-02-05'))
        self.assertTrue(a['net']>0 and a['mid']['cash']<0)
    def test_exdate(self):
        # Cash at entry does not belong to new buyers. Ex date at exit does.
        days=list(range(7))
        q={i:dict(o=100,c=100,div=5 if i in [0,6] else 0,vol=1) for i in days}
        x=event(q,q,days,0,'TW')
        self.assertAlmostEqual(x['base']['gross'],.05)
        self.assertAlmostEqual(x['mid']['cash'],(100*(1-.002925)+5)/100.1925-1)
        self.assertAlmostEqual(x['net'],(1+x['mid']['cash'])*.997075/1.001925-1.05)
        q[3]=None
        self.assertIsNone(event(q,q,days,0,'TW'))
    def test_cross(self):
        self.assertEqual(check(),json.loads((HOME/'check.json').read_text()))
    def test_no_overlapping_price_bars(self):
        for c,z in self.z.items():
            for a in z['rows']:
                self.assertTrue(all(abs(int(k))>6 for k in a['controls']))
                if a['nearby'] is not None:
                    self.assertAlmostEqual(a['nearby'],(a['controls']['-7']+a['controls']['7'])/2)
                self.assertLess(a['last'],a['cny'])
                self.assertGreater(a['resume'],a['cny'])
    def test_missing_calendar(self):
        with self.assertRaises(AssertionError):index(list(range(0,30)),10)
        with self.assertRaises(AssertionError):index(list(range(0,30)),31)
    def test_segments(self):
        for fund in [cn(),tw()]:
            for c,p in fund.items():
                for h in CNY:
                    days=sorted(d for d in p if d[:4]==h[:4])
                    if not days:continue
                    k=index(days,h)
                    if not all(p[d] for d in days[k:k+7]):continue
                    a=segments(p,days,k)
                    gross=event(p,p,days,k,'CN')['base']['gross']
                    self.assertAlmostEqual(math.prod(1+x for x in a)-1,gross)
    def test_post_attribution(self):
        from segments187 import attribution
        x=attribution()
        self.assertEqual(x,json.loads((HOME/'segments.json').read_text()))
        for c,z in x.items():
            self.assertAlmostEqual(z['stats']['post']['mean'],self.z[c]['stats']['segments'][2]['mean'])
            for r in z['years']:
                self.assertAlmostEqual(r['first']+r['second']+r['third'],r['post'])

    def test_twse_primary(self):
        q=tw()
        self.assertEqual(q['0050'].keys(),q['0051'].keys())
        self.assertIsNone(q['0051']['2018-03-31'])
        s=self.z['0051']
        self.assertEqual(len(s['rows']),17)
        self.assertEqual(s['skipped'],[])
        self.assertEqual([r['base']['div'] for r in s['rows'] if r['base']['div']],[2.9,2.6])
        self.assertGreater(s['stats']['price_only']['mean'],0)
        self.assertLess(s['stats']['net']['mean'],0)
        self.assertFalse(s['stats']['watch'])
        self.assertEqual(s['rows'][0]['start'],'2010-02-06')
        self.assertEqual(s['rows'][6]['start'],'2016-01-30')
    def test_lot(self):
        for px in [1245,3567,11110]:
            for n in [1,4,100]:
                for bp in [10,20]:
                    x=10*px*n
                    self.assertEqual(sizing(x+fee(x,bp),px,bp),n)
                    self.assertEqual(sizing(x+fee(x,bp)-1,px,bp),n-1)
    def test_unpaid(self):
        b=Book('B',4,300)
        b.accrue(1,{'B':{1:(23,5)}})
        self.assertEqual(b.due,{5:920})
        self.assertEqual(b.cash,300)
        b.code=''
        self.assertEqual(b.nav({},1,1),1220)
    def test_replay_decimal(self):
        self.assertEqual(compare(),json.loads((HOME/'attribution.json').read_text()))
    def test_no_same_session_purchase(self):
        for k,z in self.paths.items():
            orders=z['orders']
            self.assertEqual(len(orders),len(set(x['day'] for x in orders)))
            if k.endswith('_active'):
                self.assertEqual([x['side'] for x in orders],['sell','buy','sell','buy']*len(z['episodes']))
                self.assertEqual(len(z['episodes']),self.z[k[:6]]['stats']['net']['n'])
    def test_attribution(self):
        a=json.loads((HOME/'attribution.json').read_text())
        for k,v in a.items():
            peer=k.replace('active','passive')
            self.assertAlmostEqual(math.exp((v['window']+v['outside'])*v['years']),self.paths[k]['nav']/self.paths[peer]['nav'])
if __name__=='__main__':unittest.main()
