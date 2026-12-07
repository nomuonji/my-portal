#!/usr/bin/env python3
"""Mine near-miss crowdfunding demand; keep factual observations, not campaign copies."""
import argparse,csv,datetime as dt,hashlib,io,json,math,os,re,tempfile,zipfile
from collections import Counter,defaultdict
from pathlib import Path
from urllib.request import urlopen,Request
from urllib.parse import urlsplit

REPO="nomuonji/information-pool"
PREFIX="market-signals/pledge-gap-20260724-v1"
URL="https://s3.amazonaws.com/weruns/forfun/Kickstarter/Kickstarter_2026-07-24T08_26_14_228Z.zip"
CATALOG="https://webrobots.io/kickstarter-datasets/"
MODEL="intfloat/multilingual-e5-small"
REV="614241f622f53c4eeff9890bdc4f31cfecc418b3"
START=int(dt.datetime(2025,1,1,tzinfo=dt.timezone.utc).timestamp())
END=int(dt.datetime(2026,7,25,tzinfo=dt.timezone.utc).timestamp())
CATS={"software","web","apps","video games","digital art","podcasts","webseries","audio","e-books"}
# Controlled tags only, no verbatim campaign descriptions or creator profiles stored.
TAGS={
 "language_learning":r"language learning|learn (?:english|japanese|spanish)|vocabulary|flashcard|translation",
 "creator_tool":r"creator|editing|animation|video editor|audio editor|pixel art|sprite|vtuber|game asset",
 "developer_tool":r"developer|coding|programming|api |open.source|debug|plugin|extension",
 "education":r"education|learning|study|teach|student|curriculum",
 "accessibility":r"accessibility|accessible|screen reader|dyslex|adhd",
 "personal_organization":r"organizer|planner|calendar|note.taking|journal|productivity",
 "indie_game":r"game|rpg|platformer|visual novel|simulation|puzzle",
 "digital_publishing":r"e.book|digital book|digital comic|podcast|newsletter|audiobook",
 "creative_asset":r"asset pack|template|3d model|illustration|brush|font|texture|sound pack",
 "privacy_offline":r"privacy|offline|local.first|self.host",
}
def finite(x):
    try:
        v=float(x)
        return v if math.isfinite(v) else None
    except (ValueError,TypeError):return None

def obj(x):
    try:
        return json.loads(x) if isinstance(x,str) else x
    except (ValueError,TypeError):return None

def read_project(r):
    category=obj(r.get("category"))
    if not isinstance(category,dict):return None
    cat=str(category.get("name","")).lower()
    if cat not in CATS:return None
    state=r.get("state")
    if state not in ("failed","successful"):return None
    deadline=finite(r.get("deadline")); goal=finite(r.get("goal")); pledged=finite(r.get("pledged"))
    rate=finite(r.get("static_usd_rate")); backers=finite(r.get("backers_count"))
    if any(v is None for v in (deadline,goal,pledged,rate,backers)):return None
    if not START<=deadline<END or min(goal,rate)<=0 or pledged<0 or backers<0 or not backers.is_integer():return None
    goal_usd=goal*rate; pledge_usd=pledged*rate; ratio=pledged/goal
    if not 0<goal_usd<=15000:return None
    rawid=str(r.get("id",""))
    if not rawid.isdigit():return None
    urls=obj(r.get("urls"))
    if not isinstance(urls,dict):return None
    web=urls.get("web")
    if not isinstance(web,dict):return None
    url=web.get("project","")
    u=urlsplit(url)
    if u.scheme!="https" or u.hostname not in {"www.kickstarter.com","kickstarter.com"} or not u.path.startswith("/projects/"):return None
    name=str(r.get("name","")).strip()
    if not name:return None
    body=(name+" "+str(r.get("blurb",""))).lower()
    tags=[k for k,v in TAGS.items() if re.search(v,body,re.I)]
    return {"id":"ks:"+rawid,"title":name,"category":cat,"state":state,
        "deadline":dt.datetime.fromtimestamp(deadline,dt.timezone.utc).date().isoformat(),
        "goal_usd_approx":round(goal_usd,2),"pledged_usd_approx":round(pledge_usd,2),
        "backers":int(backers),"funding_ratio":round(ratio,6),"tags":tags,
        "source_url":u._replace(query="",fragment="").geturl(),
        "source_snapshot":"2026-07-24","classification":"market_signal_only",
        "approved_goldmine":False,"payment_kind":"uncollected_pledge_if_failed" if state=="failed" else "funded_campaign_not_verified_delivery_or_profit",
        "missing":["current alternatives","cause of failure","digital-only scope","rights and differentiation","present buyer access","personal edge and acquisition economics"]}

