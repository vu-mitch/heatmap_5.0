# Topic Heatmap

[Try the interactive demo](https://vu-mitch.github.io/heatmap_5.0/)

An accompanying report is available for this application. [Read the application report (PDF)](docs/practical_msc.pdf)

<p align="center">
  <img src="docs/screenshots/heatmap1.png" width="100%" alt="Topic heatmap with topics in rows and individual responses grouped by prompt in columns">
  <br>
  <em>Explore topic probabilities across individual responses grouped by prompt.</em>
</p>

Topic Heatmap is an interactive application for exploring how topics are distributed across text responses, where they appear within a response, and how they follow one another. The heatmap links topic assignments to the underlying sentences so you can inspect the text behind a visual pattern.

## Features

- **Topic heatmap** — explore sentence-level topic assignments and inspect the underlying responses.
- **Response views** — examine topic coverage, similarity, flow, and sentence positions.
- **Positional diagram** — This view shows where the topics appear in the response structure. Each response occupies one row, and each block represents a sentence on a scale from the beginning to the end of the response.
- **Shared topic chains** — find sequences of successive topics that appear in multiple responses. Filter by chain length and the exact number of responses that share a chain.
- **Transition matrix** — count pairwise transitions or longer topic chains, compare counts across key prompts, and open a cell to see the matching responses.

For a two-topic transition, one topic labels each axis. Longer chains use the starting sequence as the row and the final topic as the column. For example, **A → B → C** appears at row **A → B** and column **C**, and the cell counts occurrences of the complete chain.

## Screenshots

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/screenshots/heatmap2.png"><img src="docs/screenshots/heatmap2.png" alt="Pairwise transition matrix with response and prompt filters"></a>
      <br><strong>Transition matrix.</strong> See which topics follow one another and how often each transition occurs.
    </td>
    <td width="50%" valign="top">
      <a href="docs/screenshots/heatmap3.png"><img src="docs/screenshots/heatmap3.png" alt="Response cards with highlighted passages for selected parent topics"></a>
      <br><strong>Text heatmaps.</strong> Compare responses side by side and see where selected parent topics appear in the text.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <a href="docs/screenshots/heatmap4.png"><img src="docs/screenshots/heatmap4.png" alt="Three-topic chain highlighted at different positions across 11 responses"></a>
      <br><strong>Shared topic chains.</strong> Find a sequence that appears in multiple responses and see where it occurs in each one.
    </td>
    <td valign="top">
      <a href="docs/screenshots/heatmap5.png"><img src="docs/screenshots/heatmap5.png" alt="Text Autocompletion topic details with response probabilities and Pearson correlations"></a>
      <br><strong>Topic details.</strong> See where a topic appears and which other topics have positive or negative correlations with it.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <a href="docs/screenshots/heatmap6.png"><img src="docs/screenshots/heatmap6.png" alt="Heatmap filtered to the default and computer science prompt groups"></a>
      <br><strong>Filtered heatmap.</strong> Focus on selected prompt groups, sort topics by mean probability, and inspect individual cells.
    </td>
    <td valign="top">
      <a href="docs/screenshots/heatmap7.png"><img src="docs/screenshots/heatmap7.png" alt="Mean parent-topic probabilities for the default and computer science prompt groups"></a>
      <br><strong>Prompt-group averages.</strong> Compare mean parent-topic probabilities across prompt groups.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <a href="docs/screenshots/heatmap8.png"><img src="docs/screenshots/heatmap8.png" alt="Selected sentences grouped under primary school and high school prompts"></a>
      <br><strong>Selected sentences.</strong> Read the sentences behind a heatmap selection alongside their topic probabilities.
    </td>
    <td valign="top">
      <a href="docs/screenshots/heatmap9.png"><img src="docs/screenshots/heatmap9.png" alt="Heatmap with highlighted topic ranges across three prompt groups"></a>
      <br><strong>Heatmap selection.</strong> The yellow highlights show selected topic ranges across the primary school, high school, and older adult prompt groups.
    </td>
  </tr>
</table>

## Run locally

Run the following commands from the project root. You’ll need Node.js with npm and Python 3.10 or later.

Install the frontend dependencies.

```sh
npm install --no-save --package-lock=false react react-dom d3 react-markdown remark-gfm vite@6
```

In one terminal, install the backend dependencies and start the API.

```sh
python -m pip install fastapi uvicorn numpy scipy
python -m uvicorn backend.app:app --host 127.0.0.1 --port 9000
```

In a second terminal, start the frontend.

```sh
npx vite --host 127.0.0.1 --port 5173
```

Open [http://127.0.0.1:5173/](http://127.0.0.1:5173/). Vite forwards requests for `/api/data` to the FastAPI backend, which reads `data/processed_data.json`.

## Built with

React, TypeScript, D3, and Vite on the frontend. FastAPI, NumPy, and SciPy on the backend.
