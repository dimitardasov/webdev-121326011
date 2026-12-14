# Defence notes

## What it does

Club Events is a web app for the Informatics Club: members sign in with a password or with GitHub, see the upcoming events with their free places, and sign up or cancel. Organizers create events with a limited number of places, with help from a model that pre-fills the form from a pasted announcement, and see who signed up; when the places run out, nobody else can sign up.

## The three files I will open

1. `src/services/registrations.js`, because it enforces the main rule: in `register()` a sign-up is refused with 409 when the event is full, has started or the member is already signed up, and in `cancel()` a member can cancel only their own registration (403 otherwise).
2. `src/routes/events.js`, because it shows the boundary between HTTP and the rules: the route only reads the session user and the event id, calls the service, and turns the result or a `ServiceError` into a status code.
3. `src/data/registrations.js`, because `withEventTransaction` locks the event row with `SELECT ... FOR UPDATE` inside a transaction, so two requests at the same time cannot both take the last place.

## Decisions I can defend

- Stack: Node 22 with Express 5, PostgreSQL, and plain HTML, CSS and JavaScript in the browser. The app has a few screens, so a front-end framework would add a build step and more to explain without solving a real problem. PostgreSQL because the data is relational (users, events, registrations) and the hosted database in Exercise 4 is PostgreSQL. A much bigger UI would make me reconsider a framework.
- Where the rules live: every rule is in `src/services/`, routes in `src/routes/` only translate HTTP, and only `src/data/` writes SQL, always with parameters (`$1`). I rejected rules in the route handlers because the MCP server calls the same services; a rule in a route would be skipped by an MCP tool. Services get their data modules as parameters, so the rule tests use fakes and need no database.
- Authentication and authorization: passwords are stored as salted scrypt hashes and compared with `timingSafeEqual` (`src/lib/passwords.js`); sessions live on the server and the cookie is httpOnly, SameSite=Lax and secure behind HTTPS; the session id is regenerated on sign-in. GitHub sign-in uses `state` and PKCE (S256) in `src/auth/github.js`. An external login is stored in `user_identities` by provider and provider user id, and is linked to an existing account only if GitHub says the email is verified, so a person who uses both ways stays one user. Authorization is by role (member or organizer) and by owner: 401 when nobody is signed in, 403 when someone is signed in but may not do it.
- The model, and why that one: Google Gemini over its HTTP API, named only in `src/model/gemini.js`, model chosen with `MODEL_NAME` (now `gemini-3.5-flash-lite`). It turns a pasted announcement into suggested title, date, places and description; nothing is saved until the organizer presses Create event. I chose it because it has a free tier and I already used Gemini in the course. On a 5-second timeout, 429, 4xx/5xx or invalid JSON the form stays empty with "Suggestions are unavailable, fill in the form yourself", and the reason is logged. The reply is re-checked: past dates, places outside 1-500 and titles over 120 characters are dropped. On the live site the first model names failed with 404 (retired name), 400, and then 503 or timeouts from the bigger flash models. I tested the available models with one request each and switched to `gemini-3.5-flash-lite`, which answered in under a second; the switch was only a change of `MODEL_NAME` in Render, with no new code. The bigger models are still often overloaded, which is why the fallback matters.
- What the MCP server exposes, and what it deliberately does not: `list_upcoming_events`, `register_for_event` and `cancel_registration`, each calling the same services as the HTTP API (built in `src/mcp-services.js`). The server signs in once as `MCP_EMAIL`, so a tool can do only what that user may do. It does not run SQL, does not accept a user id chosen by the caller, and does not expose organizer actions or other members' data.
- The database shape: `users`, `user_identities`, `clubs`, `events` and `registrations`. `registrations` is the many-to-many link between users and events; its primary key `(user_id, event_id)` makes a double sign-up impossible even if the code had a bug. Foreign keys with ON DELETE CASCADE remove registrations of a deleted event. The schema comes from numbered files in `migrations/`, applied in order by `src/db/migrate.js` and recorded in `schema_migrations`.

## How I know it works

- Every acceptance criterion in `SPEC.md` (AC-1 to AC-23) is named in a test title; the Traceability table maps each one to its test.
- Service tests use fake data layers; API tests start the real app on a random port with in-memory fakes. CI runs them on every push, and Render deploys only after CI passes.
- Coverage: 100% lines, branches and functions in `src/services/`, about 93% lines in `src/`. It does not tell me the SQL is right (the data layer is not tested against a real database) or that the UI looks right.
- Tests bite: commenting out the "event is full" rule made the AC-17 tests fail, and skipping them made the coverage gate fail in CI.
- By hand on the live site: 201, 409, 401, 403 and 204 with curl and two accounts; another member could not cancel my registration; data survived a redeploy; a rollback took about 10 seconds; the UI checklist in `docs/UI.md` with DevTools; Suggest details filled the title, date, places and description from a pasted announcement.

## What is wrong with it

1. Cold start: the free Render instance and Neon both sleep, so the first request after a pause is slow and `/health` can answer 503.
2. No rate limit on sign-in, so passwords can be guessed without slowdown.
3. The Event details screen from `SPEC.md` is not built.
4. The server does not handle SIGTERM, so Render kills it on each deploy instead of closing database connections cleanly.
5. The error text when the database is down is generic.
6. Seed events are dated relative to the seeding day and turn into past events.
7. Coverage outside the services is uneven, and the SQL is not tested against a real database.
8. The free model tier is unreliable: the bigger Gemini models answered 503 or timed out, so suggestions depend on the light `gemini-3.5-flash-lite`; if that one is overloaded too, the organizer sees the fallback and fills in the form by hand.

## The thing in this repository I did not write and cannot explain

Most of this code was written by agents: Claude wrote the spec and the first slice, and GitHub Copilot built the rest step by step while I reviewed plans, diffs and tests. The parts I am least sure I can explain line by line are the OAuth exchange and PKCE details in `src/auth/github.js`, the migration runner in `src/db/migrate.js`, and the coverage script in `package.json`. Before the defence I will go through these files and either learn them or say plainly which part I cannot explain.