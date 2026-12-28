# QuizFlow — Dynamic Quiz Event Management Platform

A database-driven Next.js App Router application for managing quiz events, organizers, teams, configurable rounds, question imports, image assets, live projector presentation and results.

> This repository is a production-oriented implementation candidate, not a certified production release. Complete the deployment checklist and run the full end-to-end tests against your own MongoDB, AWS and Ably accounts before using it for a live event.

## Stack

- Next.js 15 App Router, React 19 and TypeScript
- MongoDB Atlas with Mongoose
- bcryptjs password hashing and signed HttpOnly session cookies
- AWS S3 private object storage with presigned upload/download URLs
- Ably Pub/Sub for real-time live-state notifications and scoped token authentication
- ExcelJS for XLSX import
- Tailwind CSS, Framer Motion and Lucide icons

## No seeded application data

The application does not automatically insert demo events, teams, organizers, questions, assignments or scores. A new database should show empty states until records are created through the UI. The first Super Admin is created only from an interactive terminal command.

## Requirements

- Node.js 20.9+ (Node 22 LTS recommended)
- npm
- MongoDB Atlas database or compatible MongoDB deployment
- AWS S3 bucket and least-privilege IAM credentials for image features
- Ably application/API key for live notifications

## Setup on Ubuntu

```bash
unzip quizflow-dynamic-platform.zip
cd quiz-event-portal
cp .env.example .env.local
nano .env.local
npm install
npm run admin:create
npm run dev
```

Open `http://localhost:3000/login` and sign in with the Super Admin account you created interactively. The password is not stored in this repository or printed by the script.

## Environment variables

```env
APP_URL=http://localhost:3000
NODE_ENV=development
MONGODB_URI=mongodb+srv://...
AUTH_SECRET=generate-with-openssl-rand-base64-48
AWS_REGION=ap-south-1
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...
AWS_S3_BUCKET=...
ABLY_API_KEY=...
```

Generate the session secret:

```bash
openssl rand -base64 48
```

Never commit `.env.local`. Never expose `AWS_SECRET_ACCESS_KEY`, `ABLY_API_KEY`, `MONGODB_URI` or `AUTH_SECRET` in a `NEXT_PUBLIC_` variable. Keep the S3 bucket private. The Ably Root key is server-only; browsers should use short-lived scoped token requests.

## Terminal Super Admin creation

```bash
npm run admin:create
```

The command asks for name, email, password and confirmation. Password input is hidden. It validates the password (12+ characters), hashes it with bcrypt, refuses duplicate email addresses and refuses to create another initial Super Admin when one already exists. There is no HTTP bootstrap endpoint or setup-key environment variable.

## Main workflows

1. Super Admin signs in and creates events.
2. Super Admin creates organizer accounts and assigns event IDs and permissions.
3. Organizers select an assigned event and create teams.
4. Organizers save independent Round 1, Round 2 and Round 3 configurations.
5. Text questions are imported from XLSX; marks/timers are never read from Excel.
6. Image question assets are uploaded to private S3 through presigned URLs and their object keys are stored in MongoDB.
7. Organizers publish validated questions and assign the configured number to each team.
8. Organizer live controls update MongoDB session state and publish an Ably notification.
9. Projector account signs in separately, loads its assigned event state and subscribes to event updates. On refresh/reconnect it reloads authoritative state from the API.
10. Evaluations are stored once per team/question and results are aggregated from evaluation records.

## Question workbook columns

Required: `question`, `questionType`, `correctAnswer`.

For MCQ: `optionA`, `optionB`, `optionC`, `optionD` are required. Optional: `explanation`.

`questionType` is `TEXT` or `MCQ`. `correctAnswer` for MCQ is A/B/C/D. Imported questions are saved as DRAFT. Scoring and timer rules are read from RoundConfig.

## Performance and correctness notes

- Dashboard values are requested from MongoDB APIs; no static event totals are embedded.
- Lists are queried from MongoDB and return no-store responses where appropriate.
- UI mutations show pending states and avoid duplicate submission while a request is in flight.
- Ably messages are notifications; MongoDB is the source of truth. The projector reloads current state after receiving a message and on reconnect.
- Live timers must be calculated from server timestamps. Do not trust a browser countdown as authoritative.
- Evaluation records have a unique index to prevent duplicate scoring for the same event/team/question.
- Add/verify indexes for all event-scoped lookups before production.

## Verification

```bash
npm run typecheck
npm run build
```

Then test with a fresh database:

- Empty dashboard before records exist.
- Create Super Admin only through terminal.
- Create event and organizer; organizer can only access assigned event IDs.
- Create teams and persist round configuration; refresh browser and verify data remains.
- Import valid and invalid workbooks; invalid workbook must not partially import.
- Upload image to S3 and confirm asset metadata before publishing question.
- Assign exact configured question count to each team.
- Start, pause, resume, reveal and advance a live session.
- Refresh projector during a live question and verify it restores state.
- Evaluate a question twice and verify the second request is rejected.
- Verify projector cannot access organizer-only controls or unrevealed answers.

## Production deployment

1. Use separate MongoDB databases/credentials for development and production.
2. Configure Vercel environment variables for Production and Preview separately.
3. Set `APP_URL` to the deployed HTTPS URL.
4. Configure MongoDB Atlas network access for your deployment environment.
5. Give the AWS IAM principal only required bucket object actions; do not make the bucket public.
6. Configure an Ably key for server publish and token issuance. Restrict browser clients through short-lived capabilities.
7. Deploy to Vercel and run smoke tests against the production deployment.
8. Configure backups, monitoring, log retention and incident recovery.

## Known release gates

Before describing this as fully production-ready, verify the entire role/permission matrix, complete image question create/update/delete flows, complete organizer/projector credential lifecycle, timer expiry behavior under serverless execution, transactional score correction, audit logging coverage, race-condition handling and automated end-to-end tests. Review every route handler for event-level authorization. A successful local build alone is not a production certification.
