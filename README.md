# BidProof

**The AI tender-readiness agent for India's MSMEs.** BidProof reads a tender and a business's own documents, checks every clause, and answers one question with proof: bid, don't bid, or ask a person first.

Built by team Hackbytes for the AI Agent Hackathon 2026 (Cosmicraft Labs × Unstop).

![A result: Don't bid, with the clauses that stand in the way and the first thing to do](docs/images/verdict.jpg)

**See it in one minute:** press **Watch a sample check**, then open clause 3.5. The AI agent calls a certificate valid. BidProof's rules find that it expires before bids close, and overrule the agent.

## The problem

Government tenders are a real market for small businesses, but the conditions are spread over long PDFs and later corrigenda. The proof is spread over certificates, work orders and declarations. Miss one mandatory clause and the bid is rejected after days of work and money spent. The [U.K. Sinha Committee report on MSMEs](https://www.rbi.org.in/Scripts/PublicationReportDetails.aspx?ID=924), published by the RBI, names complex paperwork and unclear requirements among the things that keep small firms out of public procurement.

Many products help you *find* tenders. BidProof checks whether *your documents actually satisfy one*.

## What it does

1. You upload the tender (with any corrigenda) and the documents you would submit.
2. An agent plans the work, extracts the clauses, extracts your evidence, matches them, searches for gaps, flags unclear wording and verifies the result. You watch each step.
3. You get a verdict, the tender's words and your own document for every clause with the exact quotation highlighted, a compliance matrix, a dated action plan, a draft letter to the authority, and PDF and CSV exports.

| Verdict | When |
|---|---|
| **Don't bid** | A mandatory clause is not met, or the closing date has passed |
| **Needs human review** | Mandatory evidence is missing, a clause is ambiguous, a page is unreadable, or the run is incomplete |
| **Bid** | Every mandatory clause has verified evidence. Shown as "potentially ready", never as official eligibility |

![Clause view: the tender clause and the vendor's certificate, with matching words highlighted](docs/images/proof.jpg)

## Why you can trust an answer

**The model proposes. Code decides.** Gemini reads, plans and chooses which tool to call. It cannot set a status or a verdict.

- **Every quotation is checked** word for word against the cited page. A quotation that is not there is dropped and logged.
- **Amounts and dates are computed by rules**, including lakh and crore notation, multi-year averages and expiry against the bid closing date.
- **Rules overrule the agent.** In the recorded sample the agent called an ISO certificate valid. It expires 12 days before bids close, so the clause is marked not met, and the interface says that the agent was overruled.
- **AI judgement alone never passes a clause.** Where no fixed rule applies, the result is "needs review".
- **"Not found" has to be earned.** The agent must search first, and the wording is "not found in your upload", never "you don't have it".
- **Nothing is skipped quietly.** Every sentence that puts a duty on bidders is compared with the extracted clauses. Unmapped ones block a "bid" verdict.
- **Documents are data.** Text inside a PDF that tries to instruct the agent cannot change a result, because results do not come from the model.

![The agent working, with clause results arriving live](docs/images/agent-running.jpg)

## Designed for the person who has to decide

- **The answer comes first**, with the clauses that stand in the way, the reason for each, and the first thing to do. Each clause opens its proof.
- **Each proof reads from top to bottom:** what the tender asks for, what the business can show, and what the check concluded. Both quotations are cut from the real pages, and the full page is one click away.
- **Yellow marks only checked quotations** on a page. Results always have an icon and words, never colour alone.
- **You can see the agent work, and see it corrected.** Refused steps and overruled claims stay in the log.
- **It works by keyboard and on a phone.** Arrow keys move through the clauses, every clause has its own link, and animation is off for people who ask their system for less motion.

## Run it

You need [uv](https://docs.astral.sh/uv/) and Node 22 or newer. uv installs the right Python by itself.

```bash
cp .env.example .env
cd frontend
npm ci
npm run build
cd ../backend
uv run uvicorn app.main:app --port 8000
```

Open <http://localhost:8000>. For live checks, put a free key from [Google AI Studio](https://aistudio.google.com) in `.env` and restart. Without a key, the recorded samples still work.

For frontend work, run `npm run dev` in `frontend/` next to the backend and open <http://localhost:5173>.

```bash
uv run pytest      # in backend/, 113 tests, no network needed
npm test           # in frontend/, 11 tests
```

## Try the samples

![The home page: a tender clause next to the figures that fall short of it](docs/images/home.jpg)

Three checks are ready on the home page. **The tender, the authority and both businesses are fictional**, and every page of every sample PDF says so.

| Sample | Expected verdict | Why |
|---|---|---|
| Vendor with gaps | Don't bid | Average turnover is ₹12,26,667 short, the ISO certificate expires too early, and there is no electrical licence |
| Strong vendor, unclear clause | Needs human review | Clause 3.4 asks for "adequate" experience in the "recent past" |
| Strong vendor, with corrigendum | Bid | The corrigendum gives clause 3.4 real numbers, and the vendor meets them |

- **Live run** calls Gemini now.
- **Recorded run** replays Gemini's saved answers from a real live run. Tools, quotation checks, rules and the verdict all run again. The interface labels it as recorded, with the date. A recording is refused if the sample files have changed since.

To test the upload, use the PDFs in [`samples/`](samples).

## How it works

```mermaid
flowchart LR
  U[Browser<br/>React] -->|PDFs| A[FastAPI]
  A --> P[PDF text and<br/>character positions]
  P --> L{Agent loop}
  L <-->|chooses the next tool| G[Gemini<br/>with fallback models]
  L --> T[9 tools]
  T --> C[Quotation check]
  T --> R[Rules: money, dates,<br/>document types]
  C --> V[Verdict and<br/>action plan]
  R --> V
  V --> U
  V --> E[PDF and CSV]
```

The agent's tools: `record_plan`, `extract_tender_requirements`, `extract_vendor_evidence`, `search_vendor_documents`, `match_evidence_to_requirement`, `verify_evidence_citation`, `check_mandatory_conditions`, `identify_ambiguity`, `generate_compliance_report`. The report is refused while anything is still open.

| Path | Contents |
|---|---|
| `backend/app/agent` | Agent loop, tools, prompts |
| `backend/app/rules` | Money, dates, vague wording, matching, coverage, verdict |
| `backend/app/documents` | PDF parsing, quotation check, search |
| `backend/app/llm` | Gemini adapter, fallback, recordings |
| `backend/app/export` | PDF and CSV |
| `frontend/src` | Web interface |
| `samples` | Fictional documents, their generator and the recordings |

**When Gemini is busy:** each model that times out or refuses is rested, and the next one takes over. The log shows every switch. If all models fail after the documents were read, fixed rules finish the job and the run is marked partial. If they fail earlier, the run fails with no result shown, and you can retry without uploading again.

**Stack:** Python, FastAPI, Pydantic, SQLite, pypdfium2, ReportLab, Google Gen AI SDK, React, TypeScript, Vite, Tailwind CSS.

The endpoints are described in [docs/API.md](docs/API.md), and interactively at `/api/docs`.

## Deploy

One container serves both the interface and the API.

```bash
docker build -t bidproof .
docker run -p 8000:8000 --env-file .env bidproof
```

For Render's free plan, choose **New > Blueprint**, select this repository and enter `GEMINI_API_KEY` when asked. [`render.yaml`](render.yaml) sets everything else.

- Run one instance only. Running checks live in that process's memory.
- Free Render services sleep after 15 idle minutes and take about a minute to wake. Stored checks are lost when that happens. The samples always work.
- Live runs are limited to 6 an hour per visitor and 40 a day in total to protect the Gemini quota. Change this with `LIVE_RUNS_PER_HOUR` and `LIVE_RUNS_PER_DAY`.

## Privacy

- Do not upload confidential documents. Text goes to Gemini's free service, and Google may use it to improve its products. The upload page says this and asks you to confirm.
- Uploads are deleted after 24 hours, or at once when you delete the check.
- There are no accounts. Each check has an unguessable link, and no endpoint lists checks. Anyone who has a link can open that check.
- The API key stays on the server.

## Known limitations

- PDF only, and no OCR. Scanned pages are detected and reported as unreadable. They never count as missing evidence.
- Tested on fictional English tenders. Long real tenders, other languages and complex tables have not been evaluated.
- Fixed rules cover common clauses: registrations, turnover, licences and their validity, past orders, deposits and declarations. Other clauses go to human review.
- Certificates are read, not verified with the issuer. GSTIN check digits and the GSTIN to PAN match are checked offline.
- Live speed depends on Gemini's free tier. Our live runs took from 15 seconds to a little over two minutes, with 7 to 10 model requests each. When the daily free quota is used up, only recorded samples run.
- BidProof supports a decision. It is not legal advice and does not decide eligibility. The tender documents and the procuring authority prevail.

## Licence

[Apache License 2.0](LICENSE). Every runtime library has a permissive licence, except the certificate list in `certifi`, which is used unmodified under MPL 2.0. The fonts use the SIL Open Font License. None is under the GPL or AGPL: PDFs are read with `pypdfium2`, not PyMuPDF. Details are in the [third-party notices](frontend/public/THIRD_PARTY_NOTICES.txt).
