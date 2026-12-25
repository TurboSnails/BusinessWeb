"""Offline checks against the frozen release. No credentials or fresh prices required."""
import unittest
from audit183 import HERE,BASE,nearest,np,pd,json
from match183 import classify,build,sample,match

class Check(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.x=pd.read_csv(HERE/'events.csv',dtype={'code':str})
        cls.p=pd.read_csv(HERE/'pairs.csv.gz',dtype={'code':str})
        cls.o=pd.read_csv(HERE/'orders.csv',dtype={'code':str})
        cls.r=json.loads((HERE/'results.json').read_text())

    def test_boundary(self):
        row=dict(day='2011-04-08',announce_date='2011-04-08',buy='2011-04-11')
        for raw,want in [(None,'missing'),('2011-04-08 00:00:00','suspect'),
                         ('2011-04-08 09:14:59:000','early'),('2011-04-08 09:15:00','between'),
                         ('2011-04-11 09:15:00','late')]:
            self.assertEqual(classify(raw,row),want)

    def test_documents(self):
        row=dict(report_period='2016-12-31')
        full=[[],'a','','','2016年年度报告',['年度报告全文']]
        self.assertEqual(match(row,[full,full])['record'],'ambiguous')
        for title in ['2016年年度报告摘要','2016年年度报告（已取消）','2016年年度报告英文','2017年年度报告']:
            self.assertEqual(match(row,[full[:4]+[title,full[5]]])['record'],'absent')

    def test_archive(self):
        rows=build()
        self.assertEqual(len(rows),1063)
        self.assertEqual([r['record'] for r in rows],self.x.record.tolist())
        self.assertEqual([r['article'] for r in rows],self.x.article.fillna('').tolist())
        self.assertEqual(self.r['records'],self.x.record.value_counts().to_dict())
        self.assertTrue((self.x.exit<'2023-11-01').all())

    def test_nearest(self):
        y=np.zeros((7,4))
        y[1,1]=.02
        y[0,2]=.05
        ix=nearest(np.zeros(4),y,np.array([9,10,7,1,2,4,3]))
        self.assertEqual(list(ix),[3,4,6,5,2])
        self.assertEqual(len(nearest(np.zeros(4),y[:0],np.array([]))),0)

    def test_controls(self):
        p=self.p
        a,b=p[p.signal],p[~p.signal]
        self.assertTrue(set(zip(a.t,a.j)).isdisjoint(zip(b.t,b.j)))
        self.assertTrue((p.gap>=.02-1e-12).all() and (p.intra>=0).all())
        self.assertFalse(p.duplicated(['key','j']).any())
        self.assertTrue((self.x.t.to_numpy()[p.key]==p.t).all())
        self.assertEqual(len(a),1063)
        self.assertTrue((self.x.n==b.groupby('key').size().reindex(self.x.index,fill_value=0)).all())
        self.assertLessEqual(self.x.n.max(),5)

    def test_difference(self):
        d={}
        for k,z in self.p.groupby('key'):
            if len(z)>1:
                self.assertEqual(z.signal.sum(),1)
                diff=z.loc[z.signal,'net0'].item()-z.loc[~z.signal,'net0'].mean()
                d.setdefault(self.x.day[k],[]).append(diff)
        self.assertEqual(len(d),433)
        self.assertAlmostEqual(np.mean([np.mean(y) for y in d.values()]),self.r['matched']['diff_net0']['mean'])
        self.assertTrue((self.p.loc[self.p.status0==1,'net0']==0).all())

    def test_account(self):
        a=json.loads((BASE/'account.json').read_text())['delay0_slip1']
        self.assertAlmostEqual(a['net_profit'],self.o.pnl.sum())
        self.assertAlmostEqual(a['top10_profit'],self.o.pnl.nlargest(10).sum())
        self.assertTrue((self.o.qty%100==0).all() and (self.o.raw_open<=self.o.limit).all())
        y=self.o.dropna(subset=['first'])
        np.testing.assert_allclose(y['first']+y.rest,y.gross,atol=1e-7)
        self.assertEqual(self.o.key.nunique(),847)

    def test_pdf(self):
        docs=json.loads((HERE/'pdf_checks.json').read_text())
        self.assertEqual([d['article'] for d in docs[:28]],[r['article'] for r in sample(build())])
        self.assertEqual(set(d['article'] for d in docs[28:]),set(self.x.loc[self.o.nlargest(10,'pnl').key,'article']))
        self.assertEqual([d['code'] for d in docs if not d['exact']],['300337'])
        self.assertTrue(all(len(d['sha256'])==64 and d['page']>0 for d in docs))

    def test_changes(self):
        z=json.loads((HERE/'correction.json').read_text())
        self.assertNotEqual(z['db'],z['original'])
        for r in z.values():
            self.assertEqual([q for q,t in r.items() if t['score']>1],['2016-12-31'])

if __name__=='__main__':unittest.main()
