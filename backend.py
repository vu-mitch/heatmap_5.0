import json
from pathlib import Path
from typing import Any

from fastapi import FastAPI

DATA_FILE = Path(__file__).parent /"data" / "data.json"


def load_data() -> dict[str, Any]:
    with DATA_FILE.open(encoding="utf-8") as file:
        data = json.load(file)
    if not isinstance(data, dict):
        raise ValueError(f"Expected a JSON object in {DATA_FILE}")
    return data


data = load_data()
app = FastAPI(title="Heatmap Data API")

@app.get("/api/data")
def get_data() -> dict[str, Any]:
    return data

