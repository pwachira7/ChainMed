# ChainMed

ChainMed is a locally deployed research prototype for securing and verifying audit logs using role-based access control and blockchain commitments. Synthetic care-incident coordination provides the application context. It is not a public production or clinical service.

## Architecture and prerequisites

Use Node.js 22 LTS (`nvm use`), npm, and a supported local PostgreSQL server or the npm-provided native PostgreSQL development launcher. React/TypeScript/Vite supplies the browser interface; Express/Prisma/PostgreSQL stores operations, sessions, audit events and anchoring tasks; Solidity and ethers provide an Ethereum-compatible commitment registry. Ganache 7.9.2 provides persistent local chain state. All services should bind to loopback.

Directories: `frontend/`, `backend/`, `backend/prisma/migrations/`, `blockchain/contracts/`, `scripts/`, `tests/`. Research reports, screenshots, experiment outputs, private configuration, database data and chain state are intentionally excluded. No licence grant is currently supplied; ask the author before redistribution beyond review.

## Fresh installation only

Run from the repository root in a NEW directory. Do not run migrations, seeding or contract deployment against retained presentation data.

```sh
nvm use
npm ci
npm run setup:env
npm run db:generate
```

The setup command creates `.env` with random development credentials and leaves an existing file intact. Set `DATABASE_URL` to a local disposable database, e.g. port 5432, and retain its generated password. `POSTGRES_PASSWORD` must agree for Docker. Set `NODE_ENV=development`, `PORT=4000`, `WEB_ORIGIN=http://localhost:5173`, `RPC_URL=http://127.0.0.1:8545`, `CHAIN_ID=31337`. Never commit `.env`. `SEED_PASSWORD` is the locally generated demo password. The template also documents worker intervals and optional fixture controls.

Start PostgreSQL in terminal 1:

```sh
npm run db:local
# Alternative, instead of the native launcher:
# docker compose up -d postgres
```

The native launcher retains its cluster at `.local/postgres`. Do not point a different launcher at an existing cluster. Then, in another terminal:

```sh
npm run db:migrate
npm run db:seed
```

Start a persistent development chain in terminal 2:

```sh
node node_modules/ganache/dist/node/cli.js --server.host 127.0.0.1 --chain.chainId 31337 --chain.networkId 31337 --wallet.mnemonic 'test test test test test test test test test test test junk' --database.dbPath .local/ethereum --logging.quiet
```

This public mnemonic is solely a disposable local development identity. Never fund it or use it on a public network. In terminal 3:

```sh
npm run test:contract
npm run deploy
node scripts/configure-local-chain.mjs
npm run build
npm run dev
```

In terminal 4: `npm run worker`. Open http://localhost:5173. Health: `curl --fail http://127.0.0.1:4000/api/health`; a connected database returns HTTP 200. Swagger: http://localhost:4000/api/docs. Contract deployment and signer configuration must match the running chain; the worker checks the registry and writer authority. `npm run chain` is an alternative EPHEMERAL Hardhat node: restarting it loses commitments. Use persistent Ganache for evidence continuity.

## Restart retained local state

Stop the fresh-install foreground terminals with Ctrl+C before using the all-services launcher. With existing `.env`, migrated PostgreSQL data, persistent Ganache data, deployed registry and built application:

```sh
sh scripts/local.sh
# Separate terminal in the same checkout:
sh scripts/local.sh stop
```

The launcher supports native PostgreSQL, API port 4000, frontend 5173 and RPC 8545; it reads the database port from `.env`. It does not migrate, seed, deploy or reset. It refuses occupied service ports. Its optional Mac-specific Node path falls back to Node on PATH. Logs and PID files stay under `.local`. Retain `.env`, `.local/postgres`, `.local/ethereum`, registry address and receipt information together. Back up stopped services privately. Test restoration in a separate directory and ports before using restored state. Never start a new chain against an old audit database expecting verification to succeed.

## Synthetic demonstration workflow

Seeded accounts are `citizen@chainmed.demo`, `admin@chainmed.demo`, `staff@chainmed.demo`, `auditor@chainmed.demo`. Use your private `SEED_PASSWORD`; seeding does not overwrite existing passwords. Public registration creates citizens only.

