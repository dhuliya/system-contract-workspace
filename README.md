# System Contract Workspace

The workspace for system contracts synergic organization between AI and Human for E2E software development, production software systems including agentic systems.

AI-driven development can move quickly while making code, dependencies, services, and integrations harder to control. A contract-driven approach helps teams maintain pace while preserving quality and correctness. It overlaps with spec-driven development and design-by-contract approaches, but extends across all software development layers.

The System Contract Workspace organizes contracts across management, architecture, design, implementation, quality assurance, infrastructure, and operations. It also provides an appropriate control boundary for production agentic systems while preserving the flexibility required for AI-human collaboration.

> [!TIP]
> **Contributions are welcome.** Fork the repository, create a focused feature or fix branch, run the relevant tests, and submit a pull request or open an issue for discussion.

## Prototype

| Components and relationships | Contracts |
| --- | --- |
| ![Prototype components](./docs/prototype-component.png) | ![Prototype contracts](./docs/prototype-contract.png) |

| Relationship graph | Verifications |
| --- | --- |
| ![Prototype relationship graph](./docs/prototype-relation.png) | ![Prototype verifications](./docs/prototype-verifications.png) |

## Workspace Features

### Functional features

- Provides an end-to-end workspace for managing system agreement, high-level architectural, low-level design and implementation, quality assurance, infrastructure, performance and security level contracts.
- Supports versioned components, relationships, contracts, approvals, reviews, and verifications.
- Offers an interactive browser interface for viewing and managing system information.
- Enables AI-assisted access to workspace data and operations through MCP and provided AI skills and custom agents.

### Technical features

- REST-based API with an interactive web interface.
- MongoDB-backed persistence and versioned system contract data.
- Component relationship graph and graph traversal capabilities.
- Docker Compose deployment for local development and self-hosted use on-premises or in the cloud.
- MCP server integration for AI and tool interoperability.

## Quick Start

Run this from the project root:

```powershell
docker compose up --build -d
```

All remaining Docker Compose and local Python commands run from the project root.

- UI: http://localhost:8001
- API documentation: http://localhost:8001/docs
- Health check: http://localhost:8001/health
- MongoDB: `localhost:27018`

Stop without deleting data:

```powershell
docker compose down
```

## Data

MongoDB data is stored in `./data/mongo`.

Do not use `docker compose down -v`; this setup does not use a Docker data volume.

## MongoDB initialization

Docker initializes MongoDB automatically on the first startup. The `docker compose up --build -d` command mounts `./db/mongo-init.js` into MongoDB's initialization directory, which creates:

- Database: `system_contract_ws`
- Application user: `contract_app`
- Application role: read/write access to `system_contract_ws`
- Collections: `systems`, `components`, `contracts`, `contract_verifications`
- The required indexes for names and relationships

The initialization is performed by `./db/mongo-init.js`. It creates the application user in `system_contract_ws` with a read/write role:

```javascript
const database = db.getSiblingDB("system_contract_ws");

database.createUser({
  user: "contract_app",
  pwd: "contract_app_password",
  roles: [{ role: "readWrite", db: "system_contract_ws" }],
});
```

MongoDB also creates these collections and indexes:

```javascript
["systems", "components", "contracts", "contract_verifications"]
```

- `systems.name`: unique index
- `components.system_id` and `components.name`: unique compound index
- `components.versions.relations.target_component_id`: index
- `contracts.component_id`: index
- `contracts.title`: index
- `contract_verifications.contract_id`: index
- `contract_verifications.contract_id` and `contract_verifications.contract_version_id`: compound index

For a clean initialization, remove the existing data directory and restart MongoDB:

```powershell
docker compose down
Remove-Item -Recurse -Force .\data\mongo
docker compose up --build -d
```

MongoDB initialization scripts run only when the MongoDB data directory is initialized for the first time.

Verify the database and application user:

```powershell
docker compose exec -T mongo mongosh --quiet -u contract_app -p contract_app_password --authenticationDatabase system_contract_ws --eval 'db.getSiblingDB("system_contract_ws").getCollectionNames()'
```

## Backup - TODO

```powershell
.\scripts\backup.ps1
```

Optional name:

```powershell
.\scripts\backup.ps1 -Name before-change
```

Backups are saved in `./backups`.

## Restore - TODO

```powershell
.\scripts\restore.ps1 -Archive before-change.archive
```

Copy backups outside the project for additional protection.

## Reset data

```powershell
docker compose down
Remove-Item -Recurse -Force .\data\mongo
docker compose up --build -d
```

## Run without Docker for the API

Start MongoDB:

```powershell
docker compose up -d mongo
```

Install and run:

```powershell
python -m pip install -r requirements.txt
$env:MONGO_URI="mongodb://contract_app:contract_app_password@127.0.0.1:27018/system_contract_ws?authSource=system_contract_ws"
python -m uvicorn app.main:app --reload --port 8001
```

## MCP server

The MCP server exposes read operations and create/update operations for systems, components, contracts, verifications, and the component graph. It does not expose delete tools.

Docker Compose runs MCP as a separate service:

- MCP endpoint: http://localhost:8002/mcp
- Transport: Streamable HTTP
- MCP connects to the API over `http://api:8001`

For a standalone HTTP MCP process:

```powershell
$env:CONTRACT_API_BASE_URL="http://127.0.0.1:8001"
$env:MCP_HOST="127.0.0.1"
$env:MCP_PORT="8002"
.\.venv\Scripts\python.exe mcp_server.py
```

The standalone endpoint is http://127.0.0.1:8002/mcp.

## Test

```powershell
python -m pytest -q tests/test_api.py
```
