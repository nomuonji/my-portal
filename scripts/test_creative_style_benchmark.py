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
