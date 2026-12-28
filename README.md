# StudentHub

A full-stack **MERN** college student information system: **M**ongoDB (Mongoose),
**E**xpress, **R**eact (Vite) and **N**ode.js, with JWT authentication,
dashboard analytics, an activity log and CSV export.

```
client/      React 18 + Vite SPA (clean professional theme, horizontal navbar, all workflows)
server.js    Express app: API + serves the built SPA
controllers/ request handlers (auth, students, stats, activity)
routes/      thin Express routers
models/      Mongoose schemas (User, Student, Activity)
middlewares/ auth, role check, rate limiting, CORS
services/    activity-log writer
utils/       validation, CSV helpers
scripts/     smoke tests, dev launcher, safe data migrations
```

## Requirements

- Node.js 20.12+ (24 recommended - loads `.env` automatically)
- MongoDB running locally, or a connection string to a remote database

## Setup

```bash
npm install                # API dependencies
npm --prefix client install  # frontend dependencies

cp .env.example .env       # Windows: copy .env.example .env
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
# ...paste the result into JWT_SECRET in .env
```

## Running

```bash
npm run dev:all     # API on :8000 + Vite dev server on :5173 (open :5173)
```

Or in two terminals:

```bash
npm run dev         # API only        -> http://localhost:8000
npm run dev:client  # Vite dev server -> http://localhost:5173 (proxies /auth, /students, /stats, /activity to :8000)
```

Production build (Express then serves the SPA on one port):

```bash
npm run build       # builds client/dist
npm start           # http://localhost:8000
```

Open the app, choose **Register**, and create the first account. Accounts are
registered with the `user` role - the API never accepts a role from the
client. Student records, profiles, grade filters, dashboard analytics and CSV
export are administrator-only; a signed-in member can manage only their own
account (profile name/email and password). In MongoDB, promote an account with
`db.users.updateOne({ email: "you@example.com" }, { $set: { role: "admin" } })`
(then refresh the app).

## Authentication

- `POST /auth/register` hashes with bcrypt (cost from `BCRYPT_ROUNDS`) and
  returns a signed JWT plus the public user object. Registration is
  per-institute: `instituteMode: "create"` with `instituteName` creates a new
  institute and makes the registrant its admin; `instituteMode: "join"` with
  `inviteCode` joins an existing institute as a member. Every user, student,
  activity entry and statistic is scoped to its institute, so institutes
  cannot see or change each other's data (cross-institute ids read as 404,
  and student IDs are unique per institute). Pre-tenancy databases are
  backfilled into a Default Institute with
  `npm run migrate:institutes -- --apply`.
- `POST /auth/login` verifies the password and returns a token.
- The SPA stores the token in `localStorage` (`sm_token`) and sends it as
  `Authorization: Bearer <token>` on every request.
- Session `401`s (`AUTH_REQUIRED`, `TOKEN_EXPIRED`, `TOKEN_INVALID`,
  `TOKEN_REVOKED`, `ACCOUNT_DISABLED`, `USER_NOT_FOUND`) clear the session and
  redirect to `/login?reason=expired`. Domain `401`s such as `OTP_INVALID` /
  `OTP_LOCKED` (wrong or expired email code) are shown on the page instead and
  do not sign the user out. A `403 FORBIDDEN` response redirects to
  `/access-denied`.
- Password changes and resets are email-OTP based: `POST /auth/password/otp`
  (signed in) or `/auth/password/forgot` (public) emails a 6-digit code,
  `POST /auth/password/verify` or `/auth/password/reset` consumes it together
  with the new password. The old password is never typed. Codes are stored
  only as an HMAC-SHA256 hash, expire after `OTP_TTL_MINUTES` (10), allow
  `OTP_MAX_ATTEMPTS` (5) wrong guesses, are single-use, and a resend is
  throttled by `OTP_COOLDOWN_SECONDS` (60). Without SMTP credentials,
  development and test return the code as `devOtp` in the response;
  production refuses to issue codes rather than dropping them silently.
- Every issued token is backed by a server-side session record (only the
  SHA-256 hash of the token's random `sid` is stored, with a TTL index on its
  expiry). `POST /auth/logout` revokes the current session without asking for
  the password again, `POST /auth/logout-all` revokes all of the signed-in
  user's sessions, a password change revokes that account's other sessions,
  and a password reset revokes all of them. Revoked-session tokens are
  rejected by the auth middleware even if they are replayed directly against
  the API.
