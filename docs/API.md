# API

Base path `/api`. Interactive documentation is at `/api/docs`. Errors are JSON: `{"detail": "a message for people"}`.

| Method and path | Purpose | Notable errors |
|---|---|---|
| `GET /health` | Status, limits, and whether live runs are possible | |
| `GET /samples` | The three sample checks, each with the verdict it leads to and the paths of its files | |
| `GET /samples/files/{path}` | Download a fictional sample PDF | 404 |
| `POST /samples/run` | Start a sample. JSON: `{"scenario": "gaps" \| "unclear" \| "ready", "mode": "live" \| "recorded"}` | 429 hourly limit, 503 no key |
| `POST /validate` | Check one PDF (form field `file`). Returns page count and unreadable pages | 422 with the reason |
| `POST /analyses` | Start a check. Form fields `tender` and `vendor`, each repeatable | 422, 429, 503 |
| `GET /analyses/{id}` | The whole check: status, trace, requirements, evidence, findings, verdict, actions | 404 |
| `POST /analyses/{id}/retry` | Run a failed or partial live check again with the same files | 409, 429 |
| `DELETE /analyses/{id}` | Delete a check and its files | 409 while running |
| `GET /analyses/{id}/documents/{doc}/pages/{n}.png` | One page as an image | 404 |
| `GET /analyses/{id}/export.pdf`, `export.csv` | Dossier or compliance matrix | 409 until finished |

Starting a check returns `202` with `{"id": "..."}`. Poll `GET /analyses/{id}` until `status` is `completed`, `partial` or `failed`.

```bash
curl -F tender=@samples/tender/SAMPLE-Tender-LED-Street-Lights.pdf \
     -F vendor=@samples/vendor-shakti-deep/04-CA-Turnover-Certificate.pdf \
     http://localhost:8000/api/analyses
```

## Values

- **Run status:** `queued`, `running`, `completed`, `partial` (rules finished what the agent could not), `failed` (no result).
- **Clause status:** `supported`, `not_met`, `missing_evidence`, `needs_review`, `pending`.
- **Verdict:** `BID`, `DONT_BID`, `NEEDS_HUMAN_REVIEW`.
- **Trace outcome:** `ok`, `info`, `rejected` (a check refused the step), `blocked` (a rule stopped it), `error`.
