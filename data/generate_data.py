"""Build data.json from the probability matrix, processed responses, and topic labels."""
import csv
import json
import math
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent

# Preserve the parent topic assignments used by data.json.
TOPIC_PARENTS = {
    0: 0,
    1: 0,
    2: 5,
    3: 1,
    4: 3,
    5: 3,
    6: 0,
    7: 2,
    8: 2,
    9: 0,
    10: 5,
    11: 0,
    12: 2,
    13: 2,
    14: 4,
    15: 0,
    16: 2,
    17: 0,
    18: 4,
    19: 2,
    20: 1,
    21: 5,
    22: 2,
    23: 5,
    24: 0,
    25: 0,
    26: 3,
    27: 2,
    28: 2,
    29: 2,
    30: 5,
    31: 5,
    32: 2,
    33: 0,
    34: 2,
    35: 4,
}


def read_json(name):
    return json.loads((DATA_DIR / name).read_text(encoding="utf-8"))


def read_csv(name):
    # CSV records can contain quoted commas and multiple lines.
    with (DATA_DIR / name).open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        return reader.fieldnames, list(reader)


def generate_data():
    labels = read_json("topic_labels.json")
    response_rows = read_json("processed_data.json")["responses"]
    columns, probability_rows = read_csv("probabilities.csv")
    if not columns or columns[0] != "topic":
        raise ValueError("probabilities.csv must start with the topic column")

    response_ids = columns[1:]
    expected_ids = [f"r{i:03}" for i in range(len(response_rows))]
    if [row["id"] for row in response_rows] != expected_ids:
        raise ValueError("Processed responses must be in response ID order")
    if response_ids not in (expected_ids, [f"r{i:04}" for i in range(len(response_rows))]):
        raise ValueError("Probability columns must match processed response order")

    topics, values = [], []
    for row in probability_rows:
        topic_id = int(row["topic"])
        topics.append({
            "id": topic_id,
            "label": labels[str(topic_id)]["label"],
            "parent": TOPIC_PARENTS[topic_id],
        })
        probabilities = [float(row[rid]) for rid in response_ids]
        if any(not math.isfinite(p) or not 0 <= p <= 1 for p in probabilities):
            raise ValueError(f"Invalid probabilities for topic {topic_id}")
        values.append([round(p, 4) for p in probabilities])

    responses = [
        {
            "id": row["id"],
            "group": row["group"],
            "response": row["response"],
        }
        for row in response_rows
    ]
    return {"topics": topics, "responses": responses, "values": values}


if __name__ == "__main__":
    data = generate_data()
    output = DATA_DIR / "data.json"
    output.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {output}: {len(data['topics'])} topics, {len(data['responses'])} responses")
