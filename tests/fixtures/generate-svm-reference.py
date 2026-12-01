"""Optional reference generator; NumPy/scikit-learn are needed only to regenerate."""
import json
from pathlib import Path
import numpy as np
import sklearn
from sklearn.svm import SVC
from sklearn.metrics.pairwise import linear_kernel, rbf_kernel

rng = np.random.default_rng(2601)
values = rng.normal(size=(36, 3))
labels = ((values[:, 0] + .6*values[:, 1] + .4*values[:, 2]) > .1).astype(int)
labels[[3, 12, 23]] = 1-labels[[3, 12, 23]]
cases = []
for kernel in ["linear", "rbf"]:
    for cost in [.1, 1, 100]:
        model = SVC(C=cost, kernel=kernel, gamma=1/3, tol=1e-10, shrinking=False, max_iter=200000).fit(values, labels)
        test = np.concatenate([values, rng.normal(size=(12, 3))])
        beta = model.dual_coef_[0]
        support = model.support_vectors_
        gram = linear_kernel(support) if kernel == "linear" else rbf_kernel(support, gamma=1/3)
        norm = float(beta @ gram @ beta)
        dual = float(np.abs(beta).sum() - .5*norm)
        cases.append({"name": kernel+"-"+str(cost), "values": values.tolist(), "labels": labels.tolist(),
          "C": cost, "kernel": kernel, "gamma": 1/3, "test": test.tolist(),
          "scores": model.decision_function(test).tolist(), "intercept": float(model.intercept_[0]),
          "weights": model.coef_[0].tolist() if kernel == "linear" else None, "dual": dual})
xor = [[-1,-1],[-1,1],[1,-1],[1,1]]
target = [0,1,1,0]
for cost in [1,10]:
    model = SVC(C=cost,kernel="rbf",gamma=.5,tol=1e-10,shrinking=False).fit(xor,target)
    beta = model.dual_coef_[0]
    norm = float(beta @ rbf_kernel(model.support_vectors_,gamma=.5) @ beta)
    cases.append({"name":"xor-"+str(cost),"values":xor,"labels":target,"C":cost,"kernel":"rbf","gamma":.5,
      "test":xor,"scores":model.decision_function(xor).tolist(),"intercept":float(model.intercept_[0]),
      "weights":None,"dual":float(np.abs(beta).sum()-.5*norm)})
result={"reference":"scikit-learn "+sklearn.__version__+"; NumPy "+np.__version__,"cases":cases}
Path(__file__).with_name("svm-reference.json").write_text(json.dumps(result,ensure_ascii=False,indent=2)+"\n")
