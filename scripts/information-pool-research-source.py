#!/usr/bin/env python3
"""Prepare a provenance-bearing source metadata batch for the private information pool.

This never downloads source bodies or embeds them. It creates a local batch,
and uploads only with --write and an existing authorized HF_TOKEN.
"""
import argparse
import hashlib
import importlib.util
import json
import os
import re
import tempfile
from pathlib import Path
from urllib.parse import urlparse

_spec = importlib.util.spec_from_file_location(
    "pool_search", Path(__file__).with_name("information-pool-private-search.py"))
search = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(search)

def source_rows(manifest):
    if not isinstance(manifest, list) or not manifest:
        raise ValueError("expected nonempty source manifest array")
    rows = []
    seen = set()
    required = ("title", "summary", "source_url", "source_revision", "license", "access")
    for item in manifest:
        if not isinstance(item, dict) or any(not isinstance(item.get(k), str) or not item[k].strip() for k in required):
            raise ValueError("missing source metadata")
        if set(item) - set(required) - {"domains", "attribution", "uses"}:
            raise ValueError("unexpected field; source bodies are not accepted")
        u = urlparse(item["source_url"])
        if u.scheme != "https" or not u.hostname or u.username or u.password:
            raise ValueError("expected HTTPS source URL without credentials")
        domains = item.get("domains")
        if not isinstance(domains, list) or not domains or any(not isinstance(x, str) or not x.strip() for x in domains):
            raise ValueError("missing research domains")
        access = item["access"]
        if access not in {"reference_only", "licensed_extract", "licensed_full"}:
            raise ValueError("invalid source access classification")
        if access != "reference_only" and (item["license"].lower() in {"unknown", "unverified"} or not isinstance(item.get("attribution"), str) or not item["attribution"].strip()):
            raise ValueError("licensed source requires explicit license and attribution")
        if any(k in item and not isinstance(item[k], str) for k in ("attribution", "uses")):
            raise ValueError("expected string metadata")
        identity = json.dumps([item["source_url"], item["source_revision"]], ensure_ascii=False, separators=(",", ":"))
        ident = "source:" + hashlib.sha256(identity.encode()).hexdigest()
        if ident in seen:
            raise ValueError("duplicate source revision")
        seen.add(ident)
        rows.append({**item, "id": ident, "classification": "external_research_asset",
                     "approved_goldmine": False, "embedded_content": "metadata_only",
                     "embedding_text": " | ".join([item["title"], item["summary"], ", ".join(domains), item.get("uses", "")])})
    return rows

def prepare(rows, folder, encode):
    import numpy as np
    import pyarrow as pa
    import pyarrow.parquet as pq
    v = np.asarray(encode(["passage: " + row["embedding_text"] for row in rows]), dtype=np.float32)
    if v.shape != (len(rows), search.DIM) or not np.isfinite(v).all() or not np.allclose(np.linalg.norm(v, axis=1), 1, atol=1e-4, rtol=0):
        raise ValueError("invalid encoder output")
    folder.mkdir(parents=True, exist_ok=False)
    (folder / "observations.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")
    pq.write_table(pa.table({"id": [r["id"] for r in rows], "embedding": pa.array(v.tolist(), type=pa.list_(pa.float32(), search.DIM))}), folder / "vectors.parquet")
    (folder / "receipt.json").write_text(json.dumps({"schema_version": 1, "classification": "external_research_asset",
        "embedding_model": search.MODEL, "model_revision": search.MODEL_REV, "dimension": search.DIM,
        "vector_rows": len(rows), "embedded_content": "metadata_only"}, indent=2) + "\n", encoding="utf-8")
    search.read_batch("research-assets/prepare", lambda p: folder / Path(p).name)

def upload(folder, batch):
    from huggingface_hub import HfApi, CommitOperationAdd, hf_hub_download
    token = os.environ.get("HF_TOKEN")
    if not token:
        raise RuntimeError("existing authorized HF_TOKEN required")
    api = HfApi(token=token)
    info = api.repo_info(search.REPO, repo_type="dataset")
    if not info.private or not info.sha:
        raise ValueError("expected existing private pool")
    prefix = "research-assets/" + batch
    paths = api.list_repo_files(search.REPO, repo_type="dataset", revision=info.sha)
    if any(p.startswith(prefix + "/") for p in paths):
        raise ValueError("batch exists; refusing overwrite")
    incoming = {json.loads(line)["id"] for line in (folder / "observations.jsonl").read_text(encoding="utf-8").splitlines()}
    for p in paths:
        if p.endswith("/observations.jsonl") and p.startswith(("goldmine/", "market-signals/", "research-assets/")):
            existing = Path(hf_hub_download(search.REPO, p, repo_type="dataset", revision=info.sha, token=token))
            if incoming & {json.loads(line)["id"] for line in existing.read_text(encoding="utf-8").splitlines() if line.strip()}:
                raise ValueError("source ID already in pool")
    commit = api.create_commit(repo_id=search.REPO, repo_type="dataset", parent_commit=info.sha,
        commit_message="Add source metadata research batch",
        operations=[CommitOperationAdd(path_in_repo=prefix + "/" + n, path_or_fileobj=str(folder / n)) for n in sorted(search.FILES)])
    for n in search.FILES:
        p = Path(hf_hub_download(search.REPO, prefix + "/" + n, repo_type="dataset", revision=commit.oid, token=token))
        if p.read_bytes() != (folder / n).read_bytes():
            raise ValueError("readback mismatch")
    print(json.dumps({"saved": True, "revision": commit.oid, "batch": prefix, "rows": len(incoming)}))

def self_test():
    import numpy as np
    src = {"title":"Synthetic source","summary":"Metadata, not content","source_url":"https://example.invalid/data",
           "source_revision":"v1","license":"unverified","access":"reference_only","domains":["learning"]}
    rows = source_rows([src])
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp) / "out"
        prepare(rows, folder, lambda texts: np.eye(len(texts), search.DIM, dtype=np.float32))
        assert rows[0]["embedded_content"] == "metadata_only"
        assert rows[0]["approved_goldmine"] is False
        assert "Synthetic source" in rows[0]["embedding_text"]
    for case in ([src, src], [{**src,"raw_text":"not accepted"}], [{**src,"access":"licensed_full"}],
                 [{**src,"domains":[]}], [{**src,"source_url":"https://user:secret@example.invalid/data"}]):
        try:
            source_rows(case)
        except ValueError:
            pass
        else:
            raise AssertionError("invalid manifest accepted")
    print("research source preparation self-test PASS")

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test", action="store_true")
    p.add_argument("--manifest", type=Path, help="Private local JSON array of source metadata")
    p.add_argument("--output", type=Path)
    p.add_argument("--batch")
    p.add_argument("--write", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
        return
    if not args.manifest or not args.output or not args.batch or not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,79}", args.batch):
        p.error("--manifest, --output and safe --batch are required")
    if os.environ.get("GITHUB_ACTIONS") == "true":
        p.error("real source preparation/upload is local only")
    if args.write and not os.environ.get("HF_TOKEN"):
        p.error("existing authorized HF_TOKEN required for --write")
    rows = source_rows(json.loads(args.manifest.read_text(encoding="utf-8")))
    from sentence_transformers import SentenceTransformer
    model = SentenceTransformer(search.MODEL, revision=search.MODEL_REV, device="cpu")
    prepare(rows, args.output, lambda texts: model.encode(texts, normalize_embeddings=True))
    if args.write:
        upload(args.output, args.batch)
    else:
        print(json.dumps({"saved":False,"prepared_rows":len(rows),"output":str(args.output)}))

if __name__ == "__main__":
    main()
