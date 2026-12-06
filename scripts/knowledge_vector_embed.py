"""Build a compact derived index with the existing local CPU embedding model."""
import base64
import json
import os
import sys
import numpy as np
from worldview_embedding import encoder, DEFAULT_MODEL, CANARIES

def pack(v):
    v=np.asarray(v,dtype=np.float32)
    if v.shape!=(768,) or not np.isfinite(v).all() or abs(np.linalg.norm(v)-1)>.002:
        raise ValueError("INVALID_VECTOR")
    q=np.rint(v/np.max(np.abs(v))*127).astype(np.int8)
    if np.max(np.abs(q.astype(np.int16)))!=127: raise ValueError("INVALID_PACK")
    return base64.b64encode(q.tobytes()).decode("ascii")

def main():
    if len(sys.argv)==2 and sys.argv[1]=="--prefetch":
        encoder(DEFAULT_MODEL)
        return
    if os.environ.get("HF_HUB_OFFLINE")!="1":raise ValueError("OFFLINE_REQUIRED")
    data=json.load(sys.stdin);rows=data["rows"];prior=data["prior"]
    missing={}
    for r in rows:
        if r["sha256"] not in prior:missing.setdefault(r["sha256"],r["text"])
    found=dict(prior)
    # The existing encoder enforces actual tokenizer limits and no truncation.
    encode=encoder(DEFAULT_MODEL)
    keys=list(missing)
    for i in range(0,len(keys),64):
        batch=keys[i:i+64]
        vectors=encode([missing[k] for k in batch],"document")
        for k,v in zip(batch,vectors):found[k]=pack(v)
    canaries=[base64.b64encode(v.astype("<f4").tobytes()).decode("ascii") for v in encode(CANARIES,"query")]
    result={"rows":[{"key":r["key"],"sha256":r["sha256"],"vector":found[r["sha256"]]} for r in rows],"computed":len(missing),"canaries":canaries}
    json.dump(result,sys.stdout,allow_nan=False,separators=(",",":"))
if __name__=="__main__":
    try:main()
    except Exception:
        print("KNOWLEDGE_VECTOR_EMBED_FAILED",file=sys.stderr);sys.exit(1)
