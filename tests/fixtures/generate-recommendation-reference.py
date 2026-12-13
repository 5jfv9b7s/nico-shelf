"""Independent dense NumPy TF-IDF/centroid/MMR reference; no JS implementation imported."""
import json
from pathlib import Path
import numpy as np
library=[{'id':f'sm{i+1}','title':f'sm{i+1}','status':'public','tags':tags} for i,tags in enumerate([['a'],['a','b'],['b','c'],['a','c','d']])]
candidates=[{'id':f'sm{i+11}','title':f'sm{i+11}','status':'public','tags':tags} for i,tags in enumerate([['a','b'],['a'],['c','d'],['a','b','c'],['b','c'],['d']])]
vocab=sorted(set(t for r in library for t in r['tags']))
x=np.array([[float(t in r['tags']) for t in vocab] for r in library])
w=np.log((1+len(x))/(1+x.sum(axis=0)))+1
x*=w
x/=np.linalg.norm(x,axis=1)[:,None]
center=x.mean(axis=0);center/=np.linalg.norm(center)
y=np.array([[float(t in r['tags']) for t in vocab] for r in candidates])*w
y/=np.linalg.norm(y,axis=1)[:,None]
relevance=y@center
cases=[]
for diversity in [0,0.35,0.8]:
 selected=[];records=[]
 for _ in range(4):
  scores=(1-diversity)*relevance-diversity*(np.max(y@y[selected].T,axis=1) if selected else 0)
  idx=sorted((i for i in range(len(y)) if i not in selected),key=lambda i:(-scores[i],candidates[i]['id']))[0]
  selected.append(idx);records.append({'id':candidates[idx]['id'],'relevance':float(relevance[idx]),'selectionScore':float(scores[idx])})
 cases.append({'config':{'diversity':diversity,'limit':4},'records':records})
Path(__file__).with_name('recommendation-reference.json').write_text(json.dumps({'generator':'NumPy '+np.__version__,'library':library,'candidates':candidates,'cases':cases},ensure_ascii=False,indent=2)+'\n')
