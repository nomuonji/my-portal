#!/usr/bin/env python3
"""Read-only revision-pinned search of private evidence. Ranks are leads, not approvals."""
import argparse
import json
import os
from pathlib import Path

REPO = "nomuonji/information-pool"
MODEL = "intfloat/multilingual-e5-small"
MODEL_REV = "614241f622f53c4eeff9890bdc4f31cfecc418b3"
DIM = 384
FILES = {"observations.jsonl", "vectors.parquet", "receipt.json"}

def discover(paths):
    groups = {}
    for path in paths:
        if path.startswith(("goldmine/", "market-signals/", "research-assets/")):
            prefix, _, name = path.rpartition("/")
            if name in FILES:
                groups.setdefault(prefix, set()).add(name)
    if not groups or any(names != FILES for names in groups.values()):
        raise ValueError("empty pool or incomplete batch")
    return sorted(groups)

def read_batch(prefix, read):
    import numpy as np
    import pyarrow.parquet as pq
    receipt = json.loads(read(prefix + "/receipt.json").read_text(encoding="utf-8"))
    model = receipt.get("embedding_model", receipt.get("model"))
    if ("model" in receipt and receipt["model"] != model) or (
        model, receipt.get("model_revision"), receipt.get("dimension")
    ) != (MODEL, MODEL_REV, DIM):
        raise ValueError("incompatible embedding space: " + prefix)
    rows = [json.loads(line) for line in read(prefix + "/observations.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]
    ids = [r["id"] for r in rows]
    if not ids or any(not isinstance(i, str) or not i for i in ids) or len(set(ids)) != len(ids):
        raise ValueError("empty or duplicate observation IDs: " + prefix)
    if type(receipt.get("vector_rows")) is not int or len(ids) != receipt["vector_rows"] or any(
        key in receipt and receipt[key] != len(ids) for key in ("rows", "retained")
    ):
        raise ValueError("receipt count mismatch: " + prefix)
    table = pq.read_table(read(prefix + "/vectors.parquet"))
    vec_ids = table["id"].to_pylist()
    if len(vec_ids) != len(ids) or len(set(vec_ids)) != len(ids) or set(vec_ids) != set(ids):
        raise ValueError("vector ID mismatch: " + prefix)
    v = np.asarray(table["embedding"].to_pylist(), dtype=np.float32)
    if v.shape != (len(ids), DIM) or not np.isfinite(v).all() or not np.allclose(np.linalg.norm(v, axis=1), 1, atol=1e-4, rtol=0):
        raise ValueError("invalid vectors: " + prefix)
    by_id = dict(zip(ids, rows))
    ordered = [by_id[i] for i in vec_ids]
    for row in ordered:
        if prefix.startswith("goldmine/"):
            if row.get("eligibility") != "research_only":
                raise ValueError("unexpected comparable eligibility: " + prefix)
        elif prefix.startswith("market-signals/"):
            if row.get("classification") != "market_signal_only" or row.get("approved_goldmine") is not False:
                raise ValueError("unexpected market signal eligibility: " + prefix)
        else:
            domains = row.get("domains")
            if (row.get("classification") != "external_research_asset"
                or row.get("approved_goldmine") is not False
                or not isinstance(domains, list) or not domains
                or any(not isinstance(d, str) or not d.strip() for d in domains)
                or any(not isinstance(row.get(k), str) or not row[k].strip()
                       for k in ("title", "source_url", "source_revision", "license", "embedding_text"))
                or row.get("access") not in {"reference_only", "licensed_extract", "licensed_full"}):
                raise ValueError("invalid research asset provenance or eligibility: " + prefix)
            if row["access"] == "reference_only" and row.get("embedded_content") != "metadata_only":
                raise ValueError("reference-only asset must embed metadata only: " + prefix)
    return ordered, v, receipt

def read_pool(paths, read):
    import numpy as np
    records, matrices, batches, seen = [], [], [], set()
    for prefix in discover(paths):
        rows, v, receipt = read_batch(prefix, read)
        ids = {r["id"] for r in rows}
        if seen & ids:
            raise ValueError("duplicate IDs across batches")
        seen.update(ids)
        records.extend((prefix, row) for row in rows)
        matrices.append(v)
        batches.append({"batch": prefix, "rows": len(rows), "receipt": receipt})
    return records, np.concatenate(matrices, axis=0), batches

def rank(records, v, q, k, batch=None, domain=None):
    import numpy as np
    q = np.asarray(q, dtype=np.float32)
    if not 1 <= k <= 100 or q.shape != (DIM,) or not np.isfinite(q).all() or not np.isclose(np.linalg.norm(q), 1, atol=1e-4, rtol=0):
        raise ValueError("invalid query vector or k")
    scores = v @ q
    indices = [i for i, (prefix, _) in enumerate(records) if (batch is None or prefix == batch) and (domain is None or domain in records[i][1].get("domains", []))]
    if not indices:
        raise ValueError("unknown or empty batch")
    selected = sorted(indices, key=lambda i: (-float(scores[i]), records[i][1]["id"]))[:k]
    return [{"batch": records[i][0], "cosine": float(scores[i]), "observation": records[i][1]} for i in selected]

def load_private(revision):
    from huggingface_hub import HfApi, hf_hub_download
    token = os.environ.get("HF_TOKEN")
    if not token:
        raise RuntimeError("HF_TOKEN required")
    api = HfApi(token=token)
    info = api.repo_info(REPO, repo_type="dataset", revision=revision)
    if not info.private or not info.sha:
        raise ValueError("expected private revision")
    pinned = info.sha
    paths = api.list_repo_files(REPO, repo_type="dataset", revision=pinned)
    def read(path):
        return Path(hf_hub_download(REPO, path, repo_type="dataset", revision=pinned, token=token))
    return pinned, *read_pool(paths, read)

def self_test():
    import tempfile
    import numpy as np
    import pyarrow as pa
    import pyarrow.parquet as pq
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        a, b = "goldmine/solo-v1", "market-signals/pledge"
        unit = np.eye(2, DIM, dtype=np.float32)
        def put(prefix, rows, ids, v, model_key="embedding_model", **patch):
            folder = root / prefix
            folder.mkdir(parents=True, exist_ok=True)
            (folder / "observations.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows))
            (folder / "receipt.json").write_text(json.dumps({model_key: MODEL, "model_revision": MODEL_REV, "dimension": DIM, "vector_rows": len(rows), **patch}))
            pq.write_table(pa.table({"id": ids, "embedding": pa.array(v.tolist(), type=pa.list_(pa.float32(), DIM))}), folder / "vectors.parquet")
        ar = [{"id": "a", "eligibility": "research_only"}, {"id": "b", "eligibility": "research_only"}]
        br = [{"id": "c", "classification": "market_signal_only", "approved_goldmine": False, "payment_kind": "unrealized_pledge"}]
        put(a, ar, ["b", "a"], unit)
        put(b, br, ["c"], unit[:1], model_key="model")
        paths = [str(p.relative_to(root)) for p in root.rglob("*") if p.is_file()]
        def load():
            return read_pool(paths, lambda path: root / path)
        records, matrix, batches = load()
        assert [r["observation"]["id"] for r in rank(records, matrix, unit[0], 3)] == ["b", "c", "a"]
        assert rank(records, matrix, unit[0], 1, b)[0]["observation"]["payment_kind"] == "unrealized_pledge"
        assert sum(x["rows"] for x in batches) == 3
        def rejects(fn, match):
            try:
                fn()
            except ValueError as e:
                assert match in str(e), str(e)
            else:
                raise AssertionError("expected rejection: " + match)
        rejects(lambda: discover(paths[:-1]), "incomplete")
        rejects(lambda: rank(records, matrix, np.zeros(DIM), 3), "invalid query")
        rejects(lambda: rank(records, matrix, unit[0], 3, "unknown"), "unknown")
        put(b, br, ["wrong"], unit[:1], model_key="model")
        rejects(load, "vector ID mismatch")
        put(b, br, ["c"], unit[:1] * 2, model_key="model")
        rejects(load, "invalid vectors")
        put(b, br, ["c"], unit[:1] * np.nan, model_key="model")
        rejects(load, "invalid vectors")
        put(b, br, ["c"], unit[:1], model_key="model", model_revision="wrong")
        rejects(load, "incompatible")
        put(b, br, ["c"], unit[:1], model_key="model", vector_rows=2)
        rejects(load, "receipt count")
        put(b, [{**br[0], "id": "a"}], ["a"], unit[:1], model_key="model")
        rejects(load, "across batches")
        put(b, [{**br[0], "approved_goldmine": True}], ["c"], unit[:1], model_key="model")
        rejects(load, "eligibility")
        put(b, br, ["c"], unit[:1], model_key="model")
        asset_prefix = "research-assets/synthetic-v1"
        asset = {"id": "r", "classification": "external_research_asset", "approved_goldmine": False,
                 "domains": ["learning", "humor"], "title": "Synthetic reference",
                 "source_url": "https://example.invalid/source", "source_revision": "v1",
                 "license": "unverified", "embedding_text": "Source description",
                 "access": "reference_only", "embedded_content": "metadata_only"}
        put(asset_prefix, [asset], ["r"], unit[:1])
        paths = [str(p.relative_to(root)) for p in root.rglob("*") if p.is_file()]
        records, matrix, batches = load()
        assert len(records) == 4
        assert rank(records, matrix, unit[0], 3, domain="learning")[0]["observation"]["id"] == "r"
        rejects(lambda: rank(records, matrix, unit[0], 3, domain="unknown"), "unknown")
        put(asset_prefix, [{**asset, "embedded_content": "raw"}], ["r"], unit[:1])
        rejects(load, "metadata only")
        put(asset_prefix, [{**asset, "license": ""}], ["r"], unit[:1])
        rejects(load, "provenance")
        put(asset_prefix, [{**asset, "approved_goldmine": True}], ["r"], unit[:1])
        rejects(load, "eligibility")
    print("private-pool synthetic Parquet checks PASS")

def main():
    p = argparse.ArgumentParser(description=__doc__)
    modes = p.add_mutually_exclusive_group(required=True)
    modes.add_argument("--self-test", action="store_true")
    modes.add_argument("--validate", action="store_true")
    modes.add_argument("--query")
    p.add_argument("--revision")
    p.add_argument("--batch")
    p.add_argument("--domain", help="Filter research assets by exact declared domain")
    p.add_argument("-k", type=int, default=8)
    args = p.parse_args()
    if args.self_test:
        self_test()
        return
    if args.query is not None and (not args.query.strip() or not 1 <= args.k <= 100):
        p.error("query must be nonempty and k between 1 and 100")
    if args.query is not None and os.environ.get("GITHUB_ACTIONS") == "true":
        p.error("queries are local only; CI may validate aggregate counts")
    revision, records, v, batches = load_private(args.revision)
    summary = {"revision": revision, "total_rows": len(records), "batches": [{"batch": b["batch"], "rows": b["rows"]} for b in batches], "model": MODEL, "model_revision": MODEL_REV, "dimension": DIM}
    if args.validate:
        print(json.dumps(summary))
        return
    from sentence_transformers import SentenceTransformer
    model = SentenceTransformer(MODEL, revision=MODEL_REV, device="cpu")
    q = model.encode("query: " + args.query, normalize_embeddings=True)
    matching_batches = {prefix for prefix, row in records if (args.batch is None or prefix == args.batch) and (args.domain is None or args.domain in row.get("domains", []))}
    result = {**summary, "query": args.query, "domain": args.domain, "notice": "Cosine is descriptive; source-level and observation-level ranks are not directly comparable. Not payment, profit, demand, source rights clearance or approval evidence.", "top": rank(records, v, q, args.k, args.batch, args.domain), "per_batch": {b["batch"]: rank(records, v, q, args.k, b["batch"], args.domain) for b in batches if b["batch"] in matching_batches}}
    print(json.dumps(result, ensure_ascii=False))

if __name__ == "__main__":
    main()
