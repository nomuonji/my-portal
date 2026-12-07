import unittest
import numpy as np
from creative_style_benchmark import allowed, prepare, measures, score_matrix, style

def row(i,y,**kw):
    return dict(id="T-"+str(i),body="異なる文章"+str(i),verdict="pass" if y else "fail",runId="R-"+str(i),materialKey=None,sourceIds=[],**kw)

class TestBenchmark(unittest.TestCase):
    def test_no_same_material_or_source(self):
        a=row(1,1);b=row(2,0)
        self.assertTrue(allowed(a,b))
        for field,value in [("runId","R-1"),("materialKey","same"),("sourceIds",["S-1"])]:
            aa=dict(a,**{field:value});bb=dict(b,**{field:value})
            self.assertFalse(allowed(aa,bb))
    def test_duplicate_and_sort(self):
        a=row(1,1);b=dict(row(2,0),body=a["body"])
        rows=prepare(dict(schemaVersion=1,baseId="viral-post-method-discovery",rows=[row(10,1),a,row(3,0),b]))
        self.assertEqual([r["id"] for r in rows],["T-3","T-10"])
    def test_metrics_and_train_only(self):
        rows=[row(i,i<4) for i in range(8)]
        sim=np.asarray([[1.0 if a["verdict"]==b["verdict"] else 0.0 for b in rows] for a in rows])
        scored=score_matrix(rows,sim,list(range(8)),list(range(8)))
        self.assertEqual(measures(rows,scored)["auc"],1)
        self.assertEqual(measures(rows,scored)["balanced"],1)
        self.assertEqual(score_matrix(rows,sim,[0,1,2],[3,4]),[])
        self.assertAlmostEqual(np.linalg.norm(style("これは例です。")),1)

class TestStyleGraph(unittest.TestCase):
    def test_group_exclusions_and_labels(self):
        from creative_style_benchmark import style_graph
        rows=[row(1,1),row(2,0),row(3,0),row(4,1)]
        rows[1]["runId"]=rows[0]["runId"]
        graph=style_graph(rows,np.eye(4),dict(revision=1,rows=rows),0,0)
        ids={x["id"] for x in graph["nodes"][0]["neighbors"]}
        self.assertEqual(ids,{"T-3","T-4"})

class TestDirection(unittest.TestCase):
    def test_transitive_group_split_and_train_only(self):
        from creative_direction import components,fit,evaluate
        rows=[row(i,i%2==0) for i in range(8)]
        rows[0]["sourceIds"]=["a"];rows[1]["sourceIds"]=["a","b"];rows[2]["sourceIds"]=["b"]
        rows[3]["runId"]=rows[4]["runId"]
        rows[5]["runId"]=rows[6]["runId"]
        groups=components(rows,allowed)
        self.assertIn([0,1,2],groups)
        vectors=np.array([[1,0] if r["verdict"]=="pass" else [-1,0] for r in rows],dtype=float)
        trained,num=fit(rows,vectors,[3,4,5,6,7],groups,allowed)
        self.assertGreater(num,0)
        altered=vectors.copy();altered[:3]=999
        again,_=fit(rows,altered,[3,4,5,6,7],groups,allowed)
        for k in trained:
            np.testing.assert_allclose(trained[k][0],again[k][0])
        report=evaluate(rows,{"test":vectors},allowed,measures)
        self.assertEqual(report["purgedTrain"],0)
        self.assertGreater(report["results"]["test"]["leave_component_out"]["paired"]["auc"],.9)
    def test_cross_boundary_component_purged(self):
        from creative_direction import evaluate
        rows=[row(i,i%2==0) for i in range(10)]
        rows[0]["sourceIds"]=["a"];rows[9]["sourceIds"]=["a"]
        v=np.array([[1,0] if r["verdict"]=="pass" else [-1,0] for r in rows],dtype=float)
        report=evaluate(rows,{"test":v},allowed,measures)
        self.assertEqual(report["purgedTrain"],1)
        self.assertEqual(report["holdoutTrain"],6)
    def test_target_moves_along_direction(self):
        from creative_direction import exploration_target
        t=exploration_target(np.array([0.,1.]),np.array([1.,0.]),.2)
        self.assertGreater(t[0],0)
        self.assertAlmostEqual(np.linalg.norm(t),1)

    def test_similarity_reused_for_all_splits(self):
        from unittest.mock import patch
        import creative_direction as cd
        rows=[row(i,i%2==0) for i in range(12)]
        rows[0]["sourceIds"]=["a"];rows[1]["sourceIds"]=["a"]
        rng=np.random.default_rng(7)
        v=rng.normal(size=(12,5))
        v/=np.linalg.norm(v,axis=1,keepdims=True)
        groups=cd.components(rows,allowed)
        tr=list(range(2,12));te=[0,1]
        uncached=cd.score_split(rows,v,tr,te,groups,allowed)
        cached=cd.score_split(rows,v,tr,te,groups,allowed,sim=v@v.T)
        self.assertEqual(uncached,cached)
        with patch.object(cd,"similarity_matrix",wraps=cd.similarity_matrix) as build:
            report=cd.evaluate(rows,{"a":v,"b":v.copy()},allowed,measures)
            self.assertEqual(build.call_count,2)
        self.assertEqual(report["results"]["a"],report["results"]["b"])
