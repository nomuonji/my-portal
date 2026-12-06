"""Offline-inference embedding CLI and public synthetic retrieval benchmark.
Never pass a private export to CI. No network inference or upload.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import time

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

def chunks(doc):
    if not isinstance(doc.get("records"), list):
        raise ValueError("Expected a Self Model export with records")
    out = []
    for r in doc["records"]:
        d = r.get("data", {})
        if r.get("kind") != "evidence" or d.get("evidenceKind") not in KINDS:
            continue
        s = d.get("statement")
        if not isinstance(s, str) or not s.strip():
            continue
        for start in range(0, len(s), CHUNK-OVERLAP):
            end = min(start+CHUNK, len(s))
            value = s[start:end]
            out.append({"id": f'{r["id"]}:{start}', "recordId": r["id"], "start": start,
                        "end": end, "text": value, "sha256": hashlib.sha256(value.encode()).hexdigest(),
                        "verbatim": d.get("verbatim") is True})
            if end == len(s):
                break
    if not out:
        raise ValueError("No owner evidence")
    return out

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
    rows = chunks(doc)
    name = args.model
    mid, revision, dim = MODELS[name]
    identity = {"model":mid,"revision":revision,"dimension":dim,"role":"document",
                "normalized":True,"chunkSize":CHUNK,"overlap":OVERLAP}
    old = {}
    if target.exists():
        prior = json.loads(target.read_text(encoding="utf-8"))
        if prior.get("embedding") == identity:
            for row in prior["rows"]:
                old[row["sha256"]] = check_vectors([row["vector"]],1,dim)[0].tolist()
    missing = {r["sha256"]:r["text"] for r in rows if r["sha256"] not in old}
    if missing:
        encode = encoder(name)
        values = encode(list(missing.values()),"document")
        old.update(zip(missing,values.tolist()))
    # Save references + vectors, not a duplicate copy of private source text.
    result = {"schemaVersion":1,"embedding":identity,"sourceRevision":doc.get("revision"),
              "rows":[{**{k:v for k,v in r.items() if k!="text"},"vector":old[r["sha256"]]} for r in rows]}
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
    print(f"records: {len(rows)}, new unique chunks: {len(missing)}")

def main():
    parser=argparse.ArgumentParser()
    sub=parser.add_subparsers(dest="command",required=True)
    b=sub.add_parser("benchmark")
    b.add_argument("--model",choices=MODELS,required=True)
    p=sub.add_parser("embed")
    p.add_argument("--model",choices=MODELS,required=True)
    p.add_argument("--input",required=True)
    p.add_argument("--output",required=True)
    a=parser.parse_args()
    if a.command=="benchmark":
        print(json.dumps(benchmark(a.model),ensure_ascii=False))
    else:
        run_private(a)

if __name__=="__main__":
    main()
