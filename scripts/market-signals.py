#!/usr/bin/env python3
"""Collect market discontinuity evidence, not generic success stories."""
import argparse, hashlib, json, os, tempfile
from collections import Counter
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

REPO="nomuonji/information-pool"
PREFIX="market-signals/20261207-v1"
MODEL="intfloat/multilingual-e5-small"
MODEL_REV="614241f622f53c4eeff9890bdc4f31cfecc418b3"
DATE="2026-12-07"
BOUNTY_REV="7f608876865edfb040e74a2e4b993b63182fa708"
BOUNTY_URL=f"https://raw.githubusercontent.com/munimtechnologies/bounty-flood/{BOUNTY_REV}/results/payments-sample-2026-12-03.json"
WP_URL="https://api.wordpress.org/plugins/info/1.2/?"+urlencode({"action":"query_plugins","request[tag]":"adopt-me","request[per_page]":100,"request[fields][active_installs]":"true","request[fields][sections]":"false"})
def fetch(url):
    with urlopen(Request(url,headers={"User-Agent":"information-pool-research/1.0"}),timeout=45) as r:
        b=r.read(8_000_001)
    if len(b)>8_000_000: raise ValueError("oversized response")
    return json.loads(b),hashlib.sha256(b).hexdigest()
def entry(id,signal,trigger,observations,sources,counter,route,missing,priority):
    return dict(id=id,signal=signal,observed_at=DATE,trigger=trigger,observations=observations,
        sources=sources,counterevidence=counter,route=route,missing=missing,
        priority=priority,classification="market_signal_only",approved_goldmine=False)
def static():
    return [
      entry("reject:x-bookmark-export","Commodity browser bookmark export","Existing alternatives verified in 2026",
        {"existing":"XClipper and X Bookmarks Archive both export X bookmarks/likes to Markdown/Obsidian; XClipper also exports threads and articles."},
        ["https://chromewebstore.google.com/detail/x-twitter-web-clipper-boo/epmmehilhbpkgcjbcohgkmihlalagkho","https://chromewebstore.google.com/detail/x-bookmarks-archive-searc/dljgphlnjgnpehgejnlonldfmnnilbma"],
        "Existing free/noncommercial and paid products cover generic export; competing on the feature alone has no demonstrated advantage.",
        "Use as a competitive baseline only",["Unserved use case","purchaser evidence"],"exclude_generic"),
      entry("reject:law-anki","Commodity statutory cloze decks","Existing specific listings",
        {"existing":"BOOTH already lists a 158-card Real Property Registration Act Anki deck built using e-Gov law API; a separate exam service checks past questions against 2027 law."},
        ["https://booth.pm/ja/items/8781002","https://mannavia.com/shoshi?from=kq_shoshi_r02"],
        "Both simple card generation and revised-law past-question checking already have substitutes.",
        "Avoid cloning; investigate specific unserved exam workflow only",["Distinct paid need","distribution advantage"],"exclude_generic"),
      entry("reject:avatar-preflight","Commodity VRChat avatar diagnostics","2026-12-03 competing product launch",
        {"existing":"Avatar Preflight Doctor provides diagnostics, repair on copies, batch CSV/Markdown reports; vendor says generative AI was used."},
        ["https://booth.pm/ja/items/9282828","https://booth.pm/ja/items/9269833"],
        "AI makes identical small utilities easy to reproduce; a Blender-specific paid diagnostic also exists.",
        "Use as competitive baseline only",["Distinct problem","actual demand","relative advantage"],"exclude_generic"),
      entry("signal:dlx-sunset","Commercial WordPress plugin vendor withdrawal","Announced 2026-07-05, effective 2026-10-01",
        {"historical_free_installs":{"Reorder Posts":10000,"Ajaxify Comments":3000,"Comment Edit Core":2000},"historical_premium_installs":{"Comment Edit Pro":20,"GB Extras":21},"vendor_reports_operating_at_loss":True},
        ["https://dlxplugins.com/announcements/dlxplugins-is-closing/","https://wordpress.org/plugins/metronet-reorder-posts/","https://wordpress.org/plugins/tags/post-order/"],
        "July numbers are historical, not current availability. Author explicitly reports losses; numerous free alternatives exist and adoption may already be completed.",
        "Investigate legitimately offered distribution assets, not automatic forks",["Current owner consent","current availability","maintenance cost","paying demand"],"investigate_only"),
      entry("signal:notebooklm-transfer","Existing browser-tool distribution and paid demand","Seller listing November 2026",
        {"chrome_users_claim":1180,"historic_paying_customers_claim":55,"active_subscriptions_claim":16,"mrr_usd_claim":50.39,"historic_revenue_usd_claim":1651,"historic_profit_usd_claim":1370},
        ["https://www.microns.io/startup-listings/notebooklm-chrome-extension"],
        "Seller-reported, monthly sales slowed; no independently verified financials or acquisition cost. Platform dependency.",
        "Compare real narrow paid workflows; acquisition is not authorized",["Price and permission","customer workflow","competition","independent verification"],"investigate_only")
    ]
