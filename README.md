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
client. Every signed-in account can browse the student directory and view
student profiles in read-only mode; only `admin` accounts can add, edit,
delete, or export records, or open the activity log and Users page. In
MongoDB, promote an account with
`db.users.updateOne({ email: "you@example.com" }, { $set: { role: "admin" } })`
(then refresh the app).

## Authentication

- `POST /auth/register` hashes with bcrypt (cost from `BCRYPT_ROUNDS`) and
  returns a signed JWT plus the public user object.
- `POST /auth/login` verifies the password and returns a token.
- The SPA stores the token in `localStorage` (`sm_token`) and sends it as
  `Authorization: Bearer <token>` on every request.
- Any `401` clears the session and redirects to `/login?reason=expired`.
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
| `POST`   | `/auth/register`       | No    | Create account → `{ token, user }`                 |
| `POST`   | `/auth/login`          | No    | Log in → `{ token, user }`                         |
| `GET`    | `/auth/me`             | Yes   | Current user                                       |
| `PATCH`  | `/auth/profile`        | Yes   | Update name/email                                  |
| `PATCH`  | `/auth/password`       | Yes   | Change password (needs `currentPassword`)          |
| `GET`    | `/auth/users`          | Admin | List accounts                                      |
| `GET`    | `/students`            | Yes   | List: `?search=&grade=&sortBy=name|age|createdAt&order=asc|desc&page=&limit=` → `{ students, pagination }` |
| `POST`   | `/students`            | Yes   | Create required `name`, `age`, `grade` plus optional profile blocks |
| `GET`    | `/students/grades`     | Yes   | Distinct grades (filter dropdown)                  |
| `GET`    | `/students/export`     | Yes   | CSV download (supports `search`/`grade`)           |
| `GET`    | `/students/:id`        | Yes   | Read one                                           |
| `PUT`    | `/students/:id`        | Yes   | Partial update                                     |
| `DELETE` | `/students/:id`        | Yes   | Delete                                             |
| `GET`    | `/stats/dashboard`     | Yes   | Totals, grade/age distribution, monthly adds, recent students & activity |
| `GET`    | `/activity`            | Yes   | Paginated activity log                             |
| `GET`    | `/test`                | No    | Health check                                       |

Example:

```bash
curl -X POST http://localhost:8000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"you@example.com","password":"your-password"}'

curl "http://localhost:8000/students?search=ali&sortBy=name&order=asc" \
  -H "Authorization: Bearer <token>"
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
```

Confirm `MONGO_URI` points to the intended database before using `--apply`.
The script is idempotent and can be safely rerun.

## Tests

```bash
npm test
```

`scripts/smoke-test.js` starts the real server against a throwaway
`student_manager_smoke` database on port 8099, runs 117 checks (auth, Google/GitHub
OAuth callback flows, Phase 1 student profiles and validation, rate limiting,
CRUD, search/sort/pagination, CSV export, dashboard stats, activity log,
profile/password changes, role checks), then drops the database. MongoDB must
be running.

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
47 checks in total, including OAuth UI/error handling, student profile
form/tabs, read-only member access (a fresh registration can browse classmates
and open their profiles but sees no add/export/edit/delete controls, and is
redirected from admin-only pages until an administrator promotes it), the
recent-student carousel, and real-record navigation. Start the API first:

```bash
PORT=8124 MONGO_URI=mongodb://127.0.0.1:27017/student_manager_e2e \
JWT_SECRET=e2e node server.js
```

## Configuration

| Variable | Default | Purpose |
| -------- | ------- | ------- |
| `PORT` | `8000` | HTTP port |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/mydatabase` | MongoDB connection string |
| `JWT_SECRET` | insecure dev fallback (warns loudly) | Token signing secret; **required** in production |
| `JWT_EXPIRES_IN` | `1h` | Token lifetime |
| `BCRYPT_ROUNDS` | `10` | Password hashing cost (4-15) |
| `AUTH_RATE_LIMIT_*` | see `.env.example` | Auth rate limiting (0 disables) |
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

- JWTs are HS256-signed and verified with the same configured secret.
- Reading vs writing student records is enforced on the server: any signed-in
  member can list students, load grade filters and open a student profile
  (read-only), while creating, updating, deleting, CSV export, the activity
  log, the user list and activity data on the dashboard are administrator-only
  (401 unauthenticated, 403 non-admin). Write/privileged routes re-read the
  user's role from the database on every request, so a demoted account loses
  admin access immediately even with a still-valid token (covered by tests).
  Non-admin dashboard responses omit the activity feed.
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
- Login/registration/password-change endpoints are rate limited.
- Responses never include password hashes, stack traces, or Mongoose internals.

## Project history

See `git log` - the baseline commit is the original plain HTML/CSS/JS
version; the MERN rewrite was built on top of it incrementally, keeping the
35 original API checks green throughout (now 117).
