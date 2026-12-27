# BidProof design system

**One idea: follow the line.** A tender check is a chain: requirement, evidence, verification, decision. BidProof draws that chain. A highlighter marks the tender's words, a line runs to the words in the business's paper, and it ends exactly where the proof ends.

## The stroke

**A clause is one stroke of the highlighter.** It is yellow as far as the documents prove the requirement, and hatched, in the colour of the result, where proof is missing. The right end of the stroke is the requirement itself.

- **Large**, in the proof view and on the home page, it carries the figures: ₹37,73,333 reaches 75% of the way to ₹50,00,000. The result stands at its right end.
- **Small**, on the verdict, in the clause strip and on the sample cards, it is a tally of all clauses.
- **In the PDF dossier** it is drawn from the same numbers.

The stroke is to scale only where a rule measured something: a sum, a count or a period. Without a measure, a proven clause is all yellow and any other clause is all hatched. A period is counted from the day of the check, and the interface says so.

## Four rules

1. **The desk and the sheet.** Documents lie on green baize, the cloth of an office table. Conclusions are stamped and written on paper. Green cloth is never a bar or a button.
2. **Yellow has one job: proof.** It marks words that were found on a real page, runs on as the line, and fills a clause as far as the proof reaches. A quotation that failed the check never gets it. The stages of a run turn yellow when they are done. The logo and the headline on the home page are the only decoration in this colour.
3. **Two voices.** Anek Latin is BidProof speaking. Tiro is a document speaking. You can tell who said something before you read it.
4. **Red, amber, violet and green only mean a result**, and a result always has an icon and words too. The one exception is the last day for questions in the action plan, which is violet like the clauses that need them.

## Materials

A tender is decided on paper, at a table, with a highlighter and a rubber stamp. The interface uses those four things and no others.

| Material | Where | Detail |
|---|---|---|
| Baize | The desk | Short wool hairs over a faint weave |
| Paper | Pages, sheets and slips | An even grain and a few longer hairs. A document of several pages shows the edges of the pages below it |
| Highlighter ink | Every yellow mark | Streaks along the stroke, darker where the tip was set down and lifted |
| Stamp ink | The verdict, and the three sample verdicts | Uneven ink and a slight tilt |

[`tools/make_textures.py`](../tools/make_textures.py) computes all of them from a fixed seed, about 65 KB together. No photograph or third-party picture is used. The average colour of each picture is the colour token of the same name, and contrast was measured on the finished page with the picture in place.

## Screens

| Screen | What it draws |
|---|---|
| Home, first view | Clause 3.2 of the sample: the tender's words and three yearly figures run to the point where the turnover falls short |
| Home, "Gemini proposes. The rules decide." | Clause 3.5: the certificate's date and the tender's date land on one scale, 12 days apart. A red line runs from the gap through Gemini's claim |
| Run | When a clause is matched, the words that decided it appear beside it, and the line appears with the result |
| Verdict | The answer as a stamp, the biggest obstacle, the first step and the tally. Below them the evidence map: every clause level with the exact words that decided it, so no lines cross |
| Proof | One clause: the deciding words in large type, their place on the real page, Gemini's reading, the stroke and the result |
| Action plan | The days until questions close and until bids close, to scale, then the steps by date and a draft letter |
| Agent record | Two columns: what Gemini said, and what the tools and rules answered |
| Upload | The tender and the business papers as their real first pages, joined by a line that turns yellow when both sides are there |

The evidence map can be filtered by result. It folds the proven clauses when there are more than eight. It was tried with a tender of 41 clauses, made up in the browser for the test.

## Tokens

All of them are in [`frontend/src/index.css`](../frontend/src/index.css).