def aggregate_bounty(d):
    s=d["sample"]
    if len(s)!=60 or len({r["number"] for r in s})!=60: raise ValueError("unexpected bounty sample")
    def group(p):
        a=[r for r in s if r["period"]==p]
        paid=[r for r in a if r["class"] in ("REVONLY","IMPL")]
        return dict(n=len(a),coded_paid=len(paid),review_only=sum(r["class"]=="REVONLY" for r in paid))
    a,b=group("A"),group("B")
    if (a["coded_paid"],a["review_only"],b["coded_paid"],b["review_only"])!=(24,7,29,24):
        raise ValueError("source sample does not reproduce headline")
    return entry("signal:paid-code-review-shift","Paid software work shifting toward review","2026-12-03 published sample",
        {"sep_nov_2024":a,"sep_nov_2026":b,"review_only_share_pct_before":round(100*a["review_only"]/a["coded_paid"],1),"review_only_share_pct_after":round(100*b["review_only"]/b["coded_paid"],1)},
        ["https://github.com/munimtechnologies/bounty-flood/blob/"+BOUNTY_REV+"/results/payments-sample-2026-12-03.json"],
        "One project, 60 issue-comment-coded observations by AI agents, no expert review; not bank receipts or a market-wide inference. Some contributor roles require approval.",
        "Investigate new review/verification demand and reusable evidence artifacts; not an invitation to submit competing PRs",
        ["Access to paid reviewer role","repeatable product rather than labor","independent validation","actual buyer"],"investigate_only")
def wp_rows(d):
    if not isinstance(d.get("plugins"),list): raise ValueError("invalid WP response")
    rows=[]
    for p in d["plugins"]:
        n=p.get("active_installs",0)
        if not isinstance(n,int) or n<1000: continue
        slug=p["slug"]
        rows.append(entry("signal:wp-adopt:"+slug,"Distribution asset in adoption-tag directory",
            "WordPress.org adopt-me tag query, observed "+DATE,
            {"slug":slug,"active_installs_bucket":n,"tested":p.get("tested"),"last_updated":p.get("last_updated")},
            ["https://wordpress.org/plugins/"+slug+"/","https://wordpress.org/plugins/tags/adopt-me/"],
            "Tag and active installs do not guarantee willing current owner, paying users, profitability, or exclusive transfer. Current alternatives need inspection.",
            "Investigate official adoption only; never assume ownership or customer transfer",
            ["Owner consent","actual paid demand","competitive gap","cost and permissions"],"investigate_only"))
    if not rows: raise ValueError("no qualifying adoption records; investigate source before claiming success")
    return rows
def validate(rows):
    if not rows or len({r["id"] for r in rows})!=len(rows): raise ValueError("empty or duplicate signals")
    for r in rows:
        if r["approved_goldmine"] or r["classification"]!="market_signal_only" or not r["counterevidence"] or not r["missing"] or not r["sources"]: raise ValueError("unjustified promotion")
