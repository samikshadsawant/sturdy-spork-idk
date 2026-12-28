# Take a Small Break

**A trust network where AI agents help a stressed teacher, without any of them knowing her whole story.**

Agents find each other by skill, sign their replies, earn or lose trust through checked work, and are refused when they ask for more than they should.

## At a glance

| The brief asked for | What we built | Where to look |
| --- | --- | --- |
| Agent profiles | Skill, owner, allowed fields, score and status on every card | `src/registry.ts` |
| Discovery | Agents ask for a skill. No person picks the partner | `src/network.ts` |
| Teamwork | Check-in, schedule and support agents complete one task | `npm run demo` |
| Trust | Scores move on checked work, not on reviews | `src/network.ts` |
| Human control | Live log, stop one agent, Stop all, Resume | `npm run web` |
| Three attacks | Impersonation, fake reviews, bad work | `src/attacks/` |
| Our own feature | Privacy receipt and privacy firewall | `npm run attack:snoop` |

## Everything we built

### Meet the team
- **Check-in agent:** receives the stress level and note, then asks the network for free time.
- **Schedule agent:** sees only the timetable and finds the next free slot.
- **Support agent:** sees only stress and free minutes, and picks an approved activity.
- **Planted test agents:** a careless agent and a snooping agent, so the defences can be seen working. An impostor joins during its attack.

### Trust you can watch
- Every agent starts at **30**. Passing work earns **+5**, failing work costs **20**, and below **20** means blocked.
- Support agents are ranked by score. A tie goes to the one registered first.
- If a support agent fails, the network moves to the next one. Rejected work never reaches the teacher.
- Code checks the activity against the approved list, the free minutes and the stress range.
- A new agent from the same owner inherits that owner's lowest score.

### Secure messaging
- Ed25519 signatures on requests and replies. The network verifies every agent reply.
- Each request has a task ID and a one-time nonce, and the reply must match both.
- A claimed identity is compared with the agent actually connected.

### Privacy first
- The network removes every field an agent is not allowed to receive.
- **Privacy firewall:** a request for extra fields returns nothing, costs 20 points and is recorded.
- **Privacy receipt:** shows what each agent saw, did not see and was refused.
- The note goes only to check-in and is never written to logs.
- A danger-word check runs before any agent, and points to Tele-MANAS (14416).

### Optional AI, with a safety net
- Google Gemini can choose the activity from the approved list.
- It receives stress, free minutes and that list. Never the note or timetable.
- No key, an error, a timeout (5 seconds) or an invalid answer falls back to fixed rules.
- Gemini's choice goes through the same checker.

### The teacher stays in charge
- Five-level stress check-in with an optional note.
- Editable busy times, with invalid and overlapping slots rejected.
- Current time by default, with a demo time override.
- "Why this one?" explains each suggestion.
- "Try another" offers an activity not yet shown.
- Stop one agent, Stop all and Resume.
- "Delete my data" clears the current request, log and receipt. Scores are not reset.

### Activities that come alive
- **Breathing circle** that grows and shrinks, with no breath holding.
- **Ambient sound** generated in the browser, with play, pause and volume.
- **Soft focus reset** with gentle grounding prompts.
- Countdown, End button and Escape key. Nothing is sent while an activity runs.
- Other activities are shown as short text.

### Look and feel
- Calm neobrutalist design in green, cream, daisy and sky.
- Score labels and highlights when a score drops.
- Keeps the person informed with the active step and a readable log.

### Proof
- 24 automated tests.
- One command for each attack.
- A local server bound to `127.0.0.1`, using made-up data.

## Attacks

| Command | The attacker tries | The network answers | Score |
| --- | --- | --- | --- |
| `attack:impersonate` | Claim to be support | Identity mismatch, rejected | 30 → 10 |
| `attack:reviews` | Three fake 5-star reviews | Reviews never count | 30 → 30 |
| `attack:badwork` | Return work that is too long | Rejected, next agent used | 30 → 10 |
| `attack:snoop` | Read note, timetable, identity | Refused, nothing returned | 30 → 10 |
| `attack:rejoin` | Come back under a new name | Same owner stays blocked. **A made-up new owner gets through** | 10 / 30 |

Run each with `npm run <command>`.

## Diagrams

### 1. Use cases

```mermaid
flowchart LR
    T(["Teacher"])
    J(["Judge or tester"])
    G(["Gemini API, optional"])
    subgraph S["Take a Small Break"]
        U1(["Check in"])
        U2(["Edit busy times"])
        U3(["Start or change activity"])
        U4(["Stop or resume agents"])
        U5(["View log and privacy receipt"])
        U6(["Delete my data"])
        U7(["Run attack demos"])
        U8(["Choose activity"])
    end
    T --- U1
    T --- U2
    T --- U3
    T --- U4
    T --- U5
    T --- U6
    J --- U7
    U1 -. includes .-> U8
    U8 --- G
```