| Group | Values |
|---|---|
| Ground | `desk` #173a2d, `desk-deep` #0d241b, `paper` #e9e8e1, `sheet` #fdfcf8 |
| Text | `ink` #1a1916, `soft` #55514a, `desk-soft` #cfe0d6 on the desk |
| Action | `press` #1a1916, the colour of ink. On the desk the main button is white |
| Mark | `mark` #ffe433 |
| Results | `ok` supported, `bad` not met, `gap` evidence missing, `ask` needs review. Each has a `tint` for labels and a `lit` tone for the desk |
| Type | `display` 78% width, weight 780, for decisions. `heading` 84% width, weight 720. Body at normal width, 17 px. `doc` for quotations and letters |
| Shape | Sheets 2 px, controls 4 px. Buttons are at least 44 px high on touch screens |
| Depth | `shadow-sheet` for paper on the desk, `stack` for a document of several pages, `shadow-slip` for paper on paper |
| Layout | One width, 88 rem. In the proof view, sheets lie side by side from 64 rem and are stacked below that. On low laptop screens (`short`) the space around the drawing shrinks, so that it fits one view |

## Parts

| Part | File | Use |
|---|---|---|
| `Stroke`, `StatusTag` | `components/Status.tsx` | One clause as a small stroke, one status as a label. `reach` is the share of a requirement that is proven |
| `Reach`, `Result`, `Claim` | `components/RuleCheck.tsx` | The large stroke with its figures, the result at its end, and Gemini's reading, struck out if a rule overruled it |
| `Ties` | `components/Ties.tsx` | Draws lines between elements that carry `data-tie`. It measures where they really are, so a line always ends on its mark |
| `PageProof`, `FullPage` | `components/PageProof.tsx` | The verified words in large type, and below them an excerpt of the real page, cut to whole lines of text. Opens the full page |
| `EvidenceMap`, `LiveMap` | `components/EvidenceMap.tsx` | Every clause and its papers, on the verdict and during the run |

The excerpts on the home page come from the sample PDFs. [`tools/make_illustration.py`](../tools/make_illustration.py) cuts them out and records where the marks belong.

## What a line means

| Line | Meaning |
|---|---|
| Solid yellow | The proof holds |
| Red with a cross | The paper is there, but the rule refused it |
| Dashed violet | A person must judge |
| Dashed amber with a loose end | Nothing was found |
| Red, from the gap through a quotation | The rule overruled Gemini |

## Motion

The mark is drawn, the line runs on, the gap fills in, and the claim is struck out. All of it ends within 1.4 seconds, and nothing waits for it: every result is on the page from the first frame. Only the signs that something is loading repeat. With reduced motion switched on, everything is still.

## Honesty in the interface

- A stage of a run is ticked only when the run's own record shows it happened. There is no estimated progress.
- When a rule overrules Gemini, its words are struck out but stay readable.
- Missing evidence is an empty, dashed place with the searches that were made. It never says that a document does not exist.
- Samples are labelled as fictional, and recorded answers are labelled as recorded.
- If a check fails, no result is shown, and the page says so.
- If the server is slow to answer because it was asleep, the page says that, keeps asking, and goes on by itself.

## Fonts

[`tools/make_fonts.py`](../tools/make_fonts.py) cuts Anek Latin to the widths and weights in use, with the rupee sign in a file of its own: 72 KB and 1 KB. The full files load only if a page needs a rare letter.

## What has been checked, and what has not

Checked in Chrome on the recorded samples at eight widths from 360 to 1920 px: no sideways scrolling, touch targets, names for controls, keyboard use, reduced motion, and the loading, error and empty states. Contrast was measured at 1366 px for more than 700 pieces of text against the pixels behind them.

The whole journey, from the home page to a finished upload form, was also run in Firefox and in WebKit, the engine of Safari, at laptop and phone size. The order and the names that a screen reader receives were read through in the browser's accessibility tree.

Not checked: Safari itself on a Mac or an iPhone, a real screen reader, and people who bid for a living. Known weak points:

- Below 1024 px the two documents of a proof are stacked, so they cannot be compared side by side.
- Long file names and long quotations are shortened in the evidence map. The proof view shows them in full.
- The agent record shows Gemini's own notes unedited, so an internal clause number such as "R9" can appear.