def build(out, linked=False):
    if linked:
        raw=Path(__file__).with_name("market-signals-linked-20261207.json").read_bytes()
        rows=json.loads(raw)
        source_hashes={"linked_batch":hashlib.sha256(raw).hexdigest()}
        if any(not r.get("evidence_grade") or not r.get("payment_kind") for r in rows): raise ValueError("missing evidence distinction")
    else:
        d,h=fetch(BOUNTY_URL); w,h2=fetch(WP_URL)
        rows=static()+[aggregate_bounty(d)]+wp_rows(w)
        source_hashes={"bounty":h,"wp":h2}
    validate(rows)
    import numpy as np
    import pyarrow as pa, pyarrow.parquet as pq
    from sentence_transformers import SentenceTransformer
    m=SentenceTransformer(MODEL,revision=MODEL_REV,device="cpu")
    vec=m.encode(["passage: "+r["signal"]+" "+r["trigger"]+" "+json.dumps(r["observations"],ensure_ascii=False)+" "+r["counterevidence"] for r in rows],normalize_embeddings=True)
    if vec.shape!=(len(rows),384) or not np.isfinite(vec).all() or not np.allclose(np.linalg.norm(vec,axis=1),1,atol=1e-4): raise ValueError("invalid embeddings")
    q=m.encode("query: rail retirement collectible sold listings" if linked else "query: paid software code review shift reviewer",normalize_embeddings=True)
    ids=[rows[i]["id"] for i in np.argsort(-(vec@q))[:3]]
    if ("linked:rail-retirement-sold" if linked else "signal:paid-code-review-shift") not in ids: raise ValueError("retrieval check failed")
    (out/"observations.jsonl").write_text("".join(json.dumps(r,ensure_ascii=False)+"\n" for r in rows),encoding="utf-8")
    pq.write_table(pa.table({"id":[r["id"] for r in rows],"embedding":pa.array(vec.tolist(),type=pa.list_(pa.float32(),384))}),out/"vectors.parquet")
    receipt={"rows":len(rows),"vector_rows":len(rows),"classification":"market_signal_only","counts":dict(Counter(r["priority"] for r in rows)),"approved_goldmines":0,"source_hashes":source_hashes,"embedding_model":MODEL,"model_revision":MODEL_REV,"dimension":384,"retrieval_check":"pass","comparables":["goldmine/solo-v1","goldmine/solo-v2"],"comparables_role":"background_only_not_edge"}
    if not linked: receipt["bounty_attribution"]="Munim Inc., bounty-flood, CC BY 4.0; aggregated sample, not independent audit"
    (out/"receipt.json").write_text(json.dumps(receipt,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(json.dumps({"validated":len(rows),"counts":receipt["counts"],"approved_goldmines":0}))
def upload(out,prefix=PREFIX):
    from huggingface_hub import HfApi,hf_hub_download
    token=os.environ["HF_TOKEN"]; api=HfApi(token=token); info=api.repo_info(REPO,repo_type="dataset")
    if not info.private: raise ValueError("destination must remain private")
    if any(p.startswith(prefix+"/") for p in api.list_repo_files(REPO,repo_type="dataset",revision=info.sha)): raise ValueError("snapshot already exists; do not overwrite")
    commit=api.upload_folder(repo_id=REPO,repo_type="dataset",folder_path=out,path_in_repo=prefix,parent_commit=info.sha,commit_message="Store structural market signals separately from revenue comparables").oid
    for p in out.iterdir():
        remote=Path(hf_hub_download(REPO,f"{prefix}/{p.name}",repo_type="dataset",token=token,revision=commit))
        if remote.read_bytes()!=p.read_bytes(): raise ValueError("readback mismatch")
    print(json.dumps({"saved":True,"revision":commit}))
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--upload",action="store_true");p.add_argument("--linked",action="store_true");a=p.parse_args()
    with tempfile.TemporaryDirectory() as t:
        out=Path(t);build(out,a.linked)
        if a.upload:upload(out,"market-signals/linked-purchase-20261207-v1" if a.linked else PREFIX)
