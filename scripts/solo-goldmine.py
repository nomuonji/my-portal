#!/usr/bin/env python3
"""Build a small-operator opportunity evidence pool, not a list of proven opportunities."""
import argparse, csv, hashlib, io, json, os, re, tempfile
from collections import Counter
from pathlib import Path
from urllib.request import urlopen

REPO = "nomuonji/information-pool"
UPSTREAM = "lfxiui/indie-founder-revenue-data"
REV = "a68cafb6d4255749095fa205a1c016a9e293b34f"
DATE = "2026-12-07"
MODELS = {"Subscription", "One-time", "Course", "Mixed", "Sponsorship", "Advertising", "Ads", "Affiliate"}
UNITS = {"mrr", "last 30 days", "/mo", "monthly revenue", "revenue, month", "book revenue, month", "merch revenue, month"}
MODEL = "intfloat/multilingual-e5-small"
MODEL_REV = "614241f622f53c4eeff9890bdc4f31cfecc418b3"
PREFIX = "goldmine/solo-v1"

def usd(value):
    m = re.fullmatch(r"\$([0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?)([Kk]?)", value.strip())
    return float(m[1].replace(",", "")) * (1000 if m[2] else 1) if m else None

def load_csv(name):
    url = f"https://raw.githubusercontent.com/{UPSTREAM}/{REV}/data/{name}.csv"
    with urlopen(url, timeout=60) as response:
        raw = response.read(4_000_001)
    if len(raw) > 4_000_000:
        raise ValueError("unexpected source size")
    return list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig")))), hashlib.sha256(raw).hexdigest()

def select(rows):
    result = []
    for r in rows:
        value = usd(r["key_value"])
        unit = r["key_unit"].strip().lower()
        grade = r["key_evidence"]
        source = r["key_source_url"]
        if (r["status"] != "active" or r["model"] not in MODELS or
            grade not in {"verified", "founder"} or unit not in UNITS or
            value is None or not 0 < value <= 5000 or
            not re.search(r"202[56]", r["key_when"]) or
            not source.startswith("https://") or
            (grade == "verified" and not source.startswith("https://trustmrr.com/startup/")) or
            (grade == "founder" and source.rstrip("/").count("/") <= 3)):
            continue
        result.append({
            "id": "bizgut:" + hashlib.sha256(r["bizgut_page"].encode()).hexdigest()[:20],
            "business": r["business"], "model": r["model"], "channel": "unknown",
            "amount": value, "currency": "USD", "metric": unit,
            "period": r["key_when"], "evidence_grade": "aggregator_payment_provider_claim" if grade == "verified" else "aggregator_founder_claim",
            "source_url": source, "catalog_url": r["bizgut_page"], "upstream_revision": REV,
            "attribution": "BizGut, CC BY 4.0, selected/normalized by information-pool",
            "team_size": None, "solo_status": "not_verified", "cost": None, "profit": None,
            "lane": "small_revenue_comparable", "eligibility": "research_only",
            "limitations": "Revenue not profit; team size, startup cost, distribution and individual replicability not established. Source claim requires direct recheck.",
        })
    return sorted(result, key=lambda x:(x["amount"],x["id"]))

# Factual observations from public first-person reports; no verbatim article text.
JP = [
    ("booth-materials", "BOOTH デザイン素材", "digital_assets", "BOOTH", 1083410, "gross_sales", "2025-07 to 2025-12", "https://note.com/shichinatsu/n/n801ae8cc9312", "full_page", "positive", "6-month sales, 6 monthly figures; established design skills and catalog; net profit and traffic acquisition unknown.", {"monthly_sales_jpy":[102100,152490,142070,248880,242510,195360]}),
    ("line-webhook", "L-Proxy LINE Webhook分岐", "subscription", "own SaaS / Stripe", 1960, "gross_sales", "first ~6 months to 2026-07-31", "https://note.com/hirosuke_0520/n/ndc9864873a8f", "full_page", "negative", "2 paid accounts at 980 JPY; infrastructure around 2000 JPY/month; author reports red ink and almost no marketing.", {"paid_accounts":2,"monthly_infrastructure_jpy":2000,"net_receipts_jpy":1846}),
    ("booth-3d-first", "デスク・部屋の3D素材セット", "digital_assets", "BOOTH", 980, "first_order_gross", "2026-10-11", "https://note.com/madomado_cre8/n/n7b1a18b73d2b", "search_excerpt", "first_sale", "One order for a 100-item set; full article and dashboard not retrieved.", {"orders":1}),
    ("kdp-low", "Kindle 51冊の出版", "royalties", "Kindle", 635, "royalty", "2026-08", "https://note.com/kumazawa_kdp/n/nae476c71f7c4", "search_excerpt", "negative", "51 titles; low monthly royalties; full article not retrieved.", {"titles":51}),
    ("affiliate-first", "こたつ布団カバーの楽天アフィリエイト", "affiliate", "Rakuten affiliate", 259, "reported_commission", "2026-11-24", "https://note.com/hide6631/n/nb1c3b8d3f9b2", "search_excerpt", "first_sale", "One reported order, gross merchandise value 8644 JPY; approval and attribution not verified.", {"orders":1,"clicks":68,"merchandise_value_jpy":8644}),
    ("affiliate-content", "睡眠・スマホ特化メディア", "affiliate", "Rakuten affiliate", 366, "unconfirmed_commission", "2026-08-25", "https://note.com/hata1960/n/nbad262e77310", "search_excerpt", "first_sale", "First result after 22 days; reported merchandise value 12231 JPY; commissions unconfirmed.", {"days_to_first_result":22,"merchandise_value_jpy":12231}),
]
def jp_rows():
    return [{"id":"jp:"+id,"business":name,"model":model,"channel":channel,
        "amount":amount,"currency":"JPY","metric":metric,"period":period,"source_url":url,
        "evidence_grade":"first_person_report_full_page" if read=="full_page" else "first_person_search_excerpt",
        "source_read":read,"lane":"negative_control" if outcome=="negative" else "individual_case",
        "outcome":outcome,"eligibility":"research_only","solo_status":"individual_report",
        "team_size":None,"profit":None,"limitations":limits,"observations":extra}
        for id,name,model,channel,amount,metric,period,url,read,outcome,limits,extra in JP]