1. Citizen: sign in, Report an incident, submit a fictional welfare check; follow its reference.
2. Administrator: Care incidents, open the report, move to Under review, assign Jamie Okello.
3. Staff: open the assigned report, save an operational note, move to In progress.
4. Auditor: Audit trail, wait for confirmed anchors, Verify full inventory, inspect an event and its digest/transaction, export evidence; review integrity findings.

The API enforces role, active session and ownership/assignment scope. Supported writes atomically commit the business change, audit event and durable outbox task. Canonical JSON is SHA-256 hashed; the worker sends identifiers/digests to the registry. Full-inventory verification unions database, outbox and registry identifiers, so deletion is detectable against retained commitments. Findings and investigation notes do not repair or replace original evidence. A separate digest-link check does not prove complete historical preservation.

## Isolated automated verification

Never copy a presentation `.env` into a testing checkout. Use a new local database/cluster and a non-presentation port (e.g. 55439). Set `DATABASE_URL` explicitly. Generate the Prisma client first. Contract tests compile with the npm-pinned Solidity compiler.

```sh
npm run typecheck
npm run build
npm run test:contract
sh scripts/test-local.sh
```

The integration wrapper starts a separate loopback Hardhat node on 28545, deploys a dedicated registry and migrates a randomly named PostgreSQL schema. Tests exercise actual transactions, authentication, RBAC, scope, hashing, anchoring, tampering/deletion, retries and receipt recovery. The database hostname is checked before test migrations. The wrapper stops its blockchain when finished; test schemas remain in the disposable database. JSON reports are gitignored under `.local`.

Browser checks require a separately migrated/seeded database and registry, backend, frontend and worker. Set `CHAINMED_E2E_ISOLATED=1`, `CHAINMED_E2E_URL=http://localhost:5273`, and a matching backend `WEB_ORIGIN` and proxy target. Do not target presentation port 5173.

```sh
npx playwright install chromium
npm run test:e2e
```

For a fully automated fresh disposable browser environment, run `node scripts/test-browser-local.mjs` in a new checkout after dependency installation, client generation, build and contract compilation. It refuses an existing `.env` or cluster, uses ports 55439/28545/4109/5273, generates private random credentials, seeds and deploys only that new environment, runs the browser suite and verifies all persisted commitments, then stops its child services.

Five browser scenarios share synthetic records and test citizen reporting, admin assignment, staff response, auditor verification/export and mobile navigation. Outputs are excluded from Git. Test reports must be interpreted with the source revision and environment that actually produced them.

`tests/performance/measure.ts` is an optional historical single-run harness, not the later repeated experiment. It requires an isolated local test registry on 28545 and `.local/test-deployment.json` from integration setup. Run it only while that matching isolated chain remains alive (`npm run measure`). It writes synthetic events, so never use retained data. Historical results are not attributed to later commits. No performance experiment is required for normal startup.

## Limits and troubleshooting

A single machine owner controls both stores. Verification detects discrepancies against surviving commitments; it does not establish clinical truth, complete capture or independently governed immutability. No recruited-user or production-load study is claimed. A compromised signer can register false new evidence. Canonicalisation and predecessor-link assurance have bounded coverage. Dependencies require security review before production use.

Password-reset delivery is development-only; production delivery is not implemented. No external email or cloud connection is needed after dependencies are installed. Pending anchoring is real asynchronous work: check RPC, chain ID, deployed address, authorised signer and worker logs. RPC failures are infrastructure errors, not proof of tampering. For 403 refresh errors, match the exact `WEB_ORIGIN` including port. For missing Prisma engines, rerun `npm run db:generate` with network access. Keep runtime versions and lockfiles; do not delete data to fix an apparent integrity failure.

## Development provenance

The initial import and five Azure-related successors remain in Git history. `archive/azure-attempt-20261110` preserves the deployment tip. The final submission restores the working local architecture and excludes Azure workflows/container deployment artefacts from its current tree. The original 13 November evaluated source freeze was not recovered as a single authenticated archive. Later final verification is a distinct run and does not relabel historical experiments. Research material present in historical commits is retained as history; excluding it from the current tree does not erase those earlier versions.