def near(r):
    return r["state"]=="failed" and r["backers"]>=25 and r["pledged_usd_approx"]>=1000 and .4<=r["funding_ratio"]<1

def control(r):
    return r["state"]=="successful" and r["backers"]>=25 and r["pledged_usd_approx"]>=1000 and r["funding_ratio"]>=1

def scan(path):
    dedup={};total=0;conflicts=0;rejected=0
    with zipfile.ZipFile(path) as z:
        files=[x for x in z.infolist() if x.filename.lower().endswith(".csv") and not x.is_dir()]
        if not files or sum(x.file_size for x in files)>2_000_000_000:raise ValueError("unexpected ZIP content")
        for f in files:
            with z.open(f) as fp:
                rdr=csv.DictReader(io.TextIOWrapper(fp,encoding="utf-8-sig",errors="strict"))
                required={"id","name","category","state","deadline","goal","pledged","static_usd_rate","backers_count","urls"}
                if not required<=set(rdr.fieldnames or []):raise ValueError("schema drift")
                for row in rdr:
                    total+=1
                    p=read_project(row)
                    if p is None:continue
                    if p["id"] in dedup:
                        old=dedup[p["id"]]
                        if old!=p:
                            conflicts+=1
                            # Prefer highest observed pledge only if identity and state agree; else remove.
                            if old is None or old["state"]!=p["state"] or old["deadline"]!=p["deadline"] or old["category"]!=p["category"]:
                                dedup[p["id"]]=None;continue
                            if old["pledged_usd_approx"]>=p["pledged_usd_approx"]:continue
                    dedup[p["id"]]=p
    return [x for x in dedup.values() if x is not None],total,conflicts,len(files)

def select(rows):
    a=sorted([r for r in rows if near(r)],key=lambda r:(r["category"],-r["backers"],r["id"]))
    # Matched controls are contextual, not causal. For each near miss select same-category
    # success nearest in goal, date and backers; never claim absent supply.
    ok=defaultdict(list)
    for r in rows:
        if control(r):ok[r["category"]].append(r)
    selected={r["id"]:{**r,"lane":"unrealized_pledge"} for r in a}
    for r in a:
        pool=ok[r["category"]]
        if not pool:continue
        d=dt.date.fromisoformat(r["deadline"])
        c=min(pool,key=lambda x:abs(math.log(x["goal_usd_approx"]/r["goal_usd_approx"]))+
              abs(math.log((x["backers"]+1)/(r["backers"]+1)))+
              abs((dt.date.fromisoformat(x["deadline"])-d).days)/365)
        selected[r["id"]]["matched_control_id"]=c["id"]
        selected[c["id"]]={**c,"lane":"funded_comparison"}
    return list(selected.values())

def tests():
    r={"id":"1","name":"study notes","category":'{"name":"Software"}',"state":"failed",
       "deadline":str(START+1000),"goal":"2000","pledged":"1200","static_usd_rate":"1",
       "backers_count":"30","urls":'{"web":{"project":"https://www.kickstarter.com/projects/test/study?x=1"}}'}
    p=read_project(r);assert near(p) and p["source_url"].endswith("/study")
    assert not near(read_project({**r,"pledged":"20"}))
    assert read_project({**r,"category":"{}"}) is None
    assert read_project({**r,"goal":"NaN"}) is None
    assert read_project({**r,"deadline":"0"}) is None
    assert not near(read_project({**r,"state":"successful"}))
    assert not near(read_project({**r,"pledged":"2000"}))
    assert select([p])[0]["approved_goldmine"] is False
    assert len(select([p,read_project({**r,"id":"2","state":"successful","pledged":"2500"})]))==2
    print("filter regression passed")