def text_for(r):
    return " | ".join(str(r.get(k,"")) for k in ("business","model","channel","metric","lane","limitations"))

def test():
    sample = {"status":"active","model":"Subscription","key_value":"$1.2K","key_unit":"MRR","key_evidence":"verified","key_source_url":"https://trustmrr.com/startup/test","key_when":"Nov 2026","business":"test","bizgut_page":"https://bizgut.com/test"}
    assert len(select([sample])) == 1
    for patch in ({"key_value":"$10K"},{"key_value":"$5K+"},{"key_unit":"list price"},{"key_unit":"/mo (one-day rate)"},{"key_evidence":"estimate"},{"status":"ended"},{"key_when":"2024"},{"key_source_url":"https://unknown.example"}):
        assert not select([{**sample,**patch}]), patch
    assert select([sample])[0]["solo_status"] == "not_verified"
    assert sum(JP[0][-1]["monthly_sales_jpy"]) == JP[0][4]
    assert any(r["lane"]=="negative_control" for r in jp_rows())
    print("selection checks passed")

def build(output, embed):
    rows, checksum = load_csv("businesses")
    cases = select(rows) + jp_rows()
    if not select(rows) or len({r["id"] for r in cases}) != len(cases):
        raise ValueError("empty selection or duplicate case IDs")
    output.mkdir(parents=True, exist_ok=True)
    (output/"observations.jsonl").write_text("".join(json.dumps(r,ensure_ascii=False)+"\n" for r in cases), encoding="utf-8")
    receipt = {"schema_version":1,"selection_date":DATE,"source_repo":UPSTREAM,"source_revision":REV,
        "source_sha256":checksum,"source_rows":len(rows),"retained":len(cases),
        "lanes":dict(Counter(r["lane"] for r in cases)),
        "grades":dict(Counter(r["evidence_grade"] for r in cases)),
        "criteria":"Active recurring/reusable models; exact positive USD monthly observations <=5000, 2025-26, source and evidence grade; individual Japanese cases plus negative controls. Team size unknown for upstream; no claim of verified goldmine.",
        "verified_personal_profit":0,"vector_rows":0}
    if embed:
        import numpy as np
        import pyarrow as pa
        import pyarrow.parquet as pq
        from sentence_transformers import SentenceTransformer
        model = SentenceTransformer(MODEL,revision=MODEL_REV,device="cpu")
        v = model.encode(["passage: "+text_for(r) for r in cases],normalize_embeddings=True,show_progress_bar=False)
        if v.shape!=(len(cases),384) or not np.isfinite(v).all() or not np.allclose(np.linalg.norm(v,axis=1),1,atol=1e-4):
            raise ValueError("invalid embedding matrix")
        q = model.encode("query: BOOTH デザイン素材 販売", normalize_embeddings=True)
        scores = v @ q
        # Real held-in retrieval check, not a generalization benchmark.
        top = [cases[i]["id"] for i in np.argsort(-scores)[:5]]
        if "jp:booth-materials" not in top:
            raise ValueError("known matching evidence missing from top five")
        pq.write_table(pa.table({"id":[r["id"] for r in cases],"embedding":pa.array(v.tolist(),type=pa.list_(pa.float32(),384))}),output/"vectors.parquet")
        receipt.update(vector_rows=len(cases),embedding_model=MODEL,model_revision=MODEL_REV,dimension=384,retrieval_check_top5=top)
    (output/"receipt.json").write_text(json.dumps(receipt,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(json.dumps(receipt,ensure_ascii=False))
    return receipt

def upload(output):
    from huggingface_hub import HfApi
    token = os.environ.get("HF_TOKEN")
    if not token:
        raise RuntimeError("HF_TOKEN Actions secret missing")
    api = HfApi(token=token)
    info = api.repo_info(REPO,repo_type="dataset")
    if not info.private:
        raise RuntimeError("destination is not private; refusing upload")
    commit = api.upload_folder(repo_id=REPO,repo_type="dataset",folder_path=output,path_in_repo=PREFIX,
                               parent_commit=info.sha,commit_message="Update selected individual business evidence")
    paths = set(api.list_repo_files(REPO,repo_type="dataset",revision=commit.oid))
    expected = {PREFIX+"/"+p.name for p in output.iterdir()}
    if not expected <= paths:
        raise RuntimeError("upload readback mismatch")
    print(json.dumps({"saved":True,"repo":REPO,"commit":commit.oid,"files":sorted(expected)}))

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--test",action="store_true")
    p.add_argument("--embed",action="store_true")
    p.add_argument("--upload",action="store_true")
    a=p.parse_args()
    test()
    if a.test: return
    if a.upload and not a.embed: p.error("upload requires vector validation")
    with tempfile.TemporaryDirectory() as d:
        out=Path(d)
        build(out,a.embed)
        if a.upload: upload(out)
if __name__=="__main__":
    main()
