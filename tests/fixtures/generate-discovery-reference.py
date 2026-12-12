"""Independent NumPy/SciPy/scikit-learn references; no app imports."""
import json
from pathlib import Path
import numpy as np
from scipy.spatial.distance import jensenshannon
from scipy.stats import entropy
from sklearn.cluster import DBSCAN

def indicator(x,components):
 x=np.asarray(x,float);n=len(x);c=x.mean(axis=0)
 s=(x-c)/np.sqrt(n*c);u,v,vt=np.linalg.svd(s,full_matrices=False)
 ev=v[:min(n-1,x.shape[1]-1)]**2;total=ev.sum();d=min(components,sum(ev>max(1e-24,total*1e-12)))
 f=u[:,:d]*v[:d]*np.sqrt(n);g=vt.T[:,:d]*v[:d]/np.sqrt(c)[:,None]
 return dict(input=x.tolist(),components=components,eigenvalues=ev.tolist(),inertia=float(total),masses=c.tolist(),rowGram=(f@f.T).tolist(),columnGram=(g@g.T).tolist())

density=[]
for values,eps,minpts in [
 ([[0],[.1],[.2],[.45],[5],[5.1],[5.2],[9]],.25,3),
 ([[-.3],[-.2],[-.1],[0],[.25],[.5],[.6],[.7],[.8]],.26,4),
 ([[0,0],[0,1],[1,0],[1,1],[8,8]],1,3),
 ([[0],[0],[0],[10]],.01,2),
 ([[0],[2],[4]],.5,2),
]:
 x=np.asarray(values,float);fit=DBSCAN(eps=eps,min_samples=minpts,metric='euclidean',algorithm='brute').fit(x)
 distance=np.sqrt(((x[:,None]-x[None,:])**2).sum(axis=2))
 density.append(dict(values=values,eps=eps,minPts=minpts,labels=fit.labels_.tolist(),core=[i in set(fit.core_sample_indices_) for i in range(len(x))],counts=(distance<=eps).sum(axis=1).tolist(),kDistances=np.sort(distance,axis=1)[:,minpts-1].tolist()))
views=np.array([1000+((i*7919)%19000) for i in range(24)],float)
age=np.array([50+i*47+(i%3)*9 for i in range(24)],float)
y=np.array([10+((i*37)%200) for i in range(24)],float)
X=np.column_stack([np.ones(len(y)),np.log1p(views),np.log1p(age)])
coef=np.linalg.lstsq(X,np.log1p(y),rcond=None)[0]
refs=dict(reference='NumPy/SciPy/sklearn independent',density=density,mca=[indicator(t,k) for t,k in [
 ([[.5,0,.5,0],[.5,0,.5,0],[.5,0,0,.5],[0,.5,0,.5],[0,.5,0,.5]],2),
 ([[.25,.25,.5,0],[.5,0,0,.5],[0,.5,.5,0],[0,.5,0,.5]],3),
 ([[.5,0,.5,0],[.5,0,0,.5],[0,.5,.5,0],[0,.5,0,.5]],2),
]],js=dict(p=[.5,.5,0],q=[.25,.25,.5],distance=float(jensenshannon([.5,.5,0],[.25,.25,.5],base=2)),entropy=float(entropy([.5,.5,0],base=2))),supporters=dict(views=views.tolist(),ageDays=age.tolist(),reaction=y.tolist(),coefficients=coef.tolist(),residuals=(np.log1p(y)-X@coef).tolist()))
Path(__file__).with_name('discovery-reference.json').write_text(json.dumps(refs,indent=2)+'\n')
