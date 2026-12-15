# Student Manager

A full-stack **MERN** student-records application: **M**ongoDB (Mongoose),
**E**xpress, **R**eact (Vite) and **N**ode.js, with JWT authentication,
dashboard analytics, an activity log and CSV export.

```
client/      React 19 + Vite SPA (dashboard, students, profile, activity)
server.js    Express app: API + serves the built SPA
controllers/ request handlers (auth, students, stats, activity)
routes/      thin Express routers
models/      Mongoose schemas (User, Student, Activity)
middlewares/ auth, role check, rate limiting, CORS
services/    activity-log writer
utils/       validation, CSV helpers
scripts/     smoke tests, dev launcher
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
client. In MongoDB, promote an account with
`db.users.updateOne({ email: "you@example.com" }, { $set: { role: "admin" } })`
to unlock the admin-only Users page.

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
| `POST`   | `/students`            | Yes   | Create (`name`, `age`, `grade`)                    |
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

## Tests

```bash
npm test
```

`scripts/smoke-test.js` starts the real server against a throwaway
`student_manager_smoke` database on port 8099, runs 69 end-to-end checks
(auth, rate limiting, CRUD, search/sort/pagination, CSV export, dashboard
stats, activity log, profile/password changes, role checks), then drops the
database. MongoDB must be running.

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
27 checks in total. Start the API first:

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
| `NODE_ENV` | `development` | Set to `production` on a real deploy |

The server refuses to start with `NODE_ENV=production` when `JWT_SECRET` is
missing, so tokens can never be signed with a guessable default.

## Security notes

- JWTs are HS256-signed and verified with the same configured secret.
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
35 original API checks green throughout (now 69).