- `GET /auth/me` validates the current session on app load.
- Auth endpoints are rate limited (see `.env.example`).
- Passwords are never returned by the API (`select: false` + explicit
  public-user mapping).

## API

All responses are JSON. Errors look like `{ "message": "..." }`, optionally
with `errors: [{ field, message }]` (validation) or `code` (machine-readable,
e.g. `RATE_LIMITED`, `EMAIL_TAKEN`, `TOKEN_EXPIRED`, `FORBIDDEN`).

| Method   | Route                  | Auth  | Description                                        |
| -------- | ---------------------- | ----- | -------------------------------------------------- |
| `POST`   | `/auth/register`       | No    | Create account in a new institute (becomes its admin) or join one by invite code (member) → `{ token, user }` |
| `POST`   | `/auth/login`          | No    | Log in → `{ token, user }`                         |
| `GET`    | `/auth/me`             | Yes   | Current user                                       |
| `POST`   | `/auth/logout`         | Yes   | Revoke the current session (idempotent, no password needed) |
| `POST`   | `/auth/logout-all`     | Yes   | Revoke all sessions belonging to the signed-in user |
| `PATCH`  | `/auth/profile`        | Yes   | Update name/email                                  |
| `PATCH`  | `/auth/institute`      | Admin | Rename your own institute → `{ institute, user }`  |
| `POST`   | `/auth/password/otp`   | Yes   | Email a 6-digit code to change the signed-in account's password |
| `POST`   | `/auth/password/verify`| Yes   | `{ code, newPassword }` - apply the password change |
| `POST`   | `/auth/password/forgot`| No    | `{ email }` - email a reset code (always answers generically) |
| `POST`   | `/auth/password/reset` | No    | `{ email, code, newPassword }` - set a new password, revoke all sessions |
| `GET`    | `/auth/users`          | Admin | List accounts in your institute                    |
| `GET`    | `/students`            | Any   | List: `?search=&grade=&sortBy=name|age|createdAt&order=asc|desc&page=&limit=` → `{ students, pagination }` |
| `POST`   | `/students`            | Admin | Create required `name`, `age`, `grade` plus optional profile blocks |
| `GET`    | `/students/grades`     | Any   | Distinct grades (filter dropdown)                  |
| `GET`    | `/students/export`     | Admin | CSV download (supports `search`/`grade`)           |
| `GET`    | `/students/:id`        | Any   | Read one                                           |
| `PUT`    | `/students/:id`        | Admin | Partial update                                     |
| `DELETE` | `/students/:id`        | Admin | Delete                                             |
| `GET`    | `/stats/dashboard`     | Any   | Totals, grade/age distribution, monthly adds, recent students (& activity for admins) |
| `GET`    | `/activity`            | Admin | Paginated activity log                             |
| `GET`    | `/test`                | No    | Health check                                       |

Reading student records and dashboard analytics requires a bearer token for
any account role; creating, updating, deleting, CSV export and the activity
log require the current database role `admin`. Unauthenticated requests get
`401`, and non-admin members get `403 FORBIDDEN` on admin routes.
Registration and login return only the public account record, never student
data.

Example:

```bash
curl -X POST http://localhost:8000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"you@example.com","password":"your-password"}'

curl "http://localhost:8000/students?search=ali&sortBy=name&order=asc" \
  -H "Authorization: Bearer <admin-token>"
```

## Phase 1 student profiles

The existing required `{ name, age, grade }` API remains supported. Optional
`personalInfo`, `guardianInfo`, `admissionInfo`, and `academicInfo` objects add
the Phase 1 profile fields. Department/course values are free text for now;
Phase 2 will introduce managed references without hardcoded department lists.
New records receive a unique `admissionInfo.studentId` automatically if none
is supplied. Existing documents are not modified automatically.

The profile migration is dry-run by default and only adds missing student IDs;
it leaves all existing fields and timestamps untouched:

```bash
npm run migrate:student-profiles                 # inspect the target database; no changes
npm run migrate:student-profiles -- --apply      # explicitly backfill IDs
npm run migrate:institutes                       # dry run: report pre-tenancy documents
npm run migrate:institutes -- --apply            # create Default Institute + backfill instituteId
```

Confirm `MONGO_URI` points to the intended database before using `--apply`.
The script is idempotent and can be safely rerun.

