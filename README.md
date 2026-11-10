# UGBS EPPMS Backend

Phase 1 (Foundation & Core HR), Phase 2 (Attendance & Daily Task Management), and Phase 3
(KPI/Target Management + Reporting Rollups) API, plus notifications, validation, and security hardening.

## Structure

```
ugbs-eppms-backend/
  app.js              — Express app, middleware, route mounting
  server.js           — entry point
  /routes             — route definitions
  /controllers        — request/response handling
  /services           — business logic (Prisma calls live here)
  /middleware         — auth, role checks, validation, file upload
  /config             — Prisma client + Cloudinary config
  /utils              — geo distance helper (geofence check)
  /prisma
    schema.prisma      — MySQL data model
  /__tests__          — Jest test suite
```

No `src/` folder — matches the flat structure convention.

## Setup

1. Install dependencies:
   ```
   npm install
   ```

2. Copy `.env.example` to `.env` and fill in your MySQL connection string, JWT secret, and Cloudinary credentials:
   ```
   cp .env.example .env
   ```

3. Create the database in MySQL (name should match your `.env` DATABASE_URL), then run the initial migration:
   ```
   npx prisma migrate dev --name init
   ```
   This creates all tables (employees, attendance, tasks, leave requests, approvals, KPIs, targets, notifications, etc.)
   and generates the Prisma client. If `npm install` didn't already trigger client generation, run:
   ```
   npx prisma generate
   ```

