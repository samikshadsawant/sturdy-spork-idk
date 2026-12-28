**[See all features and diagrams](FEATURES.md)**
# Teacher activity helper

A small local demo that suggests an approved calming activity for a teacher's
next free timetable slot. The sample teacher, schedule, and activities are
made up. The web page can edit busy times in memory; the demo script uses a
fixed example.

The network filters fields by each agent's registry permissions and signs
requests and replies with Ed25519 keys. Support suggestions are checked against
the approved activity list, stress range, and free minutes. A basic danger-word
check runs before agents are asked. Agents can request additional fields from
the network; the caller is identified by its active network connection, and
only fields permitted by its registry entry can be returned. A refused request
returns no data, costs 20 score points, and logs field names without values.

## Setup

Use Node.js 22 or later, then install the project dependencies:

```sh
npm install
```

### Optional Gemini selection

Without credentials the support agent uses its rule-based choice. To enable
Gemini, copy `.env.example` to `.env` and set `GEMINI_API_KEY` and
`GEMINI_MODEL`. `.env` is ignored by Git. When enabled, the API receives the
stress level, free minutes, and approved activity list to choose an activity
ID; it does not receive the note or timetable. Missing configuration, a failed
or slow request, or an invalid ID falls back to the rule-based choice. The
network still validates the resulting activity.

## Commands

### Tests

```sh
npm test
```

Builds the TypeScript and runs the tests. Gemini tests use mocked responses and
do not call the real API.

### Demo

```sh
npm run demo
```

Runs with stress 4, note `Class was very hard today`, and time 11:00. It reports
the next free slot, the fields sent to agents, and the activity selected.
Gemini is used only when configured; otherwise the rule-based support agent
chooses the activity. The careless support agent's bad suggestion is rejected
and the valid support agent is tried.

### Local web page

```sh
npm run web
```

Open <http://127.0.0.1:3000>. The page starts with the sample timetable, lets
you add/edit/remove busy slots, and calculates free gaps. Busy times must be
valid, non-overlapping 24-hour times within the sample day. Requests use the current
local time unless an optional time override is supplied. Timetable edits are
held in memory while the server runs. Logs and receipts are for the current
request; scores are in memory for that request's network and reset on a new
request.
The result shows the activity, its duration, and why it fits the selected
stress level and free time. Confirming is on-screen only. “Suggest something
else” runs another support step on the same network and excludes activities
already shown. Stop controls apply to that step as well. Logs never include
the note. The privacy receipt reports fields actually sent; when called,
Gemini receives stress, free minutes, and the approved activity list. The
privacy receipt also marks extra fields that an agent requested and the
network refused.
“Delete my data” clears the current request data without resetting its scores.

### Attack demonstrations

Each command builds the project and prints the attempted attack, network
response, and relevant score changes.

| Command | Expected result |
| --- | --- |
| `npm run attack:impersonate` | The impostor claims to be support. Its connected identity is used instead; impostor score goes **30 → 10**, while the real support agent passes checks and goes **30 → 35**. |
| `npm run attack:reviews` | Three fake 5-star reviews are rejected. The bad agent's score remains **30 → 30**. |
| `npm run attack:badwork` | The careless agent returns a 6-minute activity for a 5-minute slot. It is rejected and goes **30 → 10**; valid support goes **30 → 35**. |
| `npm run attack:rejoin` | On the **1-minute** setup task, careless support returns work that is too long and falls **30 → 10**; the good agent has no fitting activity and does not reply. The same-owner agent inherits **10**, is blocked, and receives no task. The made-up owner starts at **30**, receives the later 5-minute task, and falls **30 → 10** after returning 6-minute work. Valid support passes, **30 → 35**. |
| `npm run attack:snoop` | Snooping support asks for the note, timetable, and teacher identity. All are refused without returning values; its score falls **30 → 10**. Good support completes the task and goes **30 → 35**. |

Support runs also try the registered snooping agent, which is refused and
penalized **30 → 10** in that run. Fake-review demonstrations do not run a task.
## Current limits

Scores and timetable edits are not persisted between server runs. Owners are
self-declared; the rejoin demo illustrates that a new owner can start fresh.
The danger-word list is incomplete, and activity checks are basic data checks,
not clinical guidance or a safety assessment. The field firewall is not a
sandbox against code running in the same process.
