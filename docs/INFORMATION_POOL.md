# Public information pool

No bulk corpus, vector or cache belongs in My Portal's Git/Firestore. No new paid service or scheduled job.

| Source | Route | Local materialization |
| --- | --- | --- |
| Hugging Face Hub card semantic search | Public API (static UI uses davanstrien-hub-search-api.hf.space/search/datasets or /models) | None while API is healthy; on failure cache pinned Qwen3 corpus shards and encoder; do not silently downgrade to lexical results |
| Puzer/github-repo-embeddings | No verified machine-readable hosted KNN; exact cosine over pinned upstream Parquet | 1.23 GB in HF local cache on first run, reused across searches; browser demo is an alternative for manual exploration |
| Qdrant/esci-products-multilingual-e5-small-embeddings | Existing product vectors, local query encoder and exact cosine | 462 MB Parquet + CPU model, cached; no need to re-embed corpus |
| tasksource/esci | HF Dataset Viewer filters/rows or pinned Parquet for batch analysis | Only when bulk queries require it; relevance labels are not search volume |
| nomuonji/information-pool (private) | Own curated evidence, original analysis, derived indexes or irreplaceable snapshots | Only if a source cannot be reliably queried or retrieved, or reusable processed data justifies storage. Direct writes currently denied by connected OAuth; no private writes required for public search |

Upstream sources and revisions: run the catalog command. Source licenses apply to each asset; do not infer a license for the whole pool. The Hub search API's index can change; verify results at original cards. Its backend source confirms the endpoint, but initial live run returned a 30-second timeout; the local fallback is implemented and undergoing validation. The exact product encoder revision used by the upstream producer is not published; the local encoder is pinned to a currently verified revision of the same model. Results from different vector spaces must not be merged by cosine score.

## Run on a local machine or existing Codespace

```sh
python -m pip install numpy pyarrow huggingface-hub
python scripts/information-pool.py self-test
python scripts/information-pool.py catalog
python -m pip install duckdb sentence-transformers # needed for Hub API fallback
python scripts/information-pool.py hub "datasets of product search and consumer preferences" -k 10
# Force local fallback (first run fetches pinned corpus and model):
python scripts/information-pool.py hub "consumer preferences" --local -k 10
python scripts/information-pool.py github "langchain-ai/langchain" "run-llama/llama_index" -k 20
# Optional product search: install the encoder (CPU).
python -m pip install sentence-transformers
python scripts/information-pool.py products "狭い部屋に置ける折りたたみ家具" -k 20
# Once cached, public source searches work without a network:
python scripts/information-pool.py github "langchain-ai/langchain" --offline -k 10
```

The GitHub query is a centroid of existing repository vectors, not a text prompt. Missing seeds fail explicitly. Product queries use the multilingual-e5-small query prefix. Local retrieval scans batches, never stores vectors in Firestore and does not build an unnecessary second ANN index. Persistent caches should stay outside Git, e.g. HF_HOME on a machine with persistent disk. If repeated full scans are measured to be too slow, add a derived FAISS or USearch index with source revision, vector-space ID, and row mapping; do not mirror raw public assets by default. In GitHub Actions, use deliberate caching only if repeated queries justify the cache quota/transfer.

Results are evidence candidates, not approved monetization opportunities. Inspect original project/product metadata, current market conditions and independent evidence. Never send personal worldview records, private documents, or secrets to the public search API. No background execution implied.

## Verification status

The source cards, schemas, public/private visibility and exact pinned revisions were checked through Hugging Face. The connector truncates vector arrays and cannot deliver full Parquet rows for the GitHub source. Never construct an index from truncated rows. Live CI run [47708329331](https://github.com/nomuonji/my-portal/actions/runs/47708329331): offline ranking/schema PASS; GitHub complete scan 2,203,407 rows, invalid 0, top hits llama_index/langchainjs/langgraph; products complete scan 164,900 rows, invalid 0, Japanese query returned English items (relevance not yet satisfactory). Public Hub API timed out; pinned local fallback added, not yet verified. CI runner caches are ephemeral; durable cache must live on persistent execution disk or, where justified, a private HF derived index. No automatic My Portal/MCP command route yet.
