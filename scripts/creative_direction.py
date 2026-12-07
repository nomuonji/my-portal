"""Preference directions in embedding space. Experimental, not a quality gate.

Use connected source/run/material groups to prevent transitive leakage.
No model weights, texts, vector coordinates or individual scores are exported.
"""
import numpy as np

def components(rows, allowed):
    remaining=set(range(len(rows)))
    result=[]
    while remaining:
        first=min(remaining);remaining.remove(first)
        group=[first]
        for i in group:
            related=[j for j in sorted(remaining) if not allowed(rows[i],rows[j])]
            remaining.difference_update(related);group.extend(related)
        result.append(sorted(group))
    return result

def unit(v):
    n=np.linalg.norm(v)
    return v/n if n>1e-12 else None

def fit(rows, vectors, train, groups, allowed):
    """Each connected group has equal weight in the matched-pair direction.
    Training labels are used only here, never from a held-out component."""
    train=set(train)
    p=[i for i in sorted(train) if rows[i]["verdict"]=="pass"]
    n=[i for i in sorted(train) if rows[i]["verdict"]=="fail"]
    if not p or not n:return {},0
    center=(vectors[p].mean(axis=0)+vectors[n].mean(axis=0))/2
    d=unit(vectors[p].mean(axis=0)-vectors[n].mean(axis=0))
    directions={}
    if d is not None:directions["centroid"]=(d,center)
    diffs=[]
    for group in groups:
        pp=[i for i in group if i in train and rows[i]["verdict"]=="pass"]
        nn=[i for i in group if i in train and rows[i]["verdict"]=="fail"]
        pairs=[vectors[i]-vectors[j] for i in pp for j in nn if not allowed(rows[i],rows[j])]
        if pairs:diffs.append(np.mean(pairs,axis=0))
    if diffs:
        x=np.asarray(diffs,dtype=float)
        d=unit(x.mean(axis=0))
        if d is not None:directions["paired"]=(d,center)
        # Fixed ridge, dual form. Unit-normalized group differences prevent a
        # single large-scale contrast dominating; no hyperparameter selection.
        x=np.asarray([v/np.linalg.norm(v) for v in x if np.linalg.norm(v)>1e-12])
        if len(x):
            alpha=np.linalg.solve(x@x.T+np.eye(len(x)),np.ones(len(x)))
            d=unit(x.T@alpha)
            if d is not None:directions["paired_ridge"]=(d,center)
    return directions,len(diffs)

def similarity_matrix(vectors):
    return vectors @ vectors.T

def score_split(rows, vectors, train, test, groups, allowed, sim=None):
    if sim is None:
        sim=similarity_matrix(vectors)
    dirs,num=fit(rows,vectors,train,groups,allowed)
    result={name:[] for name in ("nearest","centroid","paired","paired_ridge")}
    for i in test:
        y=int(rows[i]["verdict"]=="pass")
        p=sorted([sim[i,j] for j in train if rows[j]["verdict"]=="pass"],reverse=True)[:3]
        n=sorted([sim[i,j] for j in train if rows[j]["verdict"]=="fail"],reverse=True)[:3]
        if len(p)==len(n)==3:result["nearest"].append((i,float(np.mean(p)-np.mean(n)),y))
        for name,(d,center) in dirs.items():
            result[name].append((i,float((vectors[i]-center)@d),y))
    return result,num

def evaluate(rows, representations, allowed, measures):
    groups=components(rows,allowed)
    all_ids=list(range(len(rows)));cut=int(len(rows)*.7)
    test=list(range(cut,len(rows)))
    test_set=set(test)
    # Purge the *whole* related training component across the cutoff.
    purge={i for g in groups if test_set.intersection(g) for i in g if i<cut}
    train=[i for i in range(cut) if i not in purge]
    folds=[([i for i in all_ids if i not in set(g)],g) for g in groups]
    mixed=sum(any(rows[i]["verdict"]=="pass" for i in g) and any(rows[i]["verdict"]=="fail" for i in g) for g in groups)
    report={"components":len(groups),"mixedComponents":mixed,"largestComponent":max(map(len,groups)),"holdoutTrain":len(train),"holdoutTest":len(test),"purgedTrain":len(purge),"results":{}}
    for name,v in representations.items():
        v=np.asarray(v,dtype=float)
        if v.ndim!=2 or v.shape[0]!=len(rows) or not np.isfinite(v).all():raise ValueError("DIRECTION_INVALID")
        sim=similarity_matrix(v)
        out={k:[] for k in ("nearest","centroid","paired","paired_ridge")}
        for tr,te in folds:
            scores,_=score_split(rows,v,tr,te,groups,allowed,sim=sim)
            for key,rs in scores.items():out[key].extend(rs)
        held,pairs=score_split(rows,v,train,test,groups,allowed,sim=sim)
        # All ranking metrics are computed on same held-out rows when a method
        # is available. Missing coverage is visible rather than silently imputed.
        report["results"][name]={"leave_component_out":{k:measures(rows,s) for k,s in out.items()},"id_order_holdout":{k:measures(rows,s) for k,s in held.items()},"holdoutPairComponents":pairs}
    return report

def exploration_target(vector,direction,strength=0.2):
    """Counterfactual geometric target only. Not decoded text or GPT activation."""
    if not 0<=strength<=1:raise ValueError("DIRECTION_STRENGTH")
    return unit(np.asarray(vector)+strength*np.asarray(direction))
