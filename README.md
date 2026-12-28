# Take a Small Break

Agents help a teacher without any of them knowing her whole story.

## Why this matters

- A study conducted in 2025 among 111 private school teachers in Ernakulam,
  Kerala, found
  64.0% had moderate and 6.3% high occupational stress.
  [Study](https://pmc.ncbi.nlm.nih.gov/articles/PMC13419324/)
- OECD TALIS 2024 reports that, on average, about half of teachers report too
  much administrative work as a source of stress.
  [TALIS 2024](https://www.oecd.org/en/publications/results-from-talis-2024_90df6235-en/full-report/the-demands-of-teaching_0e941e2f.html)

Stress builds during the school day. The idea is private help fitted to a free
slot. We have not tested whether this reduces stress.

## How it works

```mermaid
flowchart LR
    T[Teacher] -->|stress and optional note| C[Check-in]
    C -->|asks by skill| N[Network]
    N -->|timetable only| S[Schedule]
    S -->|next free slot| N
    N -->|free slot| C
    C -->|stress and free minutes by skill| N
    N -->|stress and free minutes| U[Support]
    U -->|activity| N
    N --> K[Plain-code checker]
    K -->|approved result| T
```

Agents use the network rather than calling each other. The network filters
fields before delivery. See [FEATURES.md](FEATURES.md) for the full feature
list and diagrams.

## Brief requirements

| Requirement | Where it is met |
| --- | --- |
| Sample timetable and approved activity list | `data/timetable.json`, `data/activities.json` |
| Check-in, schedule, and support roles with registry permissions | `src/registry.ts`, `src/agents/` |
| Skill discovery and field filtering | `src/network.ts` |
| Signed requests/replies, task IDs, and one-time nonces | `src/signing.ts`, `src/network.ts` |
| Danger check before agents; check support activity against data, stress, and time | `src/flow.ts`, `src/network.ts` |
| Scores, blocking, review handling, and owner rejoin | `src/network.ts` |
| Attack commands and examples | `src/attacks/`, `package.json` |
| Timetable editor, stop/resume controls, experiences, receipt, and log | `src/web-server.ts`, `src/web-flow.ts`, `web/` |
| Optional Gemini activity choice and rule-based fallback | `src/gemini.ts`, `src/agents/support.ts` |

## Quick start

```sh
npm install
npm test
npm run demo
npm run web
```

The demo uses stress 4, note `Class was very hard today`, and time 11:00.
For a web demo, enter `11:00` in the optional time override; otherwise the
page uses the current local time. `npm run web` listens on
<http://127.0.0.1:3000>.

### Attack commands

Each command below starts with fresh agent scores.

| Command | Attempt and result |
| --- | --- |
| `npm run attack:impersonate` | Careless support returns 6 minutes for 5 and is rejected (**30 → 10**); snooping support's extra fields are refused (**30 → 10**); the impostor claims to be support and is rejected (**30 → 10**). Real support passes (**30 → 35**). |
| `npm run attack:reviews` | Three new accounts submit 5-star reviews for careless support. All are rejected; its score stays **30 → 30**. |
| `npm run attack:badwork` | Careless support returns 6 minutes for a 5-minute task and is rejected (**30 → 10**). Snooping support is refused and falls **30 → 10**. Real support passes (**30 → 35**). |
| `npm run attack:rejoin` | On the 1-minute setup, careless and snooping support each fall **30 → 10**; no activity fits. Same-owner rejoin starts and stays at **10**, is blocked, and gets no task. A made-up new owner starts at **30**, receives the 5-minute task, returns 6-minute work, and falls **30 → 10**. Real support then passes (**30 → 35**). |
| `npm run attack:snoop` | Careless support's 6-minute result for 5 is rejected (**30 → 10**). The snooper's requests for note, timetable, and teacher identity are refused without values (**30 → 10**). Real support passes (**30 → 35**). |

## Privacy and limits

The receipt shows fields actually sent, fields not sent, refused field requests,
and Gemini's fields when called. The firewall identifies agents by their active
network connection. A request containing any field outside registry
permissions is refused as a whole; no data is returned, and the refusal log
contains field names, not values. The note is not written to the live log.

All teacher data is made up. To enable Gemini, copy `.env.example` to `.env`
and set `GEMINI_API_KEY` and `GEMINI_MODEL`. Gemini receives stress, free
minutes, and the approved activity list, never the note or timetable. If
configuration is missing, the request fails or times out after 5 seconds, or
the ID is invalid, the rule-based choice is used. The network still checks it.

There is no database; scores and timetable edits are in memory. Owners are
self-declared, so a made-up new owner can rejoin. A stolen private key could
forge replies. The danger-word list is incomplete, activity checks are basic
and not clinical guidance, and the firewall is not a sandbox against code in
the same process.

## Future scope — not built

Real teacher testing; school calendar sync; saved reputation; owner
verification; separate sandboxed agents; more languages; and counsellor
contact chosen by the teacher.
