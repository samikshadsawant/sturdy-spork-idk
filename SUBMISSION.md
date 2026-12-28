# Submission

**Design.** The network filters agent inputs by registry permissions and signs
requests and replies. Each agent starts at 30; checked work earns 5, invalid
work loses 20, and scores below 20 are blocked. Extra-field requests are
checked against the connected agent's registry permissions; refused requests
return no data and incur a 20-point penalty. Fake reviews do not affect scores.
Re-registering an owner inherits that owner's lowest score. This makes score
boosting by reviews ineffective, but is not tamper-proof: owner names are
self-declared and scores are in memory.

**Attack results.** Impersonation: an impostor signs while claiming to be
support; the network charges the connected impostor, **30 → 10**, not real
support, which passes and goes **30 → 35**. Fake reviews: three 5-star reviews
are rejected, leaving the bad agent at **30 → 30**. Bad work: the careless
agent's 6-minute suggestion for a 5-minute slot is rejected, **30 → 10**;
valid support is tried and goes **30 → 35**. In the rejoin command, the
careless agent returns overlong work for the 1-minute setup and falls **30 →
10**. The good agent has no fitting activity and does not reply. The same
owner inherits **10**, is blocked, and receives no task. A made-up owner
starts at **30**, receives the later 5-minute task, and falls to **10**;
valid support passes, **30 → 35**.
Snoop: the agent requests the note, timetable, and teacher identity; all are
refused without values, **30 → 10**, then valid support passes, **30 → 35**.

**Web and privacy.** The teacher can confirm a suggestion on screen or request
another from the same network; already-shown activities are excluded.
Confirmation sends nothing to an agent. The privacy receipt reflects fields
actually sent and, if Gemini is called, records stress, free minutes, and the
approved activity list. It also shows refused extra-field requests. Logs do
not include the note.

**Limits and omissions.** Stolen agent private keys could permit forged
replies. Owners are not authenticated. The danger-word list is incomplete;
activity validation only checks listed values, duration, and stress range.
The field firewall is not a sandbox against code in the same process.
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
`network.ts` appeared to revert to an older version, probably because the web
branch was started from main without the security and attack branches. The
code was rebuilt and retested. Rejected the AI-suggested duty-swap task to keep
real-time teacher support; dropped the plan to reuse an existing support-ticket
repo; closed the same-owner rejoin trick after its attack script showed it
worked.