def collect(out):
    with tempfile.TemporaryDirectory() as tmp:
        path=Path(tmp)/"source.zip";h=hashlib.sha256();n=0
        with urlopen(Request(URL,headers={"User-Agent":"market-signal-research/1.0"}),timeout=120) as response,path.open("wb") as f:
            while chunk:=response.read(1024*1024):
                n+=len(chunk)
                if n>250_000_000:raise ValueError("download exceeds budget")
                f.write(chunk);h.update(chunk)
        rows,total,conflicts,shards=scan(path)
    selected=select(rows)
    if not selected or not any(r["lane"]=="unrealized_pledge" for r in selected):raise ValueError("no usable signal")
    if len(selected)>2000:raise ValueError("unexpected selection size; review before saving")
    import numpy as np
    import pyarrow as pa,pyarrow.parquet as pq
    from sentence_transformers import SentenceTransformer
    m=SentenceTransformer(MODEL,revision=REV,device="cpu")
    docs=["passage: "+" | ".join([r["title"],r["category"]," ".join(r["tags"]),r["lane"]]) for r in selected]
    v=m.encode(docs,normalize_embeddings=True,show_progress_bar=False)
    if v.shape!=(len(selected),384) or not np.isfinite(v).all() or not np.allclose(np.linalg.norm(v,axis=1),1,atol=1e-4):raise ValueError("invalid vectors")
    q=m.encode("query: "+selected[0]["title"],normalize_embeddings=True)
    if int(np.argmax(v@q))!=0 and selected[0]["id"] not in [selected[i]["id"] for i in np.argsort(-(v@q))[:5]]:raise ValueError("retrieval check")
    (out/"observations.jsonl").write_text("".join(json.dumps(r,ensure_ascii=False)+"\n" for r in selected),encoding="utf-8")
    pq.write_table(pa.table({"id":[r["id"] for r in selected],"embedding":pa.array(v.tolist(),type=pa.list_(pa.float32(),384))}),out/"vectors.parquet")
    counts=Counter((r["category"],r["state"]) for r in rows)
    breakdown={c:{"eligible_failed":counts[c,"failed"],"eligible_funded":counts[c,"successful"],
                  "near_misses":sum(r["category"]==c and r["lane"]=="unrealized_pledge" for r in selected)}
               for c in sorted({r["category"] for r in rows})}
    receipt={"source":URL,"source_catalog":CATALOG,"source_sha256":h.hexdigest(),"source_bytes":n,"source_shards":shards,"raw_rows":total,
             "eligible_unique":len(rows),"duplicate_conflicts":conflicts,"retained":len(selected),
             "lanes":dict(Counter(r["lane"] for r in selected)),"by_category":breakdown,
             "model":MODEL,"model_revision":REV,"dimension":384,"vector_rows":len(v),"approved_goldmines":0,
             "limitations":"Archive snapshot July 24 2026, incomplete historical coverage, category is not proof of digital delivery or solo scope. Failed pledges not charges. Commercial republication rights unverified; private factual research only. No creator contact data or campaign description retained. Matched controls are exploratory, not causal."}
    (out/"receipt.json").write_text(json.dumps(receipt,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(json.dumps({"raw_rows":total,"eligible_unique":len(rows),"lanes":receipt["lanes"],"by_category":breakdown},ensure_ascii=False))
def upload(out):
    from huggingface_hub import HfApi,hf_hub_download
    token=os.environ["HF_TOKEN"];api=HfApi(token=token);info=api.repo_info(REPO,repo_type="dataset")
    if not info.private:raise ValueError("private dataset required")
    paths=api.list_repo_files(REPO,repo_type="dataset",revision=info.sha)
    if any(x.startswith(PREFIX+"/") for x in paths):raise ValueError("snapshot already exists; do not overwrite")
    commit=api.upload_folder(repo_id=REPO,repo_type="dataset",folder_path=out,path_in_repo=PREFIX,parent_commit=info.sha,commit_message="Add screened unfulfilled crowdfunding pledge signals and matched controls").oid
    for p in out.iterdir():
        r=Path(hf_hub_download(REPO,f"{PREFIX}/{p.name}",repo_type="dataset",revision=commit,token=token))
        if p.read_bytes()!=r.read_bytes():raise ValueError("readback mismatch")
    print(json.dumps({"saved":True,"commit":commit}))
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--test",action="store_true");p.add_argument("--upload",action="store_true");a=p.parse_args();tests()
    if not a.test:
        with tempfile.TemporaryDirectory() as t:
            out=Path(t);collect(out)
            if a.upload:upload(out)
