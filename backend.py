import json
from collections import defaultdict
from collections.abc import Iterable
from pathlib import Path
from typing import Any

import numpy as np
from fastapi import FastAPI
from scipy.cluster.hierarchy import leaves_list, linkage
from scipy.spatial.distance import pdist

DATA_FILE = Path(__file__).parent /"data" / "data.json"


def hierarchiccal_clustering(group_ids: Iterable[int], profiles: np.ndarray) -> list[int]:
    groups: dict[int, list[int]] = defaultdict(list)
    for index, group in enumerate(group_ids):
        groups[group].append(index)

    order = []
    for group in sorted(groups):
        indices = groups[group]
        if len(indices) == 1:
            order.extend(indices)
            continue

        distances = pdist(profiles[indices], metric="correlation")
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
    topics = data["topics"]
    responses = data["responses"]
    values = np.asarray(data["values"], dtype=float).reshape(len(topics), len(responses))
    # compares topics by their probability profiles across all responses 
    # clusters topics within each existing parent topic group
    data["clustered_topic_indices"] = hierarchiccal_clustering((topic["parent"] for topic in topics), values)
    # compares responses by their probability profiles across all topics
    # uses values.T so row are probability profiles of responses across all topics
    data["clustered_response_indices"] = hierarchiccal_clustering((response["group"] for response in responses), values.T)
    return data


data = load_data()
app = FastAPI(title="Heatmap Data API")

@app.get("/api/data")
def get_data() -> dict[str, Any]:
    return data

