# Topic Heatmap

Topic Heatmap is an interactive application for exploring how topics are distributed across text responses, where they appear within a response, and how they follow one another. The heatmap links topic assignments to the underlying sentences so you can inspect the text behind a visual pattern.

## Features

- **Topic heatmap** — explore sentence-level topic assignments and inspect the underlying responses.
- **Response views** — examine topic coverage, similarity, flow, and sentence positions.
- **Shared topic chains** — find sequences of successive topics that appear in multiple responses. Filter by chain length and the exact number of responses that share a chain.
- **Transition matrix** — count pairwise transitions or longer topic chains, compare counts across key prompts, and open a cell to see the matching responses.

For a two-topic transition, one topic labels each axis. Longer chains use the starting sequence as the row and the final topic as the column. For example, **A → B → C** appears at row **A → B** and column **C**, and the cell counts occurrences of the complete chain.

## Screenshots

<!-- Add screenshots to docs/screenshots/ and uncomment the corresponding image lines.
![Topic heatmap showing topic assignments across responses](docs/screenshots/topic-heatmap.png)
![Transition matrix showing three-topic chains](docs/screenshots/transition-matrix.png)
-->

## Run locally

Run the following commands from the directory containing `vite.config.ts` and `backend.py`. You’ll need Node.js with npm and Python 3.10 or later.

Install the frontend dependencies.

```sh
npm install --no-save --package-lock=false react react-dom d3 react-markdown remark-gfm vite@6
```

In one terminal, install the backend dependencies and start the API.

```sh
python -m pip install fastapi uvicorn numpy scipy
python -m uvicorn backend:app --host 127.0.0.1 --port 9000
```

In a second terminal, start the frontend.

```sh
npx vite --host 127.0.0.1 --port 5173
```

Open [http://127.0.0.1:5173/](http://127.0.0.1:5173/). Vite forwards requests for `/api/data` to the FastAPI backend, which reads `data/processed_data.json`.

## Built with

React, TypeScript, D3, and Vite on the frontend. FastAPI, NumPy, and SciPy on the backend.
