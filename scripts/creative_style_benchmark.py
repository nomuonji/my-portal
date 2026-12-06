"""Private, offline style / semantic preference ranking experiment.
No input text, per-case prediction, vector, or model checkpoint is emitted.
"""
import argparse
import collections
import json
import math
import os
import re
import sys
import unicodedata
import numpy as np

MODELS = {
    "semantic": ("google/embeddinggemma-2", "f9972ac22e696a105c482202646979e33e4b5a1e"),
    "mstyle": ("StyleDistance/mstyledistance", "d66ed25e48225a503b21a65bc804caf06c886f96"),
}
FUNCTIONS = "は が を に で と も の へ から まで より って とか けど ので のに なら だろ じゃ ない たい する した して いる ある です ます だよ だな よね んだ んじゃ なんか ちょっと 俺 私 僕 自分 お前".split()
PUNCT = list("、。！？「」『』（）、…・ｗw\n")

def norm(s):
    return " ".join(unicodedata.normalize("NFKC", s).split())

def unit(x):
    x = np.asarray(x, dtype=float)
    n = np.linalg.norm(x)
    return x / n if n else x

def shape(c):
    if "\u3400" <= c <= "\u9fff" or "\U00020000" <= c <= "\U000323af": return "漢"
    if "\u3040" <= c <= "\u309f": return "ひ"
    if "\u30a0" <= c <= "\u30ff" or "\uff66" <= c <= "\uff9f": return "カ"
    if c.isdecimal(): return "数"
    if c.isascii() and c.isalpha(): return "英"
    return "記"

def style(s):
    n = max(1, len(s))
    shapes = collections.Counter(map(shape, s))
    groups = [
        unit([math.sqrt(s.count(w)/n) for w in FUNCTIONS]),
        unit([math.sqrt(s.count(w)/n) for w in PUNCT]),
        unit([shapes[k]/n for k in "漢ひカ数英記"]),
    ]
    length = min(1, math.log1p(n)/6)
    return unit(np.concatenate([*groups, [length, 1-length]]))

def grams(s):
    s=norm(s)
    d=collections.Counter(s[i:i+2] for i in range(len(s)-1))
    n=math.sqrt(sum(v*v for v in d.values())) or 1
    return {k:v/n for k,v in d.items()}

def allowed(a,b):
    return (a["id"]!=b["id"] and
            (not a["runId"] or not b["runId"] or a["runId"]!=b["runId"]) and
            (not a["materialKey"] or not b["materialKey"] or a["materialKey"]!=b["materialKey"]) and
            not set(a["sourceIds"]).intersection(b["sourceIds"]))

def prepare(payload):
    if payload.get("schemaVersion")!=1 or payload.get("baseId")!="viral-post-method-discovery":
        raise ValueError("CORPUS_SCHEMA")
    rows=payload["rows"]
    if not rows or len({r["id"] for r in rows})!=len(rows) or len(rows)>3000:
        raise ValueError("CORPUS_COUNT")
    if any(not re.fullmatch(r"T-\d+", r["id"]) or r["verdict"] not in ("pass","fail") or not r["body"].strip() for r in rows):
        raise ValueError("CORPUS_RECORD")
    counts=collections.Counter(norm(r["body"]) for r in rows)
    eligible=[r for r in rows if counts[norm(r["body"])]==1]
    return sorted(eligible, key=lambda r:int(r["id"].split("-")[1]))

def score_matrix(rows, sim, train, test):
    out=[]
    for i in test:
        r=rows[i]
        refs=[j for j in train if allowed(r,rows[j])]
        ps=sorted((sim[i,j] for j in refs if rows[j]["verdict"]=="pass"), reverse=True)[:3]
        ns=sorted((sim[i,j] for j in refs if rows[j]["verdict"]=="fail"), reverse=True)[:3]
        if len(ps)==len(ns)==3: out.append((i, float(np.mean(ps)-np.mean(ns)), int(r["verdict"]=="pass")))
    return out

def measures(rows, scored):
    p=[s for i,s,y in scored if y]; n=[s for i,s,y in scored if not y]
    result={"n":len(scored),"positive":len(p)}
    if not p or not n: return result
    top=sorted(scored,key=lambda a:(-a[1],a[0]))[:math.ceil(len(scored)*.2)]
    recall=sum(x>0 for x in p)/len(p)
    specificity=sum(x<=0 for x in n)/len(n)
    ranking=sorted(scored,key=lambda a:-a[1])
    # Average precision with ties grouped: no arbitrary tie ordering benefit.
    tp=0; seen=0; ap=0
    for _,group in __import__("itertools").groupby(ranking,key=lambda a:a[1]):
        group=list(group); hits=sum(a[2] for a in group); tp+=hits;seen+=len(group);ap+=hits/len(p)*tp/seen
    result.update(auc=sum((x>y)+.5*(x==y) for x in p for y in n)/(len(p)*len(n)),
                  ap=ap,balanced=(recall+specificity)/2,recall=recall,specificity=specificity,
                  top20Pass=sum(t[2] for t in top),top20N=len(top))
    # Pair rankings on known same-run, same-material or shared-source cases only.
    pair=[(a,b) for a in scored for b in scored if a[2] and not b[2] and not allowed(rows[a[0]],rows[b[0]])]
    result.update(matchedPairs=len(pair),matchedPairAccuracy=(sum((a[1]>b[1])+.5*(a[1]==b[1]) for a,b in pair)/len(pair) if pair else None))
    return result

