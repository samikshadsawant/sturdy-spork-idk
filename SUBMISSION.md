# Project submission

## Design and score checks

Check-in receives stress and an optional note after a plain-code danger check.
Agents request other skills through the network, which filters fields by
registry permissions. Ed25519-signed requests and replies carry task IDs and
one-time nonces. Schedule receives the timetable; support receives stress and
free minutes. Plain code checks support replies against the approved activity
list, stress range, and free time.

Passing work adds 5 points; invalid work or forbidden field requests subtract
20; scores below 20 are blocked. Fake reviews do not change scores. This makes
review-based score boosting ineffective. Same-owner registrations inherit the
lowest score for that owner, but owners are self-declared: a made-up new owner
can rejoin with 30.

## Attack results

| Attack | What happened; relevant scores before → after |
| --- | --- |
| Impersonation | Careless work, snooping request, and impostor claim each cost **30 → 10**; real support passes **30 → 35**. |
| Fake reviews | Three 5-star reviews are rejected; careless agent stays **30 → 30**. |
| Bad work | Careless returns 6 minutes for 5 and falls **30 → 10**; snooping request is refused **30 → 10**; real support passes **30 → 35**. |
| Rejoin | On the 1-minute setup, careless and snooping agents fall **30 → 10**; no activity fits. Same owner is **10 → 10**, blocked, and gets no task. Made-up owner starts **30**, receives a 5-minute task, returns 6-minute work, and falls to **10**. Real support passes **30 → 35**. |
| Snooping | Careless returns 6 minutes for 5 and falls **30 → 10**; note, timetable, and teacher requests are refused and snooping agent falls **30 → 10**; real support passes **30 → 35**. |

## What we left out

This prototype uses made-up data and has no database or saved reputation.
Real teacher testing, school calendar sync, owner verification, separate
sandboxed agents, more languages, and teacher-chosen counsellor contact are
not built; these need more than this local demo. Owners remain self-declared,
so a made-up owner can rejoin. A stolen private key could forge replies. The
danger-word list is incomplete, activity checks are basic rather than
clinical, and the firewall is not a same-process sandbox.

## Our feature

The privacy receipt and firewall show which fields agents saw or requested.
The idea came from AI-assisted planning around the concern that teachers may
fear being watched. If enabled, Gemini receives stress, free minutes, and the
approved activity list, not the note or timetable.

## AI log

- **Used:** GitHub Copilot for code and tests; Claude for planning, prompts and
  review; ChatGPT and Grok for research.
- **Got wrong:** Type errors, failed patches, `network.ts` reverting to an
  older version, and a new feature breaking the rejoin defence while tests
  passed.
- **Changed or rejected:** Rejected the duty-swap task to keep teacher support;
  dropped reuse of an existing repo; fixed the rejoin defence.
