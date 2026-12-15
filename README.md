# Student Manager

A small student-records app built with **Express 5**, **MongoDB (Mongoose)** and
**JWT authentication**. Users register or log in, and every student record
operation is protected by a bearer token.

## Requirements

- Node.js 18+ (20.12+ picks up `.env` files automatically)
- MongoDB running locally, or a connection string to a remote database

## Setup

```bash
npm install
```

Create a `.env` file (copy the example):

```bash
cp .env.example .env
```

Generate a real secret for `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Then start the app:

```bash
npm start      # http://localhost:8000
npm run dev    # restarts on file changes
```

Open <http://localhost:8000>, choose **Register**, and create the first account.
You are logged in straight away and can add students.

## Authentication

- `POST /auth/register` hashes the password with bcrypt (cost 10) and returns a
  signed token.
- `POST /auth/login` verifies the password and returns a token.
- The browser stores the token in `localStorage` and sends it on every request as
  `Authorization: Bearer <token>`.
- Tokens expire after `JWT_EXPIRES_IN` (1 hour by default). Any `401` clears the
  stored session and sends the user back to `/login.html`.
- `GET /auth/me` lets the client check that its token is still valid.

Protected pages redirect to the login screen when no token is stored.

## Configuration

| Variable         | Default                                       | Purpose                               |
| ---------------- | --------------------------------------------- | ------------------------------------- |
| `PORT`           | `8000`                                        | HTTP port                             |
| `MONGO_URI`      | `mongodb://127.0.0.1:27017/mydatabase`        | MongoDB connection string             |
| `JWT_SECRET`     | insecure development fallback (warns loudly)  | Token signing secret; **required** in production |
| `JWT_EXPIRES_IN` | `1h`                                          | Token lifetime                        |
| `BCRYPT_ROUNDS`  | `10`                                          | Password hashing cost (4–15)          |
| `NODE_ENV`       | development                                   | Set to `production` on a real deploy  |

The server refuses to start with `NODE_ENV=production` when `JWT_SECRET` is
missing, so tokens can never be signed with a guessable default.

## API

| Method   | Route             | Auth | Description                              |
| -------- | ----------------- | ---- | ---------------------------------------- |
| `POST`   | `/auth/register`  | No   | Create an account, returns `{ token, user }` |
| `POST`   | `/auth/login`     | No   | Log in, returns `{ token, user }`        |
| `GET`    | `/auth/me`        | Yes  | Current user                             |
| `GET`    | `/students`       | Yes  | List students                            |
| `POST`   | `/students`       | Yes  | Create a student (`name`, `age`, `grade`) |
| `GET`    | `/students/:id`   | Yes  | Read one student                         |
| `PUT`    | `/students/:id`   | Yes  | Update one or more fields                |
| `DELETE` | `/students/:id`   | Yes  | Delete a student                         |
| `GET`    | `/test`           | No   | Health check                             |

Errors are JSON: `{ "message": "..." }`, optionally with `errors: [{ field, message }]`
for validation problems.

Example:

```bash
curl -X POST http://localhost:8000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"you@example.com","password":"your-password"}'

curl http://localhost:8000/students \
  -H "Authorization: Bearer <token>"
```

## Tests

```bash
npm test
```

`scripts/smoke-test.js` starts the real server against a throwaway
`student_manager_smoke` database on port 8099, runs 35 end-to-end checks
(registration, login, token validation, expiry, CRUD, validation errors), then
drops the database. MongoDB must be running.

## Project structure

```
server.js                  app setup, error handling, startup/shutdown
config.js                  environment loading and configuration
middlewares/authmiddleware.js   Bearer-token verification
models/User.js             account schema (password never selected by default)
models/Student.js          student schema
routes/authRoutes.js       register / login / me
routes/studentRoutes.js    protected CRUD
public/                    HTML, CSS and browser JavaScript
  api.js                   token storage + authorized fetch helper
  login.html / login.js    login and registration UI
scripts/smoke-test.js      end-to-end test suite
```

## Notes on the fixes

- JWT secret moved out of the source into `JWT_SECRET`; the middleware and the
  login route now share one config, so tokens are signed and verified with the
  same key.
- The browser never sent a token before, so every student request returned 401.
  All pages now use `api.js`, which attaches the bearer token and handles
  expired sessions.
- Added the missing login/register UI.
- Bearer parsing requires the `Bearer` scheme instead of blindly taking the
  second space-separated word, and verification is pinned to HS256.
- Invalid ObjectIds return 400, missing records 404, duplicate emails 409, and
  internal errors no longer leak Mongoose objects or stack traces.
- Emails are normalized to lowercase, passwords require 8+ characters and are
  kept out of query results by default.
- Update requests are field-whitelisted, so clients cannot change `_id`,
  timestamps, or unknown fields.
- The server connects to MongoDB before listening and shuts down gracefully.
