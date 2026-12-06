"""Offline-inference embedding CLI and public synthetic retrieval benchmark.
Private Actions processing is allowed only through the dedicated main-branch sync runner. No external inference API.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import time

DEFAULT_MODEL = "gemma2"

MODELS = {
    "gemma2": ("google/embeddinggemma-2", "f9972ac22e696a105c482202646979e33e4b5a1e", 768),
    "ruri": ("cl-nagoya/ruri-v3-310m", "18b60fb8c2b9df296fb4212bb7d23ef94e579cd3", 768),
    "e5": ("intfloat/multilingual-e5-small", "614241f622f53c4eeff9890bdc4f31cfecc418b3", 384),
}
# Invented, non-personal examples. Same-topic distractors intentionally differ.
CASES = [
    ("図書館の返却期限を過ぎた場合の手続き", "貸出期限を過ぎた本は窓口か返却ポストに戻す。", "図書館では貸出冊数を増やす制度がある。"),
    ("断熱改修で暖房費を減らす方法", "窓を複層ガラスに替え、壁の断熱を改善すると熱損失が減る。", "暖房器具の外装を好みの色に塗り替える。"),
    ("停電時に冷蔵庫の中身を守る", "電気が止まったら冷蔵庫の扉を開けないようにする。", "冷蔵庫の棚を取り外して洗う。"),
    ("古い写真の劣化を防ぎたい", "写真を湿度の低い暗所に保管し、酸性紙を避ける。", "古い写真を拡大して額に入れる。"),
    ("予定の重複を避ける工夫", "共有カレンダーで会議の空き時間を照合する。", "会議の議事録を日付順に並べる。"),
    ("植物の葉が水不足でしおれた", "土が乾き葉がしおれる場合は適量の水を与える。", "葉が変色した原因は過剰な肥料の場合もある。"),
    ("自転車を雨から守って保管する", "屋根のある駐輪場や防水カバーで車体を濡らさない。", "雨天でも滑りにくい自転車用ブレーキを選ぶ。"),
    ("古い録音の雑音を減らす", "無音区間を参考にノイズ除去を行い、声の成分を残す。", "録音ファイルを別のフォルダーへ移動する。"),
    ("陶器のひび割れを修復する伝統技法", "漆で割れた器を接合し、継ぎ目に金粉を施す金継ぎ。", "陶器に新しい釉薬をかけて焼き直す。"),
    ("道具を共有する仕組み", "必要なときだけ貸し出す工具図書館を運営する。", "各家庭が同じ工具を一式買いそろえる。"),
    ("曲の静かな部分から盛り上げる編曲", "楽器や音の層を徐々に足し、音量と密度を変化させる。", "すべての楽器を最初から同じ音量で鳴らす。"),
    ("古い建物を壊さず別用途で使う", "既存の構造を残し、倉庫を交流施設へ転用する。", "古い建物を取り壊して同じ場所に新築する。"),
]
KINDS = {"explicit", "explicit_reaction", "self_report", "experience_report"}
CHUNK = 360
OVERLAP = 60

LABELS = {"evidence":"根拠","axis":"価値観の軸","observation":"観測","hypothesis":"仮説","tension":"葛藤","trajectory":"変遷","role_model":"ロールモデル","role_aspect":"参考側面","unknown":"未解明","exploration":"探索"}
LINK_KEYS = {"evidence","evidenceRefs","axes","aspectLinks","questionRefs","counterEvidenceRefs","axisId","roleModelId","supersedes","axisKey"}
REPRESENTATION = "typed-record-v2"
CANARIES = ["図書館で本を借りる手続き","A bicycle needs regular maintenance.","窓の断熱で熱の損失を減らす。"]

def provenance(r):
    if r["kind"] == "evidence":
        k = r["data"]["evidenceKind"]
        return "owner-evidence" if k in KINDS else "hypothesis" if k == "agent_hypothesis" else "reference"
    if r["kind"] == "hypothesis":
        return "hypothesis"
    return "open-question" if r["kind"] in ("unknown","exploration","tension") else "model-record"

def chunks(doc):
    if not isinstance(doc.get("records"), list) or not doc["records"]:
        raise ValueError("Expected complete Self Model records")
    by = {r["id"]:r for r in doc["records"]}
    if len(by) != len(doc["records"]):
        raise ValueError("Duplicate records")
    out = []
    for r in doc["records"]:
        d = r["data"]
        lines = ["種別: "+LABELS[r["kind"]],"根拠区分: "+provenance(r)]
        for id_ in [d.get("axisId"),d.get("roleModelId"),*d.get("axes",[])]:
            label = by.get(id_,{}).get("data",{}).get("label")
            if label:
                lines.append("関連概念: "+label)
        for k in sorted(d):
            if k in LINK_KEYS or (r["kind"] == "trajectory" and k == "source"):
                continue
            value = d[k] if isinstance(d[k],str) else json.dumps(d[k],ensure_ascii=False,sort_keys=True,separators=(",",":"),allow_nan=False)
            lines.append(k+": "+value)
        s = "\n".join(lines)
        for start in range(0,len(s),CHUNK-OVERLAP):
            end = min(start+CHUNK,len(s))
            value = s[start:end]
            out.append({"id":f'{r["id"]}:{start}',"recordId":r["id"],"start":start,"end":end,"text":value,"sha256":hashlib.sha256(value.encode()).hexdigest(),"recordKind":r["kind"],"evidenceKind":d.get("evidenceKind") if r["kind"]=="evidence" else None,"provenance":provenance(r),"verbatim":r["kind"]=="evidence" and d.get("verbatim") is True})
            if end==len(s):
                break
    return out

def prepared_chunks(doc):
    # Production JS is authoritative for canonical formatting; verify the streamed bytes and record coverage.
    rows = doc.get("preparedChunks")
    if rows is None:
        return chunks(doc)
    by = {r["id"]:r for r in doc["records"]}
    if not rows or len(rows)>1500 or len({r["id"] for r in rows})!=len(rows) or {r["recordId"] for r in rows}!=set(by):
        raise ValueError("Incomplete prepared chunks")
    for row in rows:
        r=by[row["recordId"]]
        if row["recordKind"]!=r["kind"] or row["provenance"]!=provenance(r) or hashlib.sha256(row["text"].encode()).hexdigest()!=row["sha256"]:
            raise ValueError("Prepared chunk mismatch")
    return rows

def check_vectors(v, n, dim):
    import numpy as np
    v = np.asarray(v, dtype=np.float32)
    if v.shape != (n, dim) or not np.isfinite(v).all():
        raise ValueError("Invalid embedding output")
    lengths = np.linalg.norm(v, axis=1)
    if not np.allclose(lengths, 1, atol=0.002):
        raise ValueError("Embedding must be normalized")
    return v

def scores(q, docs, expected):
    import numpy as np
    order = np.argsort(-(q @ docs.T), axis=1, kind="stable")
    ranks = [int(np.where(row == target)[0][0])+1 for row,target in zip(order, expected)]
    return {"recall_at_1": sum(r==1 for r in ranks)/len(ranks),
            "recall_at_3": sum(r<=3 for r in ranks)/len(ranks),
            "mrr": sum(1/r for r in ranks)/len(ranks)}

from functools import lru_cache

@lru_cache(maxsize=1)
def encoder(name):
    import torch
    from sentence_transformers import SentenceTransformer
    mid, revision, dim = MODELS[name]
    torch.set_num_threads(min(4, os.cpu_count() or 1))
    model = SentenceTransformer(mid, revision=revision, device="cpu", trust_remote_code=False,
                                model_kwargs={"torch_dtype": torch.float32})
    model.eval()
    def encode(text, role):
        kwargs = dict(normalize_embeddings=True, convert_to_numpy=True, batch_size=8, show_progress_bar=False)
        if name == "gemma2":
            kwargs["prompt_name"] = "SearchQuery" if role=="query" else "Document"
        elif name == "ruri":
            text = [("検索クエリ: " if role=="query" else "検索文書: ") + t for t in text]
        else:
            text = [("query: " if role=="query" else "passage: ") + t for t in text]
        # No silent truncation: fixed chunks are well below model limits for typical Japanese text,
        # but check the actual tokenizer, including room for a retrieval prompt.
        tokenizer = model.tokenizer
        if any(len(tokenizer.encode(t, add_special_tokens=True)) + 32 > model.max_seq_length for t in text):
            raise ValueError("Input exceeds model token limit; split the source further")
        with torch.inference_mode():
            return check_vectors(model.encode(text, **kwargs), len(text), dim)
    return encode

def benchmark(name):
    import importlib.metadata as md
    queries = [c[0] for c in CASES]
    docs = [d for c in CASES for d in c[1:]]
    begin = time.monotonic()
    encode = encoder(name)
    load = time.monotonic()-begin
    begin = time.monotonic()
    dv = encode(docs,"document")
    qv = encode(queries,"query")
    seconds = time.monotonic()-begin
    # Test duplicate semantic input for numerical consistency, without requiring a ranking winner.
    same = encode([docs[0],docs[0]],"document")
    if float(same[0]@same[1]) < 0.999:
        raise ValueError("Duplicate input consistency failure")
    return {"model": name, "revision": MODELS[name][1], "dimension": MODELS[name][2],
            "cases":len(CASES), **scores(qv,dv,list(range(0,len(docs),2))),
            "load_seconds":round(load,2),"encode_seconds":round(seconds,2),
            "packages":{p:md.version(p) for p in ("torch","transformers","sentence-transformers")}}

def build_index(doc, prior, name):
    rows = prepared_chunks(doc)
    mid, revision, dim = MODELS[name]
    identity = {"model":mid,"revision":revision,"dimension":dim,"role":"document",
                "normalized":True,"chunkSize":CHUNK,"overlap":OVERLAP,"representation":REPRESENTATION}
    old = {}
    if prior and prior.get("schemaVersion")==2 and prior.get("embedding") == identity:
        for row in prior["rows"]:
            old[row["sha256"]] = check_vectors([row["vector"]],1,dim)[0].tolist()
    missing = {r["sha256"]:r["text"] for r in rows if r["sha256"] not in old}
    if missing:
        encode = encoder(name)
        values = encode(list(missing.values()),"document")
        old.update(zip(missing,values.tolist()))
    # Save references + vectors, not a duplicate copy of private source text.
    result = {"schemaVersion":2,"embedding":identity,"sourceRevision":doc.get("revision"),
              "rows":[{**{k:v for k,v in r.items() if k!="text"},"vector":old[r["sha256"]]} for r in rows]}
    return result, len(missing)

def run_actions():
    import sys
    import numpy as np
    if (os.environ.get("GITHUB_ACTIONS") != "true" or
            os.environ.get("GITHUB_REPOSITORY") != "nomuonji/my-portal" or
            os.environ.get("GITHUB_REF") != "refs/heads/main" or
            os.environ.get("GITHUB_EVENT_NAME") not in ("push", "workflow_dispatch")):
        raise SystemExit("Dedicated production runner required")
    payload = json.load(sys.stdin)
    result, missing = build_index(payload["source"], payload.get("prior"), DEFAULT_MODEL)
    v = check_vectors([r["vector"] for r in result["rows"]], len(result["rows"]), MODELS[DEFAULT_MODEL][2])
    centered = v - v.mean(axis=0)
    u, s, _ = np.linalg.svd(centered, full_matrices=False)
    xy = np.zeros((len(v), 2))
    xy[:, :min(2,len(s))] = u[:, :2] * s[:2]
    import base64
    for i,row in enumerate(result["rows"]):
        row["vector"] = base64.b64encode(v[i].astype("<f4").tobytes()).decode("ascii")
        row["x"], row["y"] = map(float,xy[i])
    canaries = encoder(DEFAULT_MODEL)(CANARIES,"query")
    result["canaries"] = [base64.b64encode(x.astype("<f4").tobytes()).decode("ascii") for x in canaries]
    # Stdout is a private pipe to the Node runner, never a workflow log.
    json.dump(result,sys.stdout,allow_nan=False,separators=(",",":"))

def run_private(args):
    if os.environ.get("GITHUB_ACTIONS"):
        raise SystemExit("Private Self Model inputs are prohibited on GitHub Actions; use an owner-controlled local environment.")
    src = Path(args.input).expanduser()
    target = Path(args.output).expanduser()
    if target.resolve()==src.resolve():
        raise ValueError("Output cannot overwrite source")
    # Do not place private results under any git worktree.
    if any((p/".git").exists() for p in [target.resolve().parent,*target.resolve().parents]):
        raise ValueError("Output must be outside a Git worktree")
    doc = json.loads(src.read_text(encoding="utf-8"))
    prior = json.loads(target.read_text(encoding="utf-8")) if target.exists() else None
    result, missing_count = build_index(doc, prior, args.model)
    target.parent.mkdir(parents=True,exist_ok=True)
    import tempfile
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=target.parent, delete=False) as f:
        tmp = Path(f.name)
        try:
            os.chmod(tmp,0o600)
            json.dump(result,f,ensure_ascii=False,allow_nan=False)
            f.flush()
            os.fsync(f.fileno())
        except BaseException:
            tmp.unlink(missing_ok=True)
            raise
    try:
        os.replace(tmp,target)
    finally:
        tmp.unlink(missing_ok=True)
    print(f"records: {len(result['rows'])}, new unique chunks: {missing_count}")
    return result

def validated_rows(source, index):
    """Rejoin only exact matching source chunks. Reject stale or incompatible exports."""
    doc = json.loads(Path(source).expanduser().read_text(encoding="utf-8"))
    result = json.loads(Path(index).expanduser().read_text(encoding="utf-8"))
    meta = result.get("embedding", {})
    name = next((k for k,v in MODELS.items() if list(v)==[meta.get("model"),meta.get("revision"),meta.get("dimension")]), None)
    if result.get("schemaVersion")!=2 or meta.get("representation")!=REPRESENTATION or name is None or not meta.get("normalized") or meta.get("role")!="document" or meta.get("chunkSize")!=CHUNK or meta.get("overlap")!=OVERLAP:
        raise ValueError("Unknown embedding model or incompatible schema")
    original = chunks(doc)
    byid = {r["id"]:r for r in result["rows"]}
    if len(byid)!=len(result["rows"]) or set(byid)!={r["id"] for r in original} or doc.get("revision")!=result.get("sourceRevision"):
        raise ValueError("Source revision/record IDs do not match; run embed again")
    rows = []
    for row in original:
        found = byid[row["id"]]
        if any(found.get(k)!=row[k] for k in ("recordId","start","end","sha256","verbatim","recordKind","evidenceKind","provenance")):
            raise ValueError("Source text has changed; run embed again")
        rows.append({**row,"vector":found["vector"]})
    vectors = check_vectors([r["vector"] for r in rows],len(rows),meta["dimension"])
    return name, rows, vectors

def run_search(args):
    if os.environ.get("GITHUB_ACTIONS"):
        raise SystemExit("Private search is not permitted in GitHub Actions.")
    import numpy as np
    name, rows, vectors = validated_rows(args.input,args.index)
    q = encoder(name)([args.query],"query")[0]
    for i in np.argsort(-(vectors@q))[:10]:
        r=rows[int(i)]
        print(f'{r["recordId"]} [{float(vectors[i]@q):.3f}] {r["text"]}')

def run_view(args):
    if os.environ.get("GITHUB_ACTIONS"):
        raise SystemExit("Private visualization is not permitted in GitHub Actions.")
    import numpy as np
    name, rows, vectors = validated_rows(args.input,args.index)
    # Create the report only under an explicit local path, never in a Git worktree.
    target = Path(args.output).expanduser().resolve()
    if target in (Path(args.input).expanduser().resolve(),Path(args.index).expanduser().resolve()):
        raise ValueError("Report cannot overwrite source or index")
    if any((p/".git").exists() for p in target.parents):
        raise ValueError("Report must be outside a Git worktree")
    centered=vectors-vectors.mean(axis=0)
    u,s,_=np.linalg.svd(centered,full_matrices=False)
    xy=np.zeros((len(rows),2))
    k=min(2,len(s))
    xy[:,:k]=u[:,:k]*s[:k]
    # Cosine similarity is based on the full dimensional vectors, not projected points.
    similarities=vectors@vectors.T
    payload=[]
    for i,row in enumerate(rows):
        near=[{"i":int(j),"score":float(similarities[i,j])} for j in np.argsort(-similarities[i]) if i!=j][:10]
        payload.append({"id":row["id"],"recordId":row["recordId"],"recordKind":row["recordKind"],"provenance":row["provenance"],"text":row["text"],"verbatim":row["verbatim"],"x":float(xy[i,0]),"y":float(xy[i,1]),"near":near})
    encoded=json.dumps({"model":MODELS[name][0],"points":payload},ensure_ascii=False,allow_nan=False).replace("<","\\u003c").replace(">","\\u003e").replace("&","\\u0026")
    template = (Path(__file__).resolve().parent.parent/"public"/"self-model-embedding.html").read_text(encoding="utf-8")
    marker='{"model":null,"points":[]}'
    if template.count(marker)!=1:
        raise ValueError("Report template missing or ambiguous")
    target.parent.mkdir(parents=True,exist_ok=True)
    # Exclusive creation via a private temp file and atomic replacement.
    import tempfile
    with tempfile.NamedTemporaryFile(mode="w",encoding="utf-8",dir=target.parent,delete=False) as f:
        tmp=Path(f.name)
        try:
            os.chmod(tmp,0o600)
            f.write(template.replace(marker,encoded))
            f.flush()
            os.fsync(f.fileno())
        except BaseException:
            tmp.unlink(missing_ok=True)
            raise
    try:
        os.replace(tmp,target)
    finally:
        tmp.unlink(missing_ok=True)
    print(f"Local map: {target}")
    if getattr(args,"open",False):
        import webbrowser
        webbrowser.open(target.as_uri())

def run_gui():
    """Owner-only file chooser; no web service or cloud API."""
    if os.environ.get("GITHUB_ACTIONS"):
        raise SystemExit("Private GUI is not permitted in GitHub Actions.")
    import tkinter as tk
    from tkinter import filedialog, messagebox
    from types import SimpleNamespace
    root=tk.Tk()
    root.withdraw()
    src=filedialog.askopenfilename(title="My Portal 自己モデルのJSONを選択",filetypes=[("JSON","*.json")])
    if not src:
        root.destroy()
        return
    dest=filedialog.askdirectory(title="非公開の保存フォルダを選択（Gitや同期フォルダ以外）")
    if not dest:
        root.destroy()
        return
    index=str(Path(dest)/"worldview-embeddings.json")
    report=str(Path(dest)/"worldview-map.html")
    try:
        run_private(SimpleNamespace(input=src,output=index,model=DEFAULT_MODEL))
        run_view(SimpleNamespace(input=src,index=index,output=report,open=True))
        messagebox.showinfo("完了","思想マップを作成しました。HTMLとベクトルJSONは私的データを含むので公開しないでください。")
    except Exception as exc:
        messagebox.showerror("処理に失敗",str(exc))
        raise
    finally:
        root.destroy()

def main():
    parser=argparse.ArgumentParser()
    sub=parser.add_subparsers(dest="command",required=True)
    b=sub.add_parser("benchmark")
    b.add_argument("--model",choices=MODELS,required=True)
    p=sub.add_parser("embed")
    p.add_argument("--model",choices=MODELS,default=DEFAULT_MODEL)
    p.add_argument("--input",required=True)
    p.add_argument("--output",required=True)
    search=sub.add_parser("search")
    search.add_argument("--input",required=True)
    search.add_argument("--index",required=True)
    search.add_argument("--query",required=True)
    view=sub.add_parser("view")
    view.add_argument("--input",required=True)
    view.add_argument("--index",required=True)
    view.add_argument("--output",required=True)
    view.add_argument("--open",action="store_true")
    sub.add_parser("gui")
    sub.add_parser("actions-sync")
    a=parser.parse_args()
    if a.command=="benchmark":
        print(json.dumps(benchmark(a.model),ensure_ascii=False))
    elif a.command=="embed":
        run_private(a)
    elif a.command=="search":
        run_search(a)
    elif a.command=="view":
        run_view(a)
    elif a.command=="actions-sync":
        run_actions()
    else:
        run_gui()

if __name__=="__main__":
    main()
