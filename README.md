# Alcovia Assistant Tools

This TypeScript service gives Alcovia’s AI assistant eight tools for student records, progress, scheduling, FAQs, escalation and feedback. It checks permissions on every call.

## Getting started

Requires Node.js 24.13+ and npm. Run from the repository root.

**Linux / macOS / Git Bash**

```bash
npm ci && npm start
```

**Windows PowerShell**

```powershell
npm ci; if ($LASTEXITCODE -eq 0) { npm start }
```

The server listens at `http://127.0.0.1:3000` by default. Set `PORT` to change the port.

| Command | Purpose |
| --- | --- |
| `npm start` | Start the server |
| `npm test` | Run isolated HTTP tests |
| `npm run check` | Type-check the project |

## API

- `GET /tools` returns tool descriptions and argument schemas.
- `POST /tools/<name>` runs a tool. See the [sample requests](data/sample_calls.json). Check `ok` even on HTTP 200.
- `POST /reset` restores the original data and clears the action log.

## Data findings and design decisions

- **Access.** The upstream app authenticates callers. Teens see themselves. Parent and coach links must agree both ways, so P007 sees only ST008. Unknown and inaccessible sessions return `forbidden`.
- **Privacy.** Family summaries exclude internal notes, including S010’s instructions and S012’s sensitive details.
- **Normalization.** Searches ignore case, spacing and apostrophes while keeping both Aaravs distinct. Progress uses inclusive bounds, DD/MM/YYYY for slash dates and an uppercase ID for L010.
- **Gaps and conflicts.** ST015 lacks a roadmap and progress history. ST002’s roadmap says the prototype is complete. L057 says it’s pending. We preserve both.
- **Sessions.** Using `meta.now`, S006 is past despite its status. S057 appears once. S068 remains visible despite the break.
- **Policies.** F017 requires 12 hours’ notice and allows three reschedules per student per month. F016 excludes December 30 through January 3.
- **Assumptions.** We measure notice against the existing start and count moves across roles by request month. Moves require active enrollment and a different future slot outside the break (IST). We allow adjacent bookings and reject student or mentor overlaps.
- **FAQs.** F017 and F018 supersede F002 and F003. Internal FAQs are coach-only. Contextual keywords can miss paraphrases.
- **Persistence.** One process logs successful actions to `actions_log.jsonl` and replays moves on startup. Nothing is sent externally.
