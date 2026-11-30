"""Optional oracle: public scikit-learn GaussianMixture APIs, fixed initial parameters.
No Python dependencies are needed to run npm test.
"""
import json
import warnings
from pathlib import Path
import numpy as np
import sklearn
from sklearn.mixture import GaussianMixture
from sklearn.exceptions import ConvergenceWarning

rng=np.random.default_rng(2501)
cases=[]
for name,means,scales in [
    ('one',np.array([[0.,0.]]),np.array([[[1.2,.45],[.45,.8]]])),
    ('overlap',np.array([[-.9,-.4],[1.,.7]]),np.array([[[1.,.55],[.55,.8]],[[.9,-.35],[-.35,.65]]])),
    ('three',np.array([[-2.,-1.,.2],[.1,1.4,-.8],[2.3,-.4,1.3]]),np.array([np.diag([.5,.7,.4]),np.diag([.9,.35,.65]),np.diag([.5,.8,.6])])),
]:
    k,p=means.shape
    values=np.concatenate([rng.multivariate_normal(mean,scales[g],60+10*g) for g,mean in enumerate(means)])
    for covariance in ['diag','full']:
        initial={'weights':(np.ones(k)/k).tolist(),'means':(means+.15).tolist(),'covariances':(np.ones((k,p)) if covariance=='diag' else np.array([np.eye(p) for _ in range(k)])).tolist()}
        precisions=1/np.array(initial['covariances']) if covariance=='diag' else np.linalg.inv(np.array(initial['covariances']))
        entry={'name':name+'-'+covariance,'values':values.tolist(),'k':k,'covariance':covariance,'initial':initial,'regularization':.0001}
        for label,iterations in [('oneStep',1),('final',1000)]:
            model=GaussianMixture(n_components=k,covariance_type=covariance,reg_covar=.0001,tol=1e-10,max_iter=iterations,n_init=1,weights_init=np.array(initial['weights']),means_init=np.array(initial['means']),precisions_init=precisions,random_state=0)
            with warnings.catch_warnings():
                warnings.simplefilter('ignore',ConvergenceWarning)
                model.fit(values)
            order=sorted(range(k),key=lambda i:tuple(model.means_[i]))
            entry[label]={'weights':model.weights_[order].tolist(),'means':model.means_[order].tolist(),'covariances':model.covariances_[order].tolist(),'responsibilities':model.predict_proba(values)[:,order].tolist(),'scores':model.score_samples(values).tolist(),'logLikelihood':float(model.score_samples(values).sum()),'bic':model.bic(values),'aic':model.aic(values)}
        cases.append(entry)
Path(__file__).with_name('gmm-reference.json').write_text(json.dumps({'reference':'scikit-learn '+sklearn.__version__+'; NumPy '+np.__version__,'cases':cases},ensure_ascii=False,indent=2)+'\n')
