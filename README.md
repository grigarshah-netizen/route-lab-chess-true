# Route Lab by Chess-True

Route Lab is an interactive experiment for the directed Travelling Salesperson Problem (TSP). Users can generate or enter a cost matrix, send it to a separate calculation worker, and watch the optimal route and metrics appear in the browser.

- Live demo: https://chess-true.com/tsp.html
- Demo video: https://youtu.be/XfM2-gmTWAw

## Features

- Directed cost matrices with 3–15 nodes
- Random generation and manual entry
- Exact Held–Karp solver in the local test worker
- WebSocket-based browser/worker protocol
- Live worker, queue, elapsed-time, cost, route, and storage metrics
- Responsive interface that remains usable during calculation
- A research direction connecting route optimization with chess-analysis scheduling

## Run locally

Requirements: Node.js 18 or newer.

```bash
npm install
npm start
```

Open http://localhost:8080 in a browser. The included local worker uses exact Held–Karp dynamic programming and implements the same XML messages as the deployed Chess-True worker.

## Architecture

```text
Browser UI
   │  WebSocket /ws — compact TSP XML messages
   ▼
Calculation worker
   │
   ├─ matrix validation
   ├─ exact directed TSP search
   └─ route, cost, progress, and metrics
```

The production site sends work to a separate Chess-True calculation computer. This repository includes a local Node.js worker so judges can run and test the workflow without production credentials or infrastructure. The message format is documented in [`docs/TSP_PROTOCOL.md`](docs/TSP_PROTOCOL.md).

## Possible chess application

When many related chess positions must be analyzed, each position can be treated as a node. The computational cost of switching or rebuilding analysis context becomes a directed edge cost. A TSP-like method can then search for an efficient processing order. Route Lab is an experimental foundation for testing this model; it does not claim that chess itself is a TSP.

## How Codex and GPT-5.6 were used

Route Lab was developed iteratively with OpenAI Codex and GPT-5.6 as an engineering and reasoning partner. They accelerated work across the project:

- inspected and explained an existing multi-page codebase;
- designed and refined the Route Lab interface;
- connected the browser to the WebSocket/XML calculation protocol;
- helped separate heavy computation from the main server/UI process;
- diagnosed worker-state, cancellation, and UI integration issues;
- improved validation, error handling, documentation, and demo preparation;
- helped translate the mathematical experiment into a clear chess-related use case.

The developer made the project decisions, tested the live worker, and validated the results. Codex made the iteration loop substantially faster and helped turn a working calculation into a coherent product experience.

## Challenges and decisions

The UI must distinguish server connectivity from worker availability and must handle preparation, start, completion, cancellation, and error states without blocking. The matrix is directed, so the solver cannot assume symmetric costs. Production TLS keys and private infrastructure are intentionally excluded from this public repository.

## Next steps

- Compare exact and heuristic solvers on reproducible datasets
- Add route and search-tree visualizations
- Support larger benchmark instances
- Strengthen cancellation and per-request isolation
- Test chess-position transition-cost models
- Apply successful methods to related scheduling problems

## License

MIT
