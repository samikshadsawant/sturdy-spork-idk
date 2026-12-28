# Submission

**Design.** The network filters agent inputs by registry permissions and signs
requests and replies. Each agent starts at 30; checked work earns 5, invalid
work loses 20, and scores below 20 are blocked. Fake reviews do not affect
scores. This makes score boosting by reviews ineffective, but is not
tamper-proof: owner names are self-declared and scores are in memory.

**Attack results.** Impersonation: an impostor signs while claiming to be
support; the network charges the connected impostor, **30 → 10**, not real
support, which passes and goes **30 → 35**. Fake reviews: three 5-star reviews
are rejected, leaving the bad agent at **30 → 30**. Bad work: the careless
agent's 6-minute suggestion for a 5-minute slot is rejected, **30 → 10**;
valid support is tried and goes **30 → 35**. Rejoin: a new ID from the same
owner inherits **10** and stays blocked. A made-up new owner starts at **30**
and receives the task, but the careless activity fails checks and the new
agent falls to **10**. Thus, the new owner bypasses the score block, not the
activity checker.

**Limits and omissions.** Stolen agent private keys could permit forged
replies. Owners are not authenticated. The danger-word list is incomplete;
activity validation only checks listed values, duration, and stress range.
There is no database or persistent score/timetable storage, authentication,
or real teacher data. These are deliberately out of scope for this local
made-up-data prototype.

**Privacy receipt bonus.** The page shows fields actually sent and not sent
for each agent, without showing field values. This idea came from AI-assisted
planning around teachers' concern that they may feel watched. When enabled,
the Google Gemini API receives stress, free minutes, and the approved activity
list; it does not receive the note or timetable. The key is read from `.env`
and is not logged.

**AI log.** GitHub Copilot wrote the code and tests. Claude helped with
planning, writing prompts, and reviewing Copilot's reports. What went wrong:
TypeScript type errors, failed test runs, patches that did not apply, and
`network.ts` appeared to revert to an older version, probably because the web branch was started from main without the security and attack branches. The code was rebuilt and retested.
Rejected the AI-suggested duty-swap task to keep real-time teacher support;
dropped the plan to reuse an existing support-ticket repo; closed the
same-owner rejoin trick after its attack script showed it worked.