def load_models():
    import torch
    from sentence_transformers import SentenceTransformer
    torch.set_num_threads(min(4,os.cpu_count() or 1))
    return {name:SentenceTransformer(model,revision=rev,device="cpu",trust_remote_code=False,
                                  model_kwargs={"torch_dtype":torch.float32})
            for name,(model,rev) in MODELS.items()}

def style_graph(rows, sim, payload, duplicates, overlength):
    import hashlib
    nodes=[]
    for i,r in enumerate(rows):
        neighbors=[]
        for verdict in ("pass","fail"):
            pool=[j for j,b in enumerate(rows) if b["verdict"]==verdict and allowed(r,b) and norm(r["body"])!=norm(b["body"])]
            for j in sorted(pool,key=lambda j:(-sim[i,j],rows[j]["id"]))[:3]:
                neighbors.append({"id":rows[j]["id"],"score":float(sim[i,j])})
        neighbors.sort(key=lambda e:(-e["score"],e["id"]))
        nodes.append({"id":r["id"],"sha256":hashlib.sha256(r["body"].encode("utf-8")).hexdigest(),"verdict":r["verdict"],"neighbors":neighbors})
    return {"version":1,"model":MODELS["mstyle"][0],"modelRevision":MODELS["mstyle"][1],"sourceRevision":payload["revision"],"binaryEligible":len(payload["rows"]),"duplicatesExcluded":duplicates,"overlengthExcluded":overlength,"nodes":nodes}

def benchmark(payload, models, include_graph=False):
    rows=prepare(payload)
    dedup_count=len(rows)
    # Compare all models on identical untruncated texts. Record omissions; no labels enter the encoder.
    rows=[r for r in rows if all(len(m.tokenizer.encode(r["body"],add_special_tokens=True))+32<=m.max_seq_length for m in models.values())]
    if len(rows)<20 or sum(r["verdict"]=="pass" for r in rows)<5: raise ValueError("CORPUS_INSUFFICIENT")
    texts=[r["body"] for r in rows]; n=len(rows)
    v=np.asarray([style(t) for t in texts]); sv=v@v.T
    g=[grams(t) for t in texts]; lexical=np.zeros((n,n))
    for i in range(n):
        for j in range(i,n):
            lexical[i,j]=lexical[j,i]=sum(v*g[j].get(k,0) for k,v in g[i].items())
    lengths=np.log1p([len(t) for t in texts])
    representations={"style_features":v.copy()}
    sims={"length":np.exp(-abs(lengths[:,None]-lengths[None,:])),"lexical":lexical,"style_features":sv,"features_lexical":(sv+lexical)/2}
    for name,model in models.items():
        kwargs={"normalize_embeddings":True,"convert_to_numpy":True,"batch_size":8,"show_progress_bar":False}
        if name=="semantic":kwargs["prompt_name"]="Document"
        v=np.asarray(model.encode(texts,**kwargs),dtype=float)
        if v.ndim!=2 or v.shape[0]!=n or not np.isfinite(v).all() or not np.allclose(np.linalg.norm(v,axis=1),1,atol=.002):
            raise ValueError("MODEL_VECTOR")
        sims[name]=v@v.T
        representations[name]=v
    if "mstyle" in sims and "semantic" in sims: sims["mstyle_semantic"]=(sims["mstyle"]+sims["semantic"])/2
    cut=int(n*.7); all_ids=list(range(n))
    splits={"leave_group_out":(all_ids,all_ids),"id_order_holdout":(all_ids[:cut],all_ids[cut:])}
    results={key:{name:measures(rows,score_matrix(rows,sim,train,test)) for name,sim in sims.items()} for key,(train,test) in splits.items()}
    result={"schemaVersion":1,"revision":payload["revision"],"ratedCount":payload["ratedCount"],"binaryEligible":len(payload["rows"]),"duplicatesExcluded":len(payload["rows"])-dedup_count,"overlengthExcluded":dedup_count-n,"n":n,"positive":sum(r["verdict"]=="pass" for r in rows),"groups":len({r["runId"] for r in rows if r["runId"]}),"missingGroup":sum(not r["runId"] for r in rows),"idOrderTrain":cut,"idOrderTest":n-cut,"models":MODELS,"results":results}

    from creative_direction import evaluate
    result["directions"]=evaluate(rows,representations,allowed,measures)
    if include_graph:
        result["styleGraph"]=style_graph(rows,sims["mstyle"],payload,len(payload["rows"])-dedup_count,dedup_count-n)
    return result

def main():
    p=argparse.ArgumentParser();p.add_argument("--prefetch",action="store_true");p.add_argument("--publish-references",action="store_true");args=p.parse_args()
    models=load_models()
    if args.prefetch:return
    if os.environ.get("HF_HUB_OFFLINE")!="1":raise ValueError("OFFLINE_REQUIRED")
    result=benchmark(json.load(sys.stdin),models,include_graph=args.publish_references)
    print(json.dumps(result,allow_nan=False,separators=(",",":")))
if __name__=="__main__":
    try:main()
    except Exception:
        # Never print an exception that could contain a private tokenizer input.
        print("CREATIVE_STYLE_BENCHMARK_FAILED",file=sys.stderr);sys.exit(1)
