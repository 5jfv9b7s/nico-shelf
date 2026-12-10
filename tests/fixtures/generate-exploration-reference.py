"""Independent NumPy CA and scalar Python iForest reference; no app imports.
CA: Nenadic/Greenacre (2007), both-principal coordinates.
iForest: Liu/Ting/Zhou (2008); exact harmonic c(n), variable-only splits.
LCG/without-replacement sampling are fixed for cross-language reproducibility.
"""
import json, math
from pathlib import Path
import numpy as np

def ca(table):
    a = np.asarray(table, dtype=float)
    ri, ci = np.where(a.sum(axis=1)>0)[0], np.where(a.sum(axis=0)>0)[0]
    a = a[np.ix_(ri,ci)]
    p = a/a.sum(); r=p.sum(axis=1); c=p.sum(axis=0)
    s=(p-np.outer(r,c))/np.sqrt(np.outer(r,c))
    u, sv, vt = np.linalg.svd(s, full_matrices=False)
    rank=min(len(r)-1,len(c)-1)
    ev=sv[:rank]**2; total=float(ev.sum())
    dims=int(sum(ev > max(1e-24,total*1e-12))) if total>=1e-24 else 0
    f=u[:,:dims]*sv[:dims]/np.sqrt(r)[:,None]
    g=vt.T[:,:dims]*sv[:dims]/np.sqrt(c)[:,None]
    for d in range(dims):
        sign=1 if f[np.argmax(abs(f[:,d])),d]>=0 else -1
        f[:,d]*=sign; g[:,d]*=sign
    return dict(table=table, eigenvalues=ev.tolist(), inertia=total, rowCoordinates=f.tolist(), columnCoordinates=g.tolist(), rowMass=r.tolist(), columnMass=c.tolist())

class LCG:
    def __init__(self,seed): self.state=seed
    def __call__(self):
        self.state=(1664525*self.state+1013904223)&0xffffffff
        return self.state/4294967296

def c(n): return 0.0 if n<=1 else 2*sum(1/i for i in range(1,n))-2*(n-1)/n

def forest(x,seed=517,trees=32,sample=16):
    rng=LCG(seed); n=len(x); psi=min(n,sample); height=math.ceil(math.log2(psi))
    def fit(indices,depth):
        if depth>=height or len(indices)<=1: return len(indices)
        ranges=[(j,min(x[i][j] for i in indices),max(x[i][j] for i in indices)) for j in range(len(x[0]))]
        ranges=[(j,lo,hi) for j,lo,hi in ranges if hi>lo]
        if not ranges: return len(indices)
        j,lo,hi=ranges[int(rng()*len(ranges))]; split=lo+(hi-lo)*(1-rng())
        left=[i for i in indices if x[i][j]<split]; right=[i for i in indices if x[i][j]>=split]
        if not left or not right: return len(indices)
        return j,split,fit(left,depth+1),fit(right,depth+1)
    def path(v,t,d=0):
        if isinstance(t,int): return d+c(t)
        j,split,l,r=t
        return path(v,l if v[j]<split else r,d+1)
    paths=[0.0]*n
    for _ in range(trees):
        sample_indices=list(range(n))
        for i in range(psi):
            j=i+int(rng()*(n-i)); sample_indices[i],sample_indices[j]=sample_indices[j],sample_indices[i]
        tree=fit(sample_indices[:psi],0)
        paths=[s+path(v,tree) for s,v in zip(paths,x)]
    paths=[v/trees for v in paths]
    return dict(values=x,seed=seed,trees=trees,sampleSize=sample,averagePaths=paths,scores=[2**(-p/c(psi)) for p in paths])

result=dict(reference='NumPy '+np.__version__+' SVD and independent Python scalar iForest', ca=[ca(t) for t in [
 [[10,20,30],[20,10,5],[5,15,20]],
 [[4,0,2,0],[0,7,3,0],[0,0,0,0]],
 [[10,20],[20,40]],
 [[0.25,0.75,0],[0.5,0,0.5],[0.25,0.25,0.5]],
]], isolation=forest([[i%5,(i*7)%11] for i in range(24)]+[[80,100],[-50,120]]))
Path(__file__).with_name('exploration-reference.json').write_text(json.dumps(result,indent=2)+'\n')
