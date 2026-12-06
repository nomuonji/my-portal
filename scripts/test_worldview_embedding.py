import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from types import SimpleNamespace
import numpy as np
import worldview_embedding as w

def fixture(text="a"*721):
    return {"revision":1,"records":[
        {"id":"e","kind":"evidence","data":{"evidenceKind":"explicit","statement":text}},
        
    ]}

class EmbeddingTests(unittest.TestCase):
    def test_full_records_and_provenance(self):
        doc=fixture()
        doc["records"] += [{"id":"h","kind":"hypothesis","data":{"statement":"possible"}},{"id":"p","kind":"evidence","data":{"evidenceKind":"public_case","statement":"reference"}},{"id":"a","kind":"axis","data":{"label":"synthetic axis"}},{"id":"o","kind":"observation","data":{"axisId":"a","valueState":"unknown","value":None}}]
        rows=w.chunks(doc)
        self.assertEqual({r["recordId"] for r in rows},{"e","h","p","a","o"})
        self.assertEqual({r["provenance"] for r in rows},{"owner-evidence","hypothesis","reference","model-record"})
        e=[r for r in rows if r["recordId"]=="e"]
        self.assertEqual(e[0]["text"][-60:],e[1]["text"][:60])
        self.assertIn("関連概念: synthetic axis",next(r["text"] for r in rows if r["recordId"]=="o"))
        self.assertIn("value: null",next(r["text"] for r in rows if r["recordId"]=="o"))
        with self.assertRaises(ValueError): w.chunks({"records":[]})
        with self.assertRaises(ValueError): w.prepared_chunks({**doc,"preparedChunks":e})
    def test_scores_and_invalid_vectors(self):
        q=np.array([[1,0],[0,1]],dtype=np.float32)
        d=np.array([[0,1],[1,0],[-1,0]],dtype=np.float32)
        self.assertEqual(w.scores(q,d,[1,0])["recall_at_1"],1)
        self.assertLess(w.scores(q,d,[2,0])["mrr"],1)
        for v in ([[float("nan"),0]],[[0,0]],[[1,0,0]]):
            with self.assertRaises(ValueError): w.check_vectors(v,1,2)
    def test_private_ci_fails_closed_before_read(self):
        with patch.dict(os.environ,{"GITHUB_ACTIONS":"true"}):
            with self.assertRaises(SystemExit): w.run_private(SimpleNamespace(input="nonexistent",output="nonexistent",model="e5"))
    def test_incremental_reuse_and_no_text_output(self):
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)
            src=path/"in.json"; out=path/"out.json"
            src.write_text(json.dumps(fixture("invented source text")),encoding="utf-8")
            args=SimpleNamespace(input=str(src),output=str(out),model="e5")
            vec=np.zeros((1,384),dtype=np.float32);vec[0,0]=1
            with patch.dict(os.environ,{"GITHUB_ACTIONS":""}),patch.object(w,"encoder",return_value=lambda x,y:vec) as model:
                w.run_private(args);w.run_private(args)
                self.assertEqual(model.call_count,1)
            result=json.loads(out.read_text())
            self.assertNotIn("text",result["rows"][0])
            self.assertEqual(result["embedding"]["dimension"],384)
            self.assertEqual(result["sourceRevision"],1)
            (path/".git").mkdir()
            with patch.dict(os.environ,{"GITHUB_ACTIONS":""}):
                with self.assertRaises(ValueError):w.run_private(args)

    def test_map_and_search_index_reject_stale_source_and_escape_html(self):
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)
            src=path/"in.json"; out=path/"out.json"; report=path/"map.html"
            malicious="invented </script><script>alert(1)</script> example"
            src.write_text(json.dumps(fixture(malicious)),encoding="utf-8")
            args=SimpleNamespace(input=str(src),output=str(out),model="e5")
            vec=np.zeros((1,384),dtype=np.float32);vec[0,0]=1
            with patch.dict(os.environ,{"GITHUB_ACTIONS":""}),patch.object(w,"encoder",return_value=lambda x,y:vec):
                w.run_private(args)
                w.run_view(SimpleNamespace(input=str(src),index=str(out),output=str(report)))
            rendered=report.read_text()
            self.assertNotIn(malicious,rendered)
            self.assertIn(r"\u003c/script\u003e",rendered)
            self.assertIn("connect-src 'none'",rendered)
            self.assertIn("intfloat/multilingual-e5-small",rendered)
            self.assertIn(malicious,w.validated_rows(src,out)[1][0]["text"])
            src.write_text(json.dumps(fixture("changed source")),encoding="utf-8")
            with self.assertRaises(ValueError): w.validated_rows(src,out)

    def test_actions_stream_requires_main_and_excludes_source_text(self):
        import io
        from contextlib import redirect_stdout
        import base64
        with patch.dict(os.environ,{"GITHUB_ACTIONS":"true","GITHUB_REPOSITORY":"nomuonji/my-portal","GITHUB_REF":"refs/pull/1/merge","GITHUB_EVENT_NAME":"pull_request"}):
            with self.assertRaises(SystemExit): w.run_actions()
        vec=np.zeros((1,768),dtype=np.float32);vec[0,0]=1
        env={"GITHUB_ACTIONS":"true","GITHUB_REPOSITORY":"nomuonji/my-portal","GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch"}
        output=io.StringIO()
        with patch.dict(os.environ,env),patch("sys.stdin",io.StringIO(json.dumps({"source":fixture("invented private source")}))),patch.object(w,"encoder",return_value=lambda x,y:np.repeat(vec,len(x),axis=0)),redirect_stdout(output):
            w.run_actions()
        raw=output.getvalue()
        self.assertNotIn("invented private source",raw)
        result=json.loads(raw)
        self.assertEqual(result["embedding"]["dimension"],768)
        self.assertEqual(len(base64.b64decode(result["rows"][0]["vector"])),3072)
        self.assertEqual(result["rows"][0]["x"],0)

if __name__=="__main__":
    unittest.main()
