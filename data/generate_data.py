"""Rebuild data.json from source files, retaining the original grouping metadata."""
import csv
import json
import math
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent


def read_json(name):
    return json.loads((DATA_DIR / name).read_text(encoding="utf-8"))


def read_csv(name):
    # CSV records can contain quoted commas and multiple lines.
    with (DATA_DIR / name).open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        return reader.fieldnames, list(reader)


def generate_data():
    labels = read_json("topic_labels.json")
    metadata = read_json("generation_metadata.json")
    columns, probability_rows = read_csv("probabilities.csv")
    response_columns, response_rows = read_csv("responses.csv")
    if not columns or columns[0] != "topic":
        raise ValueError("probabilities.csv must start with the topic column")
    if not response_columns or "response" not in response_columns:
        raise ValueError("responses.csv must contain a response column")

    response_ids = columns[1:]
    expected_ids = [f"r{i:04d}" for i in range(len(response_rows))]
    if response_ids != expected_ids:
        raise ValueError("Probability columns must match CSV row order: r0000, r0001, ...")

    topics, values = [], []
    for row in probability_rows:
        topic_id = row["topic"]
        topics.append({
            "id": int(topic_id),
            "label": labels[topic_id]["label"],
            "parent": metadata["topic_parents"][topic_id],
        })
        probabilities = [float(row[rid]) for rid in response_ids]
        if any(not math.isfinite(p) or not 0 <= p <= 1 for p in probabilities):
            raise ValueError(f"Invalid probabilities for topic {topic_id}")
        values.append([round(p, 4) for p in probabilities])

    responses = [
        {
            "id": rid,
            "group": metadata["response_groups"][rid],
            "response": row["response"],
        }
        for rid, row in zip(response_ids, response_rows, strict=True)
    ]
    return {"groups": metadata["groups"], "topics": topics,
            "responses": responses, "values": values}


if __name__ == "__main__":
    data = generate_data()
    output = DATA_DIR / "data_2.json"
    output.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {output}: {len(data['topics'])} topics, {len(data['responses'])} responses")