## Tests

```bash
npm test
```

`scripts/smoke-test.js` starts the real server against a throwaway
`student_manager_smoke` database on port 8099, runs 187 checks (auth, Google/GitHub
OAuth callback flows, Phase 1 student profiles and validation, rate limiting,
CRUD, search/sort/pagination, CSV export, dashboard stats, activity log,
the email-OTP password flows - issue/verify, wrong code, single-use code,
resend cooldown, lockout after too many attempts, forgot/reset with generic
responses and full session revocation, role checks, the access rules:
registration response shape, any signed-in role can read student records and
dashboard analytics (without the activity feed) while create/update/delete,
CSV export, the activity log and the users page stay admin-only, including
member/faculty/student/demoted-admin reads and admin access to complete
profiles, plus session management: logout without a password, backend
revocation of logged-out tokens, logout-all isolation between users,
per-institute data isolation (create/join registration with invite codes,
cross-institute reads/writes returning empty/404, student IDs unique per
institute, institute-scoped users/activity/stats/export, institute rename),
password-change revocation of other sessions, and disabled/deleted account
rejection), then drops the database. MongoDB must be running.

### Browser end-to-end test (optional)

```bash
npm run build                       # the API serves client/dist
node scripts/e2e-browser-test.js    # needs Chrome/Edge + a running MongoDB
```

`scripts/e2e-browser-test.js` drives headless Chrome over the DevTools
protocol (no npm dependencies) against `http://127.0.0.1:8124` and a
throwaway `student_manager_e2e` database (dropped at the start of each run -
your real data is untouched). It clicks through the real UI: register/login,
dashboard, student create/search/sort/edit/delete with confirmation dialog,
activity log, profile update, dark mode persistence, CSV download, logout,
auth-guard redirects, the SPA 404 page, and asserts zero console errors -
69 checks in total, including pointer-driven 3D card tilt/spotlight, OAuth UI/error handling, student profile
form/tabs, institute creation/joining (the creator becomes its admin and
sees the invite code on the Users page; a member joining with that code
lands on the
view-only dashboard, sees only Dashboard/Students/Reports/Profile
navigation, browses the student directory and a student profile without
create/edit/export controls, gets a view-only reports page, sees the
not-found state instead of access denial for a missing student, and is
still denied the create/edit/activity/users routes, and an administrator
must be promoted in the database before a joined member gains admin
access), the emailed
OTP password change (dev banner surfaces the code, a wrong code shows the
error without signing out, the correct code applies the new password),
backend revocation of logged-out tokens (a replayed token is rejected),
logout everywhere, the redesigned app shell (permission-based navbar modules,
working student search, notifications from recent activity, footer help, and
honestly-labelled placeholder module pages), the recent-student carousel,
and real-record navigation. Start the API first:

```bash
PORT=8124 MONGO_URI=mongodb://127.0.0.1:27017/student_manager_e2e \
JWT_SECRET=e2e AUTH_RATE_LIMIT_PASSWORD_MAX=60 \
SMTP_HOST= SMTP_USER= SMTP_PASS= node server.js
```

Blank `SMTP_*` values keep the run offline: the OTP flows return the code as
`devOtp` in the response (and the UI shows it in a dev banner) instead of
sending email. The raised password rate limit gives repeated runs against a
long-lived server room for their OTP requests (the limiter is in-memory).

## Configuration

| Variable | Default | Purpose |
| -------- | ------- | ------- |
| `PORT` | `8000` | HTTP port |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/mydatabase` | MongoDB connection string |
| `JWT_SECRET` | insecure dev fallback (warns loudly) | Token signing secret; **required** in production |
| `JWT_EXPIRES_IN` | `1h` | Token lifetime |
| `BCRYPT_ROUNDS` | `10` | Password hashing cost (4-15) |
| `AUTH_RATE_LIMIT_*` | see `.env.example` | Auth rate limiting (0 disables) |
| `SMTP_HOST/PORT/USER/PASS/FROM` | *(unset = no email)* | SMTP for emailed OTP codes; Gmail needs an App Password |
| `OTP_TTL_MINUTES` | `10` | Lifetime of an emailed verification code |
| `OTP_MAX_ATTEMPTS` | `5` | Wrong guesses allowed before a code is locked |
| `OTP_COOLDOWN_SECONDS` | `60` | Pause between two code requests for the same account |
| `CLIENT_ORIGIN` | *(empty = same-origin)* | Allowed CORS origins |
| `GOOGLE_CLIENT_ID/SECRET` | *(unset)* | Enable Google OAuth |
| `GITHUB_CLIENT_ID/SECRET` | *(unset)* | Enable GitHub OAuth |
| `OAUTH_API_BASE_URL` | local API origin in development | Used to form local callback URLs |
| `OAUTH_CLIENT_URL` | `http://localhost:5173` in development | Frontend destination after OAuth |
| `NODE_ENV` | `development` | Set to `production` on a real deploy |

