#!/usr/bin/env python3
"""Append curated individual observations; query pinned private HF vectors."""
import argparse
import hashlib
import json
import os
import re
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

REPO = "nomuonji/information-pool"
PREFIX = "goldmine/solo-v2"
MODEL = "intfloat/multilingual-e5-small"
REV = "614241f622f53c4eeff9890bdc4f31cfecc418b3"
SEEDS = Path(__file__).with_name("solo-goldmine-v2-sources.json")
FILES = ("observations.jsonl", "vectors.parquet", "receipt.json")
CHECKS = [
    ("3D解剖モデル Gumroad BOOTH", "solo2:kabe-anatomy"),
    ("教育 学習塾 自作ツール 年間収益", "solo2:education-tool"),
    ("楽天 アフィリエイト クリック 低転換", "solo2:affiliate-272"),
    ("ピクセルアート RPG ゲーム素材 itch.io", "solo2:itch-pixel"),
]
def canonical(url):
    p = urlsplit(url)
    return (p.hostname or "").lower().removeprefix("www.") + p.path.rstrip("/").removesuffix(".amp")

def validate(rows):
    if not rows or len({r["id"] for r in rows}) != len(rows):
        raise ValueError("empty or duplicate IDs")
    if any(r["eligibility"] != "research_only" or not r["source_url"].startswith("https://") or
           not r["period"] or not r["evidence_grade"] or r["amount"] is None for r in rows):
        raise ValueError("missing evidence or accidental approval")

def read_rows(p):
    rows = [json.loads(line) for line in p.read_text(encoding="utf-8").splitlines() if line]
    validate(rows)
    return rows

def encoder():
    from sentence_transformers import SentenceTransformer
    return SentenceTransformer(MODEL, revision=REV, device="cpu")

def document(r):
    keys = ("business", "model", "channel", "customer_need", "summary", "asset_hypothesis", "limitations")
    return "passage: " + " | ".join(str(r.get(k, "")) for k in keys)

def check_matrix(v, n):
    import numpy as np
    if v.shape != (n,384) or not np.isfinite(v).all() or not np.allclose(np.linalg.norm(v,axis=1),1,atol=1e-4):
        raise ValueError("bad vector space or shape")

def rank(rows, v, query, model, k=5, lane=None):
    import numpy as np
    check_matrix(v,len(rows))
    if not query.strip() or not 1 <= k <= 100:
        raise ValueError("invalid query or k")
    q = model.encode("query: " + query,normalize_embeddings=True)
    scores = v @ q
    eligible = [i for i,r in enumerate(rows) if not lane or r["lane"]==lane]
    return [{"score":float(scores[i]),**rows[i]} for i in sorted(eligible,key=lambda i:(-scores[i],rows[i]["id"]))[:k]]

def validate_retrieval(rows,v,model):
    checks = []
    for query, expected in CHECKS:
        found = rank(rows,v,query,model,k=5)
        if expected not in {r["id"] for r in found}:
            raise ValueError("expected evidence missing: " + expected)
        checks.append({"expected":expected,"rank":next(i+1 for i,r in enumerate(found) if r["id"]==expected)})
    return checks