4. Seed the database with test data:
   ```
   npm run prisma:seed
   ```
   Creates 2 departments, 1 office location (Accra HQ coordinates, 100m radius), 2 KPIs, and one
   account per role — all using the password `Password123!` (change this in `prisma/seed.js` before
   using it anywhere beyond local development):
   - `ceo@ugbs.edu.gh` — CEO
   - `deputyceo@ugbs.edu.gh` — Deputy CEO
   - `hr@ugbs.edu.gh` — HR
   - `supervisor@ugbs.edu.gh` — Supervisor (Ama's supervisor)
   - `employee@ugbs.edu.gh` — Employee

   Safe to re-run — uses `upsert`/`findFirst-or-create` throughout, so it won't duplicate records.

5. Start the dev server:
   ```
   npm run dev
   ```
   Server runs on `http://localhost:5000` by default (health check at `/health`).

## Agency performance reports

The Reports page can generate quarterly, half-year, and annual agency reports using the
provided Ministry reporting template. The generator combines aggregated EPPMS metrics with
the agency profile, action-plan achievements, and reform details entered by the user. It
requires the caller to have `reports.view.company`.

Configure `OPENAI_API_KEY` in the backend environment (and optionally `OPENAI_MODEL`,
which defaults to `gpt-4o-mini`). Keep the key on the backend; never add it to the frontend
environment. Submitted report context and aggregated metrics are sent to OpenAI to produce
the draft. Review and verify it before official submission. The report can be printed or
saved as a PDF from the browser.

## Annual operating budgets

The Reports page can also prepare an annual operating-budget draft from up to three years of
approved voucher history, issued payroll aggregates, current pending money requests, and the
caller's accessible shared documents. OpenAI constructs proposed budget lines and amounts from
those sources; the report does not present source records as if they were a budget. AI amounts
are checked against cited financial evidence, duplicate source allocations are rejected, and
document amounts require an exact quote that contains the cited currency amount. Voucher
history is used to distinguish repeated patterns from one-off costs; a recurring line requires
repeated historical voucher evidence. User-entered non-payroll adjustment percentages are
applied after the evidence-bounded AI amount. Department payroll projections are sent only as
department-level aggregates, bounded by the historical run rate, and AI generates the proposed
department payroll lines before the payroll adjustment is applied.

Voucher approvals are not proof of cash payment. Approved voucher values and pending requests
without a reliable cost centre remain company-wide/unassigned. Only currently pending requests
are included as provisional needs; actioned requests are excluded because they have become
vouchers, and declined requests are excluded. Voucher credits are excluded from budget lines.
The budget uses department-level payroll totals only; individual payslip identifiers and names
are not queried or sent to OpenAI. Payroll uses the months with issued slips across the company
to avoid overannualizing departments with sparse records. Where payroll months are missing, that
run-rate estimate is explicitly provisional. Treat the generated budget as a working draft and
review source coverage, assumptions, and management priorities before approval.

The generator requires `budget.generate` and the backend `OPENAI_API_KEY`. Run
`npm run prisma:seed` to add the permission to the default finance and management roles
in an existing database; users may need to sign in again to refresh permissions. The
endpoint is `POST /reports/budget/generate`.

Only accessible, non-private, unencrypted shared documents are considered; private Vault
files are excluded. Supported formats are text-based PDF, DOCX, XLSX, CSV, and TXT.
Scanned PDFs/OCR and legacy XLS files are not supported. Processing is limited to 50
documents, 8 MiB per file, and 90,000 extracted text characters total; omissions and
extraction limits are reported in the result. Document text is redacted for common
contact, staff, and account identifiers before being sent to OpenAI. Documents may inform
planning rationale, but only explicit, quoted currency amounts can support a document-based
budget amount. Individual payroll documents remain excluded.

## Office procurement

The Procurement workspace supports office-supply requests from any employee. Requests
are routed to staff granted the `procurement.manage` permission, who can manage the supplier
directory, enter and compare supplier quotations, record quality/price/delivery/service
evaluations, select an award, and send it to Finance. The Accountant creates a linked
payment voucher from the award; it remains a normal voucher draft and continues through
the existing voucher authorisation and approval workflow. Payment terms (mobilization or
full payment after execution) are recorded for review and do not block voucher creation.

Delivery follow-up records on-time performance, received-product quality, inspection
result, installation completion, and after-sales notes. Supplier track records are
calculated from completed procurements, not invented for new suppliers. After applying
the expanded Prisma schema (`npx prisma db push` where this project is managed without
migrations), a Super Admin should create `procurement.manage` and `nav.procurement.view`
in Roles & Permissions, grant them to the appropriate roles, assign those roles to staff,
and enter supplier records in the Procurement workspace. The seed script does not create
Procurement roles, permissions, or suppliers. Users should sign in again to refresh
permission changes.

The module is available at `POST/GET /procurement`; Procurement management endpoints use
`procurement.manage`, while creating the linked payment voucher requires `vouchers.create`.
Employees can see their own requests, Procurement permission holders see the work queue,
and voucher creators see awards submitted to Finance.

## Setting up an office location (needed before attendance check-in works)

If you ran `npm run prisma:seed`, one is already created for you ("UGBS Head Office", Accra coordinates,
100m radius). To add another manually:
```
POST /setup/office-locations
{ "name": "UGBS Head Office", "latitude": 5.6037, "longitude": -0.1870, "radiusMeters": 100 }
```
(Requires an HR or CEO account.)

## Cloudinary (task evidence uploads)

Sign up at cloudinary.com, grab your Cloud Name, API Key, and API Secret from the dashboard,
and add them to `.env`. Evidence photos/videos uploaded via `POST /tasks/evidence/upload`
are streamed directly to Cloudinary (in-memory, never written to disk) into a
`ugbs-eppms/task-evidence` folder, and the returned secure URL is saved against the task.

## Core endpoints

| Method | Route | Description |
|---|---|---|
| POST | /auth/register | Create an employee account (HR/CEO only, validated) |
| POST | /auth/login | Login, returns access + refresh token (rate-limited: 10 attempts / 15 min) |
| POST | /auth/refresh | Exchange a valid refresh token for a new access + refresh token pair |
| POST | /auth/logout | Revoke a refresh token |
| GET | /employees | List employees (HR/Supervisor/Deputy CEO/CEO only) |
| GET | /employees/:id | Get one employee |
| PUT | /employees/:id | Update employee (HR/Deputy CEO/CEO only) |
| POST | /attendance/checkin | Check in — validates GPS against office geofence |
| POST | /attendance/checkout | Check out |
| GET | /attendance/me | My attendance history |
| POST | /leave | Submit a leave request (auto-creates approval chain, notifies first approver) |
| GET | /leave/me | My leave requests |
| POST | /tasks | Create a task |
| POST | /tasks/evidence | Attach evidence via an already-hosted `fileUrl` |
| POST | /tasks/evidence/upload | Upload a file (multipart, field name `file`) — streamed to Cloudinary |
| POST | /tasks/submit | Submit task for verification (auto-creates approval chain) |
| GET | /tasks/me | My tasks |
| GET | /approvals/pending | Everything currently awaiting your decision (leave + task approvals, with requester details) |
| GET | /approvals/history | Full audit trail of resolved approvals — who approved/rejected what, and when (HR/Deputy CEO/CEO/Super Admin) |
| POST | /approvals/act | Approve or reject the current step (notifies requester and/or next approver) |
| POST | /setup/departments | Create a department (HR/CEO only) |
| GET | /setup/departments | List departments |
| POST | /setup/office-locations | Create an office location for geofencing (HR/CEO only) |
| GET | /setup/office-locations | List office locations |
| POST | /kpis | Define a KPI with a weight (HR/CEO only) |
| GET | /kpis | List KPI definitions |
| POST | /kpis/targets | Set a target for an employee/KPI/period (Supervisor+) |
| POST | /kpis/targets/actual | Record the actual value — auto-computes score (Supervisor+) |
| GET | /kpis/targets/me | My targets |
| GET | /kpis/targets/employee/:employeeId | A specific employee's targets, optionally `?period=` (Supervisor+) |
| GET | /kpis/targets/employee/:employeeId/:period/summary | Overall weighted KPI score for a period |
| GET | /reports/attendance/:employeeId?from=&to= | Attendance rollup for any date range (Supervisor+) |
| GET | /reports/tasks/:employeeId?from=&to= | Task completion rollup for any date range (Supervisor+) |
| GET | /reports/department/:departmentId?from=&to= | Department-wide attendance rollup (HR+) |
| GET | /reports/company?from=&to= | Company-wide attendance rollup (Deputy CEO/CEO) |
| GET | /notifications/me | My notifications (`?unreadOnly=true` to filter) |
| PUT | /notifications/:id/read | Mark a notification read |

All routes except `/auth/*` and `/health` require a `Authorization: Bearer <token>` header.

## Weekly/Monthly/Quarterly/Annual rollups (Modules 9-12)

These are all the same two endpoints (`/reports/attendance/:employeeId` and `/reports/tasks/:employeeId`)
called with a different `?from=&to=` date range — the client decides whether that's a week, a month,
a quarter, or a year. No separate endpoint per period; keeps the aggregation logic in one place
(`services/reportService.js`).

## Approval chain pattern

`services/approvalService.js` is a generic engine — pass an ordered list of approver employee IDs
(e.g. `[supervisorId, hrId, deputyCeoId]`) and it builds a multi-step chain that both
`leaveService.js` and `taskService.js` reuse. It also fires notifications automatically: the first
approver gets notified when a chain is created, each subsequent approver gets notified when it becomes
their turn, and the original requester gets notified on final approval or rejection.

`GET /approvals/pending` only shows what's still awaiting a decision. Once something is approved or
rejected, it disappears from that list — `GET /approvals/history` is the audit trail for that: every
resolved approval, with the requester, the entity (leave request or task, including its details), and
every step's approver name and `actedAt` timestamp. Restricted to HR/Deputy CEO/CEO/Super Admin.

## Roles — now dynamic, not hardcoded

Roles used to be a fixed enum (`EMPLOYEE, SUPERVISOR, HR, DEPUTY_CEO, CEO, SUPER_ADMIN`). They're now a
real `Role` table, managed by Super Admin through `/admin/roles` — new roles (e.g. `BOARD_CHAIRMAN`) can
be created without touching code. **The API contract hasn't changed**: `employee.role` in any response
is still a plain string (`"CEO"`, not `{ id, name }`), so nothing on the frontend needed to change for
this.

What's genuinely new:
- `BoardMember` can now optionally hold a real `Role` too (`roleId`), separate from its `title` field
  (which stays purely a display label like "Board Chairman"). This is what actually lets an external
  board member — someone with no staff Employee account at all — hold real authority. Before this, the
  only way a board member got real permissions was by *also* being staff.
- A `Permission` catalog and `RolePermission` join table exist as groundwork, seeded with a starter set
  (`employees.manage`, `tasks.approve`, `board.manage`, etc.) and sensible default assignments per role.
  **These aren't enforced yet** — every existing route still checks access via
  `requireRole("HR", "CEO", ...)` comparing against the role's `name`, exactly as before. Migrating
  routes over to `requirePermission("some.key")` checks is a deliberately separate, later pass — doing
  it all at once across 20+ route files alongside a schema change was judged too risky to do in one go.

### Endpoints (Super Admin only)

| Method | Route | Description |
|---|---|---|
| POST | /admin/roles | Create a role |
| GET | /admin/roles | List roles, with permission counts |
| GET | /admin/roles/:id | Get one role with its full permission list |
| PUT | /admin/roles/:id | Update name/description (blocked for system default roles' names) |
| DELETE | /admin/roles/:id | Delete a role (blocked if it's a system default, or still assigned to anyone) |
| PUT | /admin/roles/:id/permissions | Replace a role's entire permission set — pass `{ permissionKeys: [...] }` |
| POST | /admin/permissions | Add a new permission to the catalog |
| GET | /admin/permissions | List the permission catalog |

To give an employee or board member a role, pass its **name** as a string — `role` on
`POST /auth/register` / `PUT /employees/:id`, or `roleName` on `POST /board/members` /
`PUT /board/members/:id`. The role must already exist (Super Admin creates it first) — registration
fails with a clear error otherwise, rather than silently defaulting to something.

## KPI scoring

Setting a target (`POST /kpis/targets`) just records the target value. Recording the actual
(`POST /kpis/targets/actual`) computes `score = min(actual/target, 1) * kpi.weight` — capped at the
KPI's weight so overperformance doesn't skew the aggregate. The summary endpoint sums scores against
total possible weight to give a single 0-1 ratio for a given employee/period.

## Auth tokens

Login returns two tokens:
- **Access token** — JWT, expires in 1 hour, sent as `Authorization: Bearer <token>` on every request
- **Refresh token** — opaque random string, valid 30 days, stored server-side only as a SHA-256 hash (never in plain text)

When the access token expires, call `POST /auth/refresh` with the refresh token to get a new pair —
the old refresh token is revoked on use (rotation), so a leaked-and-reused old token gets rejected.
`POST /auth/logout` revokes a refresh token immediately (e.g. on explicit sign-out).

## Notification delivery

`services/notificationService.js` always writes the in-app `Notification` record first, then attempts
delivery over two channels in parallel (best-effort — a failed channel never blocks the in-app record
or the other channel):
- **Email** via Nodemailer (`config/mailer.js`) — set `SMTP_HOST`/`SMTP_USER`/`SMTP_PASS` in `.env`; if
  `SMTP_HOST` is unset, email is skipped silently (useful in early dev before you've set up SMTP)
- **SMS** via mNotify/BMS (`config/smsGateway.js`) — set `MNOTIFY_API_KEY`; same silent-skip behavior if unset.
  **Verify the request shape against mNotify's current API docs before going live** — the implementation
  follows their commonly documented "quick send" pattern, but confirm it matches your account's exact
  integration details before relying on it.

## Validation & security

- All meaningful POST bodies (auth, attendance, leave, tasks, approvals, KPIs) are validated with
  `zod` schemas in `middleware/validate.js` — invalid input returns `422` with per-field messages.
- `helmet` is applied globally for standard HTTP security headers.
- `/auth/login` is rate-limited (10 attempts / 15 minutes per IP) via `express-rate-limit`.
- Refresh tokens are hashed at rest and rotated on every use (see above).

## Tests

```
npm test
```
Runs Jest + Supertest. Included:
- `__tests__/geo.test.js` — pure unit tests for the Haversine geofence distance calculation
- `__tests__/tokenHash.test.js` — pure unit tests for the refresh token hashing (determinism,
  uniqueness, never stores the raw token)
- `__tests__/app.test.js` — health check, validation rejection cases across auth/refresh/logout,
  and unauthenticated-access rejection on protected routes

**Note:** the integration tests in `app.test.js` need a generated Prisma client to even boot the app
(since it's required by every route file). In the sandbox used to build this, `prisma generate` couldn't
run because outbound access to Prisma's engine-binary host was blocked by the container's network rules —
so only `geo.test.js` and `tokenHash.test.js` (both dependency-free pure functions) were actually verified
end-to-end here. On your machine, once `npx prisma generate` has run (automatic during `npm install` with
normal internet access), `app.test.js` should run the same way — worth confirming with `npm test` locally.

## Board Governance Module (Phase 1 + 2)

A separate module for UGBS Board activity — member profiles, committees, meeting scheduling,
invitations/RSVP, digital check-in with a quorum dashboard, and minutes with version history and
approval. Reuses the same Approval and Notification engines as the rest of the system rather than
building parallel ones.

### Why board members aren't just Employees

Many board members are external directors with no UGBS staff account, so they can't log in the way
HR/CEO do. `BoardMember` is a separate model:

- **Linked** — `employeeId` is set when someone is both staff and a board member (e.g. the CEO). They
  log in through the normal `POST /auth/login`; if a linked `BoardMember` exists, the response includes
  `boardMemberId` and every board endpoint becomes accessible in the same session.
- **Standalone** — `employeeId` is null, `passwordHash` is set directly on the `BoardMember` row. They
  log in through `POST /board/auth/login` instead. `POST /auth/refresh` and `POST /auth/logout` work
  for both cases already — `authService.refresh()` branches on whichever field the stored
  `RefreshToken` has set.

`ApprovalStep.approverId` and `.boardApproverId` are both optional now (exactly one set per step), so a
Minutes approval chain can mix an internal Company Secretary and an external Chairman in the same
chain. `Notification` gained the same optional `employeeId`/`boardMemberId` split, so board members
without a staff account still get in-app/email/SMS notifications for meeting invites and reminders.

### Endpoints

| Method | Route | Description |
|---|---|---|
| POST | /board/auth/login | Standalone board member login (external directors only) |
| POST | /board/members | Create a board member — linked to an Employee, or standalone with a password (CEO/Deputy CEO/Super Admin) |
| GET | /board/members | List board members (HR/Deputy CEO/CEO/Super Admin) |
| GET | /board/members/:id | Get one board member, with committee memberships and COI declarations |
| PUT | /board/members/:id | Update a board member |
| DELETE | /board/members/:id | Deactivate a board member (CEO/Super Admin) |
| POST | /board/members/me/conflict-of-interest | Self-declare a conflict of interest (any board member) |
| POST | /board/committees | Create a committee |
| GET | /board/committees, /board/committees/:id | List/get committees with membership |
| POST | /board/committees/:id/members | Add a board member to a committee, with a role (Chairperson/Vice/Member/Secretary) |
| DELETE | /board/committees/:id/members/:boardMemberId | Remove a committee member |
| POST | /board/meetings | Schedule a meeting (BOARD or COMMITTEE scope) |
| GET | /board/meetings, /board/meetings/:id | List/get meetings (staff oversight roles OR any board member) |
| GET | /board/meetings/me/invitations | A board member's own invitations |
| POST | /board/meetings/:id/invite | Auto-invite every active board member (BOARD) or committee member (COMMITTEE) — notifies each one |
| POST | /board/meetings/:id/rsvp | Respond to an invitation (Accepted/Declined/Excused) |
| POST | /board/meetings/:id/checkin | Digital check-in — GPS optional, `virtual` flag for remote attendance |
| GET | /board/meetings/:id/attendance | Attendance list for a meeting |
| GET | /board/meetings/:id/quorum | `{ totalInvited, presentCount, quorumThreshold, quorumMet }` — simple majority of invitees |
| POST | /board/minutes | Create a draft (first version recorded automatically) |
| PUT | /board/minutes/:id | Edit — creates a new version, keeps prior ones |
| GET | /board/minutes/meeting/:boardMeetingId | Get minutes + version history + approval status for a meeting |
| POST | /board/minutes/:id/submit | Submit for approval — pass `approverSteps: [{employeeId} | {boardMemberId}]` in order |

Minutes approval reuses the existing `/approvals/pending`, `/approvals/history`, and `/approvals/act`
endpoints — a Minutes approval shows up there exactly like a leave request or task does, just with
`entityType: "MINUTES"`.

### Online/virtual meetings

`BoardMeeting.mode` (`IN_PERSON`/`VIRTUAL`/`HYBRID`) + `meetingLink` — a Zoom/Teams/Google Meet URL.
Creating a meeting with `mode: "VIRTUAL"` or `"HYBRID"` requires `meetingLink` to be set. The link is
included in the invitation notification automatically. Attendance already had a `VIRTUAL` status from
Phase 2 (`POST /board/meetings/:id/checkin` with `virtual: true`), so remote attendees count toward
quorum the same way in-person ones do.

### Phase 3 — Decision Register & Action Tracker

| Method | Route | Description |
|---|---|---|
| POST | /board/decisions | Create a decision/resolution (CEO/Deputy CEO/Super Admin) |
| GET | /board/decisions | List decisions, optionally `?status=` |
| GET | /board/decisions/dashboard | `{ completed, inProgress, overdue, pending, total }` — Chairman/CEO view |
| GET | /board/decisions/:id | Get one, with actions/documents/votes |
| PUT | /board/decisions/:id/status | Update overall decision status |
| POST | /board/actions | Assign a follow-up action to a decision (department, officer, due date, budget, linked KPI) |
| PUT | /board/actions/:id/progress | Update progress % / status / evidence — 100% auto-marks COMPLETED |
| GET | /board/actions/me | My assigned actions |
| GET | /board/actions/department/:departmentId | A department's actions |
| POST | /board/actions/send-reminders | Notifies responsible officers for actions due soon (`?daysAhead=3` default) |

**No built-in scheduler** — `send-reminders` needs to be triggered by something external (Heroku
Scheduler, a cron-hitting-an-endpoint setup, GitHub Actions, etc.) once a day. This app has no
background job runner of its own.

### Phase 4 — Voting

| Method | Route | Description |
|---|---|---|
| POST | /board/votes | Open a vote on a decision — `votingType: OPEN \| SECRET \| ELECTRONIC` |
| POST | /board/votes/:id/ballot | Cast a ballot (any board member) — automatically excluded if they've declared a COI on that decision |
| POST | /board/votes/:id/close | Close a vote |
| GET | /board/votes/:id/result | Tally always shown; per-member ballots only for OPEN/ELECTRONIC — never for SECRET |
| GET | /board/votes/decision/:decisionId | All votes ever opened on a decision |

Conflict-of-interest exclusion: `POST /board/members/me/conflict-of-interest` now optionally accepts a
`decisionId`. If a board member declared one on that specific decision, their ballot is recorded as
`excludedForConflict: true` with no actual choice — visible in the audit trail rather than silently
missing.

### Phase 5 — MFA & Board Performance Evaluation

| Method | Route | Description |
|---|---|---|
| POST | /board/mfa/enroll/begin | Generates a TOTP secret + QR code (any board member, for themselves) |
| POST | /board/mfa/enroll/confirm | Confirms enrollment with a 6-digit code from an authenticator app |
| POST | /board/mfa/disable | Turns MFA back off |
| POST | /board/evaluations | Submit an evaluation (self, board, committee, or chairman — flexible `responses` JSON) |
| GET | /board/evaluations | List, filterable by cycle/type/target |
| GET | /board/evaluations/cycle/:cycle/summary | Average score across a cycle |

Once MFA is enrolled, `POST /board/auth/login` requires an `mfaToken` field — if omitted, the response
is `401` with `{ mfaRequired: true }` so the frontend knows to prompt for a code rather than treating it
as a plain login failure.

**Not built in this pass, genuinely deferred:** document watermarking, download restrictions, remote
session wipe (though revoking a board member's refresh tokens would get you most of the way there —
worth building explicitly if wanted), and full backup/disaster recovery (that's an infrastructure
concern — managed MySQL backups — not application code).

### Phase 6 — AI Governance Assistant

| Method | Route | Description |
|---|---|---|
| GET | /board/ai/overdue-decisions | Fully deterministic — real overdue actions, no AI needed |
| GET | /board/ai/search?q= | Keyword search across resolution number/title/details |
| GET | /board/ai/related/:decisionId | Heuristic keyword-overlap "similar past decisions" — not semantic AI similarity, flagged as such |
| POST | /board/ai/summarize | **Scaffolded only** — needs `AI_PROVIDER_API_URL`/`AI_PROVIDER_API_KEY` in `.env` |
| POST | /board/ai/agenda/:boardMeetingId | Scaffolded only |
| POST | /board/ai/draft-minutes/:boardMeetingId | Scaffolded only |

The three "scaffolded only" routes throw a clear `501` error until you configure an LLM provider —
`aiGovernanceService.callLLM()` is a thin wrapper you point at whichever one you pick (Anthropic,
OpenAI, etc.); the request/response shape in that function needs adjusting to match your provider's
actual API before it'll work.

### What's built vs. deferred

**Built (Phase 1-6):** member profiles, committee structure, meeting scheduling (in-person/virtual/
hybrid with a call link) including editing and cancellation (with Daily.co room cleanup on both),
invitations/RSVP, digital check-in, quorum dashboard, minutes with versioning and approval, decision
register, action tracker with deadline reminders, electronic voting with COI exclusion, board member
MFA, performance evaluations, board document library (Cloudinary-backed, optionally tied to a specific
meeting), and the deterministic half of the AI assistant.

**Genuinely still open:**
- A dedicated "Company Secretary" role — trivial to add now: create it on `/admin/roles` and grant it
  `board.manage`, no code change needed
- Document watermarking, download restrictions, full remote wipe, backup/DR (see Phase 5 note above)
- The generative half of the AI Assistant needs a provider chosen and configured
- Every one of these is backend-only — **no frontend exists for any of the Board Governance Module yet**

### Board Document Library

| Method | Route | Description |
|---|---|---|
| POST | /board/documents/upload | Multipart upload (`file` + `title`, optional `boardMeetingId`) |
| GET | /board/documents | List, optionally `?boardMeetingId=` to scope to one meeting |
| DELETE | /board/documents/:id | Remove a document |

Upload/delete need `board.manage`; viewing needs `board.view` (or being a board member — same
oversight pattern as everything else in this module). Files go to the `ugbs-eppms/board-documents`
Cloudinary folder. The buffer-upload helper is now shared (`utils/cloudinaryUpload.js`) — task evidence
uploads were refactored to use the same one instead of duplicating it.

### Editing and cancelling meetings

`PUT /board/meetings/:id` and `POST /board/meetings/:id/cancel` (both need `board.manage`) didn't exist
before this pass — only create/list/get/invite/rsvp/checkin did. Both correctly manage the Daily.co
room lifecycle: switching a meeting away from virtual/hybrid deletes its room, switching one *to*
virtual/hybrid provisions one (same as at creation), and cancelling always deletes the room and
notifies everyone who was invited. `dailyClient.deleteRoom()` existed since the original Daily.co
integration but had nothing calling it until now.

**Not yet verified in this sandbox:** unlike the rest of this project, none of the Board Governance
code has been run through `npm install`/`eslint`/a live database — only `node --check` syntax
validation, plus a handful of dependency-free unit tests (geofence math, token hashing, and now MFA
token verification — 10 tests passing). The schema relations were manually audited (Prisma's own
validator isn't reachable in this sandbox's network), so double-check `npx prisma generate` and the
migration below cleanly on your machine before relying on this.

Since `migrate dev --name init` already ran previously, run a new named migration for this addition
specifically — don't reuse `init`:
```
npx prisma generate
npx prisma migrate dev --name add-board-governance-module
npm run prisma:seed
```

## Backend scope status

**Security fix in this pass:** `GET /employees`, `GET /employees/:id`, `PUT /employees/:id`, and the
new `GET /approvals/pending` were returning `passwordHash` in the response — `employeeService.js` now
strips it (and does the same for nested `supervisor`/`subordinates` records), and the pending-approvals
query uses an explicit `select` so it never touches the hash at all. Worth double-checking any frontend
code that already consumed the employee list, in case it was relying on a field that's now gone (it
shouldn't have been, but worth confirming).

**Second security fix:** `POST /auth/register` had no auth or role check at all — any caller, even
unauthenticated, could hit it directly and self-assign any role including CEO. It's now restricted to
authenticated HR/CEO accounts. If anything (a script, a test, an old client) was relying on
unauthenticated registration, that will now correctly fail with a 401/403 — that's the intended fix,
not a regression to work around.

Phases 1–3 (Foundation & Core HR, Attendance & Tasks, KPI/Rollups), auth with refresh tokens, file
upload, notification delivery (in-app + email + SMS), input validation, and basic security hardening
are all in place. What's genuinely still open, and would need dedicated work later rather than being
a quick add-on:

- Broader test coverage — the approval chain branching and KPI scoring logic aren't covered yet,
  only the pure-function pieces (geofence math, token hashing) and request validation
- The AI Productivity Assistant (Phase 5 / Module 21) — deliberately left for once there's real
  data to query, as discussed earlier
- Production concerns not yet addressed: logging/monitoring, database backups, CI/CD pipeline