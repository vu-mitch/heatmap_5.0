"""Build the heatmap from sentence predictions and their source responses."""

import csv
import json
import math
import re
from tempfile import NamedTemporaryFile
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent

def read_json(name):
    return json.loads((DATA_DIR / name).read_text(encoding="utf-8"))


def read_csv(name):
    # CSV records can contain quoted commas and multiple lines.
    with (DATA_DIR / name).open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        return reader.fieldnames, list(reader)


def build_heatmap_data():
    _, response_rows = read_csv("responses.csv")
    _, predictions = read_csv("topic_modeling.csv")
    labels = read_json("topic_labels.json")

    key_groups = list(dict.fromkeys(row["prompt_key"] for row in response_rows))
    group_ids = {key: index for index, key in enumerate(key_groups)}
    responses = [
        {"id": f"r{index:03d}", "group": group_ids[row["prompt_key"]], "response": row["response"], "predictions": []}
        for index, row in enumerate(response_rows)
    ]
    sentence_ends = [0] * len(responses)
    winners = {}
    for row in sorted(predictions, key=lambda row: int(row["sentence_idx"])):
        topic = int(row["topic"])

        response_index = int(row["response_idx"])
        sentence_index = int(row["sentence_idx"])
        sentence = row["sentence"]
        probability = float(row["prob"])
        if not 0 <= response_index < len(responses):
            raise ValueError(f"Unknown response_idx {response_index}")
        if row["prompt_key"] != response_rows[response_index]["prompt_key"]:
            raise ValueError(f"Prompt key mismatch for response_idx {response_index}")
        if not math.isfinite(probability) or not 0 <= probability <= 1:
            raise ValueError(f"Invalid probability for topic {topic}, response_idx {response_index}")

        response = responses[response_index]
        text = response["response"]
        pattern = re.compile(r"\s+".join(re.escape(word) for word in sentence.split()))
        match = pattern.search(text, sentence_ends[response_index])
        if not match or not sentence.strip():
            raise ValueError(f"Sentence {sentence_index} is missing from response_idx {response_index}")
        sentence_ends[response_index] = match.end()
        # JavaScript slices strings using UTF-16 code units.
        start = len(text[:match.start()].encode("utf-16-le")) // 2
        end = start + len(match[0].encode("utf-16-le")) // 2
        response["predictions"].append({
            "start": start, "end": end, "topic": topic, "probability": probability,
        })

        if topic == -1:
            continue

        key = (topic, response_index)
        # Prefer the earliest sentence when probabilities tie.
        rank = (probability, -sentence_index)
        if key not in winners or rank > winners[key][0]:
            winners[key] = (rank, sentence)

    topics = [
        {"id": topic, "label": labels[str(topic)]["label"]}
        for topic in sorted({topic for topic, _ in winners})
    ]
    values = [[0.0] * len(responses) for _ in topics]
    sentences = [[None] * len(responses) for _ in topics]
    topic_indices = {topic["id"]: index for index, topic in enumerate(topics)}
    for (topic, response_index), ((probability, _), sentence) in winners.items():
        row_index = topic_indices[topic]
        values[row_index][response_index] = probability
        sentences[row_index][response_index] = sentence

    return {
        "key_groups": key_groups,
        "topics": topics,
        "responses": responses,
        "values": values,
        "sentences": sentences,
    }


if __name__ == "__main__":
    data = build_heatmap_data()
    output = DATA_DIR / "processed_data.json"
    with NamedTemporaryFile(mode="w", dir=DATA_DIR, encoding="utf-8", delete=False) as file:
        temporary = Path(file.name)
    try:
        temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        temporary.replace(output)
    finally:
        temporary.unlink(missing_ok=True)
    print(f"Wrote {output}: {len(data['topics'])} topics, {len(data['responses'])} responses")