def build(out, model):
    import pyarrow as pa
    import pyarrow.parquet as pq
    rows = json.loads(SEEDS.read_text(encoding="utf-8"))
    validate(rows)
    if len({canonical(r["source_url"]) for r in rows}) != len(rows):
        raise ValueError("duplicate source URL")
    if not any(r["outcome"]=="negative" for r in rows):
        raise ValueError("missing negative controls")
    v = model.encode([document(r) for r in rows],normalize_embeddings=True,show_progress_bar=False)
    check_matrix(v,len(rows))
    checks = validate_retrieval(rows,v,model)
    (out/"observations.jsonl").write_text("".join(json.dumps(r,ensure_ascii=False)+"\n" for r in rows),encoding="utf-8")
    pq.write_table(pa.table({"id":[r["id"] for r in rows],"embedding":pa.array(v.tolist(),type=pa.list_(pa.float32(),384))}),out/"vectors.parquet")
    receipt = {"schema_version":2,"batch":PREFIX,"retained":len(rows),"vector_rows":len(rows),
               "embedding_model":MODEL,"model_revision":REV,"dimension":384,
               "source_read_counts":{grade:sum(r["source_read"]==grade for r in rows) for grade in sorted({r["source_read"] for r in rows})},
               "negative_controls":sum(r["outcome"]=="negative" for r in rows),
               "retrieval_checks":checks,"verified_personal_profit":0,
               "source_policy":"factual public self-reports, full-page or search excerpt explicitly labeled; no independent profit verification"}
    (out/"receipt.json").write_text(json.dumps(receipt,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(json.dumps({"built":len(rows),"checks":checks},ensure_ascii=False))
    return rows,v

def get_api():
    from huggingface_hub import HfApi
    token = os.getenv("HF_TOKEN")
    if not token:
        raise RuntimeError("HF_TOKEN required")
    api = HfApi(token=token)
    info = api.repo_info(REPO,repo_type="dataset")
    if not info.private:
        raise RuntimeError("destination is not private")
    return api,token,info.sha

def download(token,rev,prefix,name):
    from huggingface_hub import hf_hub_download
    return Path(hf_hub_download(repo_id=REPO,repo_type="dataset",filename=f"{prefix}/{name}",revision=rev,token=token))

def read_pool(api,token,rev,exclude=()):
    import numpy as np
    import pyarrow.parquet as pq
    paths = set(api.list_repo_files(REPO,repo_type="dataset",revision=rev))
    prefixes = sorted({p.rsplit("/",1)[0] for p in paths if re.fullmatch(r"goldmine/solo-v\d+/receipt\.json",p)})
    rows, arrays = [],[]
    for prefix in prefixes:
        if prefix in exclude:
            continue
        if not {prefix+"/"+name for name in FILES} <= paths:
            raise ValueError("incomplete stored batch")
        receipt = json.loads(download(token,rev,prefix,"receipt.json").read_text(encoding="utf-8"))
        if (receipt.get("embedding_model"),receipt.get("model_revision"),receipt.get("dimension")) != (MODEL,REV,384):
            raise ValueError("incompatible vector space")
        rr = read_rows(download(token,rev,prefix,"observations.jsonl"))
        pp = pq.read_table(download(token,rev,prefix,"vectors.parquet")).to_pydict()
        if [r["id"] for r in rr] != pp["id"] or len(rr)!=receipt["vector_rows"]:
            raise ValueError("stored ID mapping mismatch")
        v = np.asarray(pp["embedding"],dtype=np.float32)
        check_matrix(v,len(rr))
        rows.extend(rr); arrays.append(v)
    validate(rows)
    return rows,np.concatenate(arrays,axis=0)

def upload(out,model,newrows):
    api,token,base = get_api()
    old, _ = read_pool(api,token,base,exclude=(PREFIX,))
    if {r["id"] for r in old} & {r["id"] for r in newrows} or {canonical(r["source_url"]) for r in old} & {canonical(r["source_url"]) for r in newrows}:
        raise ValueError("new batch overlaps earlier evidence")
    existing = set(api.list_repo_files(REPO,repo_type="dataset",revision=base))
    if any(p.startswith(PREFIX+"/") for p in existing):
        if not all(hashlib.sha256(download(token,base,PREFIX,name).read_bytes()).digest()==hashlib.sha256((out/name).read_bytes()).digest() for name in FILES):
            raise ValueError("immutable batch already exists with different contents")
        commit = base
    else:
        commit = api.upload_folder(repo_id=REPO,repo_type="dataset",folder_path=out,path_in_repo=PREFIX,parent_commit=base,commit_message="Append curated individual-market evidence batch 2").oid
    for name in FILES:
        if hashlib.sha256(download(token,commit,PREFIX,name).read_bytes()).digest()!=hashlib.sha256((out/name).read_bytes()).digest():
            raise ValueError("readback content mismatch")
    rows,v = read_pool(api,token,commit)
    checks = validate_retrieval(rows,v,model)
    print(json.dumps({"saved":True,"commit":commit,"total_observations":len(rows),"total_vectors":len(v),"checks":checks},ensure_ascii=False))

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--upload",action="store_true")
    p.add_argument("--query")
    p.add_argument("--k",type=int,default=5)
    p.add_argument("--lane")
    p.add_argument("--result-file",type=Path)
    a = p.parse_args()
    m = encoder()
    if a.query:
        api,token,rev = get_api()
        rows,v = read_pool(api,token,rev)
        result = {"source_revision":rev,"query":a.query,"results":rank(rows,v,a.query,m,a.k,a.lane)}
        body = json.dumps(result,ensure_ascii=False,indent=2)
        if a.result_file:
            a.result_file.write_text(body+"\n",encoding="utf-8")
        else:
            print(body)
        return
    with tempfile.TemporaryDirectory() as d:
        out = Path(d)
        rows,v = build(out,m)
        if a.upload:
            upload(out,m,rows)
if __name__ == "__main__":
    main()
