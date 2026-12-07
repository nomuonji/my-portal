"""Collect paired public Gumroad unit-counter observations, not verified sales."""
import argparse,csv,hashlib,io,json,os,tempfile
from pathlib import Path
from urllib.request import urlopen
from collections import Counter
SOURCE="https://raw.githubusercontent.com/sujeito-operator/gumroad-market-data/main/data/"
FILES={"gumroad-sales.csv":"66099c2cb26f1e3bba1abc3bc50df2a44a35df4a","gumroad-sales-rescan-2026-08-26.csv":"69716010b64a7a225ef1779252224c46965d9718"}
MODEL="intfloat/multilingual-e5-small"
REV="614241f622f53c4eeff9890bdc4f31cfecc418b3"
REPO="nomuonji/information-pool"
PREFIX="market-signals/gumroad-counter-delta-20260826-v1"
def blob_sha(b):
    return hashlib.sha1(("blob %d\0"%len(b)).encode()+b).hexdigest()
def fetch(name):
    # Git blob endpoint addresses the exact immutable source.
    import base64
    url="https://api.github.com/repos/sujeito-operator/gumroad-market-data/git/blobs/"+FILES[name]
    with urlopen(url,timeout=45) as f:
        raw=f.read(2_000_001)
    if len(raw)>2_000_000:raise ValueError("source too large")
    b=base64.b64decode(json.loads(raw)["content"])
    if blob_sha(b)!=FILES[name]:raise ValueError("source revision mismatch")
    return list(csv.DictReader(io.StringIO(b.decode("utf-8-sig"))))
def join(a,b):
    m={x["url"]:x for x in a}
    if len(m)!=len(a) or len({x["url"] for x in b})!=len(b):raise ValueError("duplicate URL")
    rows=[]
    for x in b:
        y=m.get(x["url"])
        if x["status"]!="disclosed" or not y or not y["sales_count"]:continue
        before,after=int(y["sales_count"]),int(x["sales_count"])
        def number(s):return float(s) if s else None
        rows.append(dict(id="gumroad:"+y["permalink"],url=x["url"],title=y["title"].strip(),category=y["top_category"],units_before=before,units_after=after,delta=after-before,ratings_before=number(y["ratings_count"]),ratings_after=number(x["ratings_count"]),price_before_usd=number(y["price_usd"]),price_after=number(x["price"]),currency=x["currency"],pay_what_you_want=x["is_pwyw"],classification="market_signal_only",approved_goldmine=False))
    if len({r["id"] for r in rows})!=len(rows):raise ValueError("duplicate id")
    return rows
def positive_fixed_usd(r):
    return r["delta"]>0 and r["currency"]=="usd" and (r["price_after"] or 0)>0 and r["pay_what_you_want"]=="no"
def tests():
    a=[dict(url="https://example.com/a",permalink="a",title="Example",top_category="education",sales_count="10",ratings_count="0",price_usd="20")]
    b=[dict(url=a[0]["url"],status="disclosed",sales_count="13",ratings_count="0",price="20",currency="usd",is_pwyw="no")]
    assert join(a,b)[0]["delta"]==3 and positive_fixed_usd(join(a,b)[0])
    assert join(a,[{**b[0],"status":"hidden"}])==[]
    assert not positive_fixed_usd(join(a,[{**b[0],"is_pwyw":"yes"}])[0])
    assert join(a,[{**b[0],"sales_count":"8"}])[0]["delta"]==-2
    try:join(a+a,b)
    except ValueError:pass
    else:raise AssertionError("duplicate accepted")
def collect(out):
    a,b=[fetch(x) for x in FILES];rows=join(a,b)
    count=Counter("positive" if r["delta"]>0 else "negative" if r["delta"]<0 else "unchanged" for r in rows)
    paid=sum(positive_fixed_usd(r) for r in rows)
    if (len(a),len(b),len(rows),count["positive"],count["negative"],count["unchanged"],paid)!=(1359,229,226,156,10,60,65):raise ValueError("source reconciliation failed")
    import numpy as np,pyarrow as pa,pyarrow.parquet as pq
    from sentence_transformers import SentenceTransformer
    model=SentenceTransformer(MODEL,revision=REV,device="cpu")
    docs=["passage: "+r["title"]+" | "+r["category"] for r in rows]
    v=model.encode(docs,normalize_embeddings=True,show_progress_bar=False)
    if v.shape!=(226,384) or not np.isfinite(v).all() or not np.allclose(np.linalg.norm(v,axis=1),1,atol=1e-4):raise ValueError("invalid embedding")
    q=model.encode("query: "+rows[0]["title"],normalize_embeddings=True)
    if 0 not in np.argsort(-(v@q))[:5]:raise ValueError("retrieval sanity failed")
    (out/"observations.jsonl").write_text("".join(json.dumps(r,ensure_ascii=False)+"\n" for r in rows),encoding="utf-8")
    pq.write_table(pa.table({"id":[r["id"] for r in rows],"embedding":pa.array(v.tolist(),type=pa.list_(pa.float32(),384))}),out/"vectors.parquet")
    receipt=dict(source_repo="https://github.com/sujeito-operator/gumroad-market-data",source_doi="https://doi.org/10.5281/zenodo.21830103",source_git_blobs=FILES,attribution="Sujeito Operator (2026), What Actually Sells on Gumroad, CC BY 4.0; joined and normalized.",period=["2026-08-08","2026-08-26"],source_rows=[len(a),len(b)],retained=len(rows),counts=dict(count),positive_fixed_usd=paid,vector_rows=len(v),embedding_model=MODEL,model_revision=REV,dimension=384,retrieval_check="pass",approved_goldmines=0,limitations="Public counters, not verified payments, unique buyers or profit. Asking prices are not transaction prices. Opt-in, nonrandom and 3D-heavy sample; negative deltas may reflect refunds or resets. No current demand, rights or personal edge verified.")
    (out/"receipt.json").write_text(json.dumps(receipt,ensure_ascii=False,indent=2)+"\n")
    print(json.dumps({"rows":len(rows),"counts":dict(count),"positive_fixed_usd":paid,"vector_rows":len(v)}))
def upload(out):
    from huggingface_hub import HfApi,hf_hub_download
    token=os.environ["HF_TOKEN"];api=HfApi(token=token);info=api.repo_info(REPO,repo_type="dataset")
    if not info.private:raise ValueError("private destination required")
    if any(x.startswith(PREFIX+"/") for x in api.list_repo_files(REPO,repo_type="dataset",revision=info.sha)):raise ValueError("snapshot exists; no overwrite")
    commit=api.upload_folder(repo_id=REPO,repo_type="dataset",folder_path=out,path_in_repo=PREFIX,parent_commit=info.sha,commit_message="Add paired Gumroad public counter observations").oid
    for p in out.iterdir():
        if Path(hf_hub_download(REPO,PREFIX+"/"+p.name,repo_type="dataset",revision=commit,token=token)).read_bytes()!=p.read_bytes():raise ValueError("readback mismatch")
    print("verified private upload",commit)
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--test",action="store_true");p.add_argument("--upload",action="store_true");a=p.parse_args();tests()
    if not a.test:
        with tempfile.TemporaryDirectory() as t:
            out=Path(t);collect(out)
            if a.upload:upload(out)