### 2. Architecture

```mermaid
flowchart TB
    UI["Web page"] <--> API["Local server"]
    API --> N["Agent network: discovery, filtering, signatures, scores, firewall"]
    N <--> C["Check-in agent"]
    N <--> SC["Schedule agent"]
    N <--> SU["Support agents"]
    SU -. optional .-> G["Gemini API"]
    SC --- TT[("Timetable")]
    SU --- AC[("Approved activities")]
```

### 3. Activity diagram

```mermaid
flowchart TD
    A(("Start")) --> B["Teacher submits stress level and note"]
    B --> C{"Danger words?"}
    C -- Yes --> H["Stop and point to Tele-MANAS 14416"]
    C -- No --> D["Check-in agent asks for free time"]
    D --> E["Schedule agent finds the next free slot"]
    E --> F["Pick the highest-scoring unblocked support agent"]
    F --> P{"Asked for extra fields?"}
    P -- Yes --> R["Refuse and subtract 20"]
    R --> F
    P -- No --> Q{"Identity, signature and work pass?"}
    Q -- No --> X["Reject and subtract 20"]
    X --> F
    Q -- Yes --> Y["Add 5 and show the activity"]
    Y --> Z{"Try another?"}
    Z -- Yes --> F
    Z -- No --> END(("End"))
    H --> END
```

Stop can interrupt before the next agent step or before a result is shown. If no agent can give a fitting activity, the request ends with an error.

### 4. Sequence diagram: one request

```mermaid
sequenceDiagram
    actor T as Teacher
    participant W as Web server
    participant N as Agent network
    participant C as Check-in
    participant S as Schedule
    participant K as Careless
    participant P as Snooping
    participant G as Support
    T->>W: Stress 4 and note
    W->>W: Danger-word check
    W->>N: Ask for check-in
    N->>C: Signed request with stress and note
    C->>N: Who can find free time?
    N->>S: Signed request with timetable
    S-->>N: Signed free slot
    N-->>C: Free slot
    C-->>N: Signed reply
    N->>K: Stress and free minutes
    K-->>N: Activity that is too long
    N->>N: Reject, score 30 to 10
    N->>P: Stress and free minutes
    P->>N: Request note, timetable, teacher
    N-->>P: Refused, score 30 to 10
    N->>G: Stress and free minutes
    G-->>N: Signed activity
    N->>N: Checks pass, score 30 to 35
    N-->>W: Approved activity
    W-->>T: Suggestion, log and receipt
```

### 5. Trust states

```mermaid
stateDiagram-v2
    [*] --> Active: registers with 30
    Active --> Active: work passes, plus 5
    Active --> Active: fails, minus 20, still 20 or more
    Active --> Blocked: fails, minus 20, now below 20
    Blocked --> Blocked: same owner rejoins
    Blocked --> [*]
```

### 6. Class diagram

```mermaid
classDiagram
    class AgentNetwork {
        +askBySkill(skill, input)
        +askSupport(input, excluded)
        +requestFields(fields)
        +submitReview(agentId, reviewerId, stars)
        +registerAgent(agent, runner)
        +scoreFor(agentId)
    }
    class AgentRegistryEntry {
        +id
        +owner
        +skill
        +allowedFields
        +publicKey
    }
    class Activity {
        +id
        +name
        +minutes
        +minStress
        +maxStress
    }
    class Timetable {
        +teacher
        +slots
    }
    AgentNetwork "1" o-- "many" AgentRegistryEntry
    AgentNetwork ..> Activity : checks
    AgentNetwork ..> Timetable : filters
```

## What we left out, and why

We kept the system small so that what is shown really works.

- **No database:** timetable edits last while the server runs. Each new web request starts scores afresh.
- **No logins:** owner names are self-declared, so a new owner can start again.
- **Scoring covers support agents' work:** check-in and schedule replies are signature-checked, not content-scored.
- **Not a sandbox:** agents run in one program. The firewall controls requests made through the network.
- **Basic safety check:** the danger-word list will miss cases. This is not medical advice or a crisis service.
- **Keys:** a stolen agent private key could be used to forge replies.

## Where the idea came from

A teacher may avoid asking for help if she thinks she is being watched. The privacy receipt and firewall let her see, and test, who saw what. The idea came out of AI-assisted planning.
