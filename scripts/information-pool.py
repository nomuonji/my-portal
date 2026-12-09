#!/usr/bin/env python3
"""Public information pool: upstream-first, bounded exact vector retrieval."""
import argparse
import heapq
import json
import math
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen
from urllib.error import URLError

SOURCES = {
    "github": {
        "repo": "Puzer/github-repo-embeddings",
        "revision": "e92aac54dd26caa2cd928bb7e36d304b18920cdc",
        "file": "repo_embeddings_with_meta.parquet",
        "bytes": 1232261548,
        "id": "repo_name", "vector": "embedding", "dim": 128,
        "metadata": ["stars", "last_updated"],
        "space": "github-star-cooccurrence-128",
        "license": "CC-BY-4.0",
        "meaning": "co-star similarity, not text similarity or demand",
    },
    "products": {
        "repo": "Qdrant/esci-products-multilingual-e5-small-embeddings",
        "revision": "5bbbfa8bef61f9e3603205bb0ef2916e78ff1aa7",
        "file": "data/train-00000-of-00001.parquet",
        "bytes": 461889090,
        "id": "product_id", "vector": "vector", "dim": 384,
        "metadata": ["title", "brand", "color"],
        "space": "multilingual-e5-small-384",
        "license": "Apache-2.0",
        "meaning": "US product listing similarity, not sales or demand",
    },
}
HUB_API = "https://davanstrien-hub-search-api.hf.space"
HUB_CORPUS = "davanstrien/search-v3-embeddings"
HUB_REV = "69d0e8d05917a3fbcc12315c2835b8ed3ae6f9ab"
HUB_MODEL = "Qwen/Qwen3-Embedding-0.6B"
HUB_MODEL_REV = "97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3"
E5_MODEL = "intfloat/multilingual-e5-small"
E5_REV = "614241f622f53c4eeff9890bdc4f31cfecc418b3"


def normalize(vector, dim):
    import numpy as np
    v = np.asarray(vector, dtype=np.float32)
    if v.shape != (dim,) or not np.isfinite(v).all():
        raise ValueError("invalid vector dimensions or nonfinite values")
    n = float(np.linalg.norm(v))
    if not math.isfinite(n) or n <= 0:
        raise ValueError("invalid vector norm")
    return v / n


def rank_batches(batches, query, dim, k, exclude=()):
    """Exact cosine retrieval; bounded heap; refuse corrupt vectors."""
    import numpy as np
    q = normalize(query, dim)
    heap, sequence, scanned, invalid = [], 0, 0, 0
    blocked = {x.casefold() for x in exclude}
    for batch in batches:
        vectors, records = [], []
        for key, vector, meta in batch:
            scanned += 1
            if key.casefold() in blocked:
                continue
            try:
                v = normalize(vector, dim)
            except (ValueError, TypeError, OverflowError):
                invalid += 1
                continue
            vectors.append(v)
            records.append((key, meta))
        if not records:
            continue
        scores = np.asarray(vectors, dtype=np.float32) @ q
        for (key, meta), score in zip(records, scores):
            item = (float(score), sequence, key, meta)
            sequence += 1
            if len(heap) < k:
                heapq.heappush(heap, item)
            elif item > heap[0]:
                heapq.heapreplace(heap, item)
    return {
        "scanned": scanned, "invalid_vectors": invalid,
        "results": [{"id": key, "score": score, **meta}
                    for score, _, key, meta in sorted(heap, reverse=True)],
    }


def parquet_batches(path, source):
    import pyarrow.parquet as pq
    columns = [source["id"], source["vector"], *source["metadata"]]
    file = pq.ParquetFile(path)
    for batch in file.iter_batches(batch_size=2048, columns=columns):
        rows = batch.to_pylist()
        yield [(str(row[source["id"]]), row[source["vector"]],
                {m: row[m] for m in source["metadata"]})
               for row in rows if row[source["id"]] is not None]


def resolve_path(source, offline):
    from huggingface_hub import hf_hub_download
    return hf_hub_download(
        repo_id=source["repo"], filename=source["file"],
        revision=source["revision"], repo_type="dataset",
        token=False, local_files_only=offline,
    )


def github_query(path, source, seeds):
    import numpy as np
    wanted = {s.casefold() for s in seeds}
    found = {}
    for batch in parquet_batches(path, source):
        for key, vector, _ in batch:
            if key.casefold() in wanted:
                found[key.casefold()] = normalize(vector, source["dim"])
        if wanted == set(found):
            break
    missing = sorted(wanted - set(found))
    if missing:
        raise ValueError("seed not found: " + ", ".join(missing))
    return normalize(np.mean(list(found.values()), axis=0), source["dim"])


def product_query(query, offline):
    from sentence_transformers import SentenceTransformer
    model = SentenceTransformer(E5_MODEL, revision=E5_REV,
                                device="cpu", local_files_only=offline)
    return model.encode("query: " + query, normalize_embeddings=True)


def parse_hub_response(payload):
    if not isinstance(payload, dict) or not isinstance(payload.get("results"), list):
        raise ValueError("invalid external search response")
    if any(not isinstance(item, dict) for item in payload["results"]):
        raise ValueError("invalid external search result")
    return payload["results"]


def hub_search(query, kind, k):
    # Only public, non-sensitive search queries. No auth or personal profile sent.
    url = HUB_API + "/search/" + kind + "?" + urlencode({
        "query": query, "k": k, "sort_by": "similarity",
        "min_likes": 0, "min_downloads": 0,
    })
    with urlopen(url, timeout=30) as response:
        payload = json.load(response)
    return {"source": "davanstrien/hub-search-api", "live": True,
            "meaning": "candidate discovery; verify original cards",
            "results": parse_hub_response(payload)[:k]}