The server refuses to start with `NODE_ENV=production` when `JWT_SECRET` is
missing, so tokens can never be signed with a guessable default.

### Google and GitHub OAuth

OAuth is optional. Create a Google OAuth client and/or a GitHub OAuth App,
then copy its client ID and secret into `.env` (see `.env.example`). In local
development, register these exact callback URLs with the providers:

```text
http://localhost:8000/auth/oauth/google/callback
http://localhost:8000/auth/oauth/github/callback
```

The app only shows buttons for providers with credentials configured. Production
must use HTTPS and explicit provider callback URLs, for example
`GOOGLE_CALLBACK_URL=https://app.example.com/auth/oauth/google/callback` and
`GITHUB_CALLBACK_URL=https://app.example.com/auth/oauth/github/callback`. Set
`OAUTH_CLIENT_URL` when the SPA does not share the API origin. For sibling
subdomains, also allow the SPA in `CLIENT_ORIGIN` and set
`OAUTH_COOKIE_DOMAIN=.example.com`. The callback and frontend must remain
same-site so the temporary HttpOnly OAuth cookies reach the one-time ticket
exchange.

Sign-in uses authorization code + PKCE, a SameSite=Lax state cookie, verified
provider email, and a short-lived, browser-bound, one-use exchange ticket. A
JWT is never placed in the redirect URL. OAuth-only accounts have no local
password; they continue to sign in through their provider.

## Security notes

- JWTs are HS256-signed and verified with the same configured secret. Each
  token also carries a random session id backed by a `sessions` record that
  stores only the SHA-256 hash of that id (TTL-deleted at JWT expiry). The
  auth middleware verifies the session, the account's existence and disabled
  state, and the current database role on every request, so logged-out,
  revoked, deleted-account and disabled-account tokens are rejected even
  when replayed directly. Logout revokes server-side; password changes
  revoke the account's other sessions.
- Student data is enforced by role on the server: listing, searching, grade
  filters and reading full profiles (personal, guardian, admission and
  academic sections) are open to any signed-in role so members get a
  view-only directory, while creating, updating, deleting, CSV export, the
  dashboard activity feed, the activity log and the users page all require
  the current database role `admin` (401 unauthenticated, 403 non-admin).
  The `requireRole` middleware re-reads the user's role from the database on
  every request, so a demoted account loses write access immediately even
  with a still-valid JWT (covered by tests).
- Password codes are 6 digits, stored only as an HMAC-SHA256 hash keyed by
  `JWT_SECRET` and bound to the account + purpose, expire in 10 minutes, are
  single-use, allow 5 wrong guesses before locking, and resends are throttled
  to one per minute. `forgot` answers identically for known and unknown
  addresses so it cannot be used to discover registered emails.
- Registration and login return only the public account record plus a token;
  they never include student records. Members can read student records and
  dashboard analytics but change nothing; they can read and update only
  their own account (`/auth/me`, profile, OTP password flows).
- The `role` claim is never read from the client: registration defaults to
  `user`, profile updates cannot change it, and OAuth exchanges assign the
  least-privilege role.
- Registration strips unknown fields - self-assignment of `role: "admin"` is
  impossible (covered by a test).
- Student updates are field-whitelisted (`_id`, timestamps, unknown fields
  are ignored).
- bcrypt timing-attack guard: logins for unknown emails still do a hash
  comparison.
- Passwords are limited to 72 bytes (bcrypt truncation) and 8+ characters.
- Login/registration/password-code endpoints are rate limited.
- Responses never include password hashes, stack traces, or Mongoose internals.

## Project history

See `git log` - the baseline commit is the original plain HTML/CSS/JS
version; the MERN rewrite was built on top of it incrementally, keeping the
35 original API checks green throughout (now 187).
