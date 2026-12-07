"""Read existing private vector batches; compare semantic retrieval with lexical retrieval.
Only public-source titles and aggregate counts go to workflow logs. Never upload user context.
"""
import json,os,re,math
from pathlib import Path
import numpy as np
import pyarrow.parquet as pq
from huggingface_hub import HfApi,hf_hub_download
from sentence_transformers import SentenceTransformer
REPO="nomuonji/information-pool"
PREFIX="market-signals/gumroad-counter-delta-20260826-v1"
MODEL="intfloat/multilingual-e5-small"
REV="614241f622f53c4eeff9890bdc4f31cfecc418b3"
QUERIES=[
 "specialized educational instructions and ready made materials for a practical occupation or trade",
 "ready to use digital tools and templates that save recurring labor for a specific creative workflow",
 "niche hobby resources that remove a precise technical obstacle for enthusiasts",
 "reference materials for instructors who need to demonstrate skills or assess learning"
]
def paid(r):
    return r["currency"]=="usd" and r["pay_what_you_want"]=="no" and (r["price_after"] or 0)>0
def main():
    token=os.environ["HF_TOKEN"];info=HfApi(token=token).repo_info(REPO,repo_type="dataset")
    if not info.private:raise ValueError("expected private corpus")
    def get(n):return Path(hf_hub_download(REPO,PREFIX+"/"+n,repo_type="dataset",revision=info.sha,token=token))
    rows=[json.loads(s) for s in get("observations.jsonl").read_text().splitlines() if s]
    table=pq.read_table(get("vectors.parquet"));ids=table["id"].to_pylist()
    m={r["id"]:r for r in rows}
    if len(m)!=len(ids) or set(m)!=set(ids) or len(set(ids))!=len(ids):raise ValueError("id alignment")
    rows=[m[i] for i in ids];v=np.array(table["embedding"].to_pylist(),dtype=np.float32)
    if v.shape!=(226,384) or not np.isfinite(v).all() or not np.allclose(np.linalg.norm(v,axis=1),1,atol=1e-4):raise ValueError("vectors invalid")
    model=SentenceTransformer(MODEL,revision=REV,device="cpu")
    q=model.encode(["query: "+x for x in QUERIES],normalize_embeddings=True)
    # No prefilter on keywords: score all rows. Exclude trading, get-rich and health claims
    # only from follow-up selection, not from retrieval or control.
    def terms(s):return set(re.findall(r"[a-z0-9]+",s.lower()))-{"a","an","for","and","that","to","the","or","of","in"}
    docs=[terms(r["title"]+" "+r["category"]) for r in rows]
    eligible=[i for i,r in enumerate(rows) if paid(r) and not r["category"].startswith("3d")]
    def row(i,score):return {k:rows[i][k] for k in ("title","url","category","units_before","units_after","delta","price_after","ratings_before")}|{"similarity":round(float(score),4)}
    for n,query in enumerate(QUERIES):
        s=v@q[n];qt=terms(query)
        lex=[len(qt&d)/max(1,len(qt|d)) for d in docs]
        vec=sorted(eligible,key=lambda i:-s[i])[:8];base=sorted(eligible,key=lambda i:(-lex[i],ids[i]))[:8]
        print(json.dumps({"query":query,"eligible":len(eligible),"semantic":[row(i,s[i]) for i in vec],"lexical":[row(i,lex[i]) for i in base],"overlap":len(set(vec)&set(base))},ensure_ascii=False))
    # Anchor-based analogy: a paid non-IT professional manual and adjacent products.
    anchor=next(i for i,r in enumerate(rows) if r["id"]=="gumroad:tncww")
    rank=sorted((i for i in eligible if i!=anchor),key=lambda i:-(v[i]@v[anchor]))[:8]
    print(json.dumps({"anchor":rows[anchor]["title"],"neighbors":[row(i,v[i]@v[anchor]) for i in rank]},ensure_ascii=False))
if __name__=="__main__":main()
