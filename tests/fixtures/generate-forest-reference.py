"""Independent CART/averaging reference; uses the documented LCG bootstrap indices.

All-column mode isolates bootstrap/CART/mean semantics from library-specific
feature RNGs. Node-wise column sampling has separate deterministic tests.
"""
import json
from pathlib import Path
import numpy as np
import sklearn
from sklearn.tree import DecisionTreeClassifier

class LCG:
    def __init__(self, seed):
        self.state = seed
    def random(self):
        self.state = (1664525 * self.state + 1013904223) & 0xffffffff
        return self.state / 2**32

cases = []
for name, depth, leaf, noisy in [("separable", 3, 1, False), ("noisy-shallow", 2, 3, True), ("noisy-deep", 6, 2, True), ("stumps", 1, 1, True)]:
    x = np.arange(42, dtype=float).reshape(-1, 1) * 1.13
    y = (x[:, 0] >= 21).astype(int)
    if noisy:
        y[[3, 9, 14, 22, 31, 37]] = 1 - y[[3, 9, 14, 22, 31, 37]]
    test = np.linspace(-1, 48, 77).reshape(-1, 1)
    rng, scores, indices = LCG(2701), [], []
    for i in range(10):
        sample = [int(rng.random() * len(y)) for _ in y]
        tree = DecisionTreeClassifier(criterion="gini", max_depth=depth, min_samples_leaf=leaf, ccp_alpha=0, random_state=2701)
        tree.fit(x[sample], y[sample])
        p = tree.predict_proba(test)
        scores.append(p[:, list(tree.classes_).index(1)].tolist() if 1 in tree.classes_ else [0.0]*len(test))
        indices.append(sample)
    mean = np.mean(scores, axis=0)
    cases.append({"name": name, "values": x.tolist(), "labels": y.tolist(), "test": test.tolist(), "depth": depth, "leaf": leaf, "seed": 2701, "trees": 10, "indices": indices, "treeScores": scores, "scores": mean.tolist(), "spread": np.std(scores, axis=0).tolist()})
Path(__file__).with_name("forest-reference.json").write_text(json.dumps({"reference": "scikit-learn "+sklearn.__version__+"; NumPy "+np.__version__, "cases": cases}, indent=2)+"\n")