def hub_local_search(query, kind, k, offline):
    """Fallback to pinned original corpus, latest row per ID, no private mirror."""
    from huggingface_hub import snapshot_download
    from sentence_transformers import SentenceTransformer
    import duckdb
    root = snapshot_download(repo_id=HUB_CORPUS, repo_type="dataset",
                             revision=HUB_REV, allow_patterns=[kind + "/part-*.parquet"],
                             token=False, local_files_only=offline)
    paths = sorted(str(p) for p in (Path(root) / kind).glob("part-*.parquet"))
    # The pinned snapshot has four base shards and 28 daily deltas for each kind.
    if len(paths) != 32:
        raise ValueError(f"incomplete pinned Hub corpus: {len(paths)}/32 shards")
    model = SentenceTransformer(HUB_MODEL, revision=HUB_MODEL_REV,
                                device="cpu", local_files_only=offline)
    prompt = ("Instruct: Given a search query, retrieve relevant model and dataset summaries that match the query. "
              + "\nQuery:" + query if kind == "datasets" else "search_query: " + query)
    q = model.encode(prompt, prompt_name="query", normalize_embeddings=False)
    con = duckdb.connect()
    try:
        reader = con.execute("""
          SELECT id, embedding, summary, last_modified, license FROM (
            SELECT id, embedding, summary, last_modified, license, low_confidence
            FROM read_parquet(?, union_by_name=true)
            QUALIFY row_number() OVER (PARTITION BY id ORDER BY last_modified DESC NULLS LAST) = 1
          ) WHERE embedding IS NOT NULL AND low_confidence = false
        """, [paths]).fetch_record_batch(2048)
        def batches():
            for batch in reader:
                yield [(r["id"], r["embedding"],
                        {m: r[m] for m in ("summary", "last_modified", "license")})
                       for r in batch.to_pylist() if r["id"] is not None]
        out = rank_batches(batches(), q, 1024, k)
    finally:
        con.close()
    out.update({"source": HUB_CORPUS, "revision": HUB_REV,
                "space": "qwen3-embedding-0.6b-1024", "route": "local_cache",
                "meaning": "machine-generated summaries; verify original cards and reuse rights"})
    return out


def self_test():
    # Wrong dimensions, zero/NaN, negative similarity, seed exclusion,
    # cross-batch global top-k, magnitude invariance and API schema rejection.
    batches = [
        [("seed", [1, 0], {}), ("near", [3, 0], {}),
         ("bad", [1], {}), ("zero", [0, 0], {})],
        [("far", [-1, 0], {}), ("middle", [1, 1], {}),
         ("nan", [float("nan"), 0], {})],
    ]
    result = rank_batches(batches, [2, 0], 2, 2, ["SEED"])
    assert [r["id"] for r in result["results"]] == ["near", "middle"]
    assert abs(result["results"][0]["score"] - 1) < 1e-6
    assert abs(result["results"][1]["score"] - 2 ** -0.5) < 1e-6
    assert result["scanned"] == 7 and result["invalid_vectors"] == 3
    assert parse_hub_response({"results": [{"id": "a/b"}]}) == [{"id": "a/b"}]
    for bad in ({}, {"results": None}, {"results": [1]}):
        try:
            parse_hub_response(bad)
        except ValueError:
            pass
        else:
            raise AssertionError("malformed API response accepted")
    print(json.dumps({"self_test": "passed", "scope": "offline ranking and schema"}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", choices=["catalog", "hub", "github", "products", "self-test"])
    parser.add_argument("query", nargs="*")
    parser.add_argument("-k", type=int, default=10)
    parser.add_argument("--kind", choices=["datasets", "models"], default="datasets")
    parser.add_argument("--local", action="store_true", help="skip remote API and query pinned local Hub corpus")
    parser.add_argument("--offline", action="store_true", help="reuse cached upstream files; no downloads")
    args = parser.parse_args()
    if not 1 <= args.k <= 100:
        parser.error("k must be between 1 and 100")
    if args.source == "self-test":
        self_test()
        return
    if args.source == "catalog":
        output = {"sources": SOURCES, "hub_api": HUB_API,
                  "private_storage": "nomuonji/information-pool",
                  "hub_fallback": {"repo": HUB_CORPUS, "revision": HUB_REV, "model": HUB_MODEL, "mode": "pinned local cache"},
                  "policy": "direct API first; cache pinned upstream files only if needed; private storage for unique derived assets"}
    elif not args.query:
        parser.error("query required")
    elif args.source == "hub":
        if args.offline or args.local:
            output = hub_local_search(" ".join(args.query), args.kind, args.k, args.offline)
        else:
            try:
                output = hub_search(" ".join(args.query), args.kind, args.k)
                if not output["results"]:
                    raise ValueError("external search returned no results")
                output["route"] = "public_api"
            except (URLError, TimeoutError, OSError, ValueError) as exc:
                output = hub_local_search(" ".join(args.query), args.kind, args.k, False)
                output["api_failure"] = str(exc)
    else:
        s = SOURCES[args.source]
        path = resolve_path(s, args.offline)
        if args.source == "github":
            query = github_query(path, s, args.query)
            exclude = args.query
        else:
            query = product_query(" ".join(args.query), args.offline)
            exclude = ()
        output = rank_batches(parquet_batches(path, s), query, s["dim"], args.k, exclude)
        output.update({"source": s["repo"], "revision": s["revision"],
                       "space": s["space"], "license": s["license"],
                       "meaning": s["meaning"], "complete_scan": True})
    print(json.dumps(output, ensure_ascii=False, default=str, indent=2))


if __name__ == "__main__":
    main()
