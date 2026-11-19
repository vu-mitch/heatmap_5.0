import json
from collections import defaultdict
from pathlib import Path
from typing import Any

import numpy as np
from fastapi import FastAPI
from scipy.cluster.hierarchy import leaves_list, linkage
from scipy.spatial.distance import pdist

DATA_FILE = Path(__file__).parent /"data" / "data.json"


def clustered_topic_indices(topics: list[dict[str, Any]], values: list[list[float]]) -> list[int]:
    """Order topic rows within their existing parent groups."""
    groups = defaultdict(list)
    for index, topic in enumerate(topics):
        groups[topic["parent"]].append(index)

    order = []
    for parent in sorted(groups):
        indices = groups[parent]
        if len(indices) == 1:
            order.extend(indices)
            continue

        distances = pdist([values[index] for index in indices], metric="correlation")
        # Constant profiles have undefined correlation. Treat them as uncorrelated.
        distances = np.clip(np.nan_to_num(distances, nan=1.0), 0.0, 2.0)
        tree = linkage(distances, method="complete")
        order.extend(indices[leaf] for leaf in leaves_list(tree))
    return order


def load_data() -> dict[str, Any]:
    with DATA_FILE.open(encoding="utf-8") as file:
        data = json.load(file)
    if not isinstance(data, dict):
        raise ValueError(f"Expected a JSON object in {DATA_FILE}")
    data["clustered_topic_indices"] = clustered_topic_indices(data["topics"], data["values"])
    return data


data = load_data()
app = FastAPI(title="Heatmap Data API")

@app.get("/api/data")
def get_data() -> dict[str, Any]:
    return data

