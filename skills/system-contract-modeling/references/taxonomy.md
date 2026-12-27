# System Modeling Taxonomy

This reference reflects the system-contract model and the separate component-relations schema in this repository. Read the actual destination schema before writing: different versions may add, remove, or constrain values. These lists are a coverage checklist, not a mandate to populate every category.

## Component Types

Choose the actual software-engineering form: `agent`, `api`, `application`, `backend`, `cache`, `class`, `configuration`, `consumer`, `container`, `database`, `datastore`, `endpoint`, `event_stream`, `file`, `frontend`, `function`, `gateway`, `infrastructure`, `interface`, `job`, `library`, `method`, `model`, `module`, `network`, `observability`, `package`, `platform`, `provider`, `queue`, `search_engine`, `secret`, `serverless`, `service`, `storage`, `sub_module`, `tool`, or `workflow`. Use the most specific supported type. A method belongs to a class or object; a standalone function is not a method.

## Relation Types

Each relation is directed from the component storing the relation to `target_component_id`. The separate repository relation schema enumerates these 20 values:

| Type | Source to target meaning |
| --- | --- |
| `aggregates` | Whole groups independently existing parts |
| `calls` | Caller invokes callee |
| `communicates_with` | Source communicates with target when a more precise flow is unavailable |
| `composes` | Whole is composed of constituent parts |
| `configured_by` | Component receives configuration from target |
| `contains` | Container structurally contains target |
| `depends_on` | Source requires target to fulfill its responsibility |
| `deploys_to` | Workload deploys to target environment or infrastructure |
| `exposes` | Component publishes target interface or capability |
| `extends` | Source extends target behavior |
| `implements` | Implementation fulfills target interface or specification |
| `inherits` | Subtype derives from target type |
| `monitors` | Source observes target |
| `owned_by` | Component is owned by target actor or organization |
| `publishes_to` | Producer publishes messages/events to target |
| `reads_from` | Source reads data from target |
| `routes_to` | Router directs requests or messages to target |
| `subscribes_to` | Subscriber receives events from target |
| `uses` | Source uses target when the specific interaction is not represented |
| `writes_to` | Source writes data to target |

Do not use `implements` as a synonym for physical containment. Model a module `contains` a function; use `implements` only for an interface/specification that the source fulfills. The API accepts arbitrary non-empty relation strings, but the separate schema rejects values outside this list. If the target permits extensions, define their direction and meaning, reuse existing conventions, and disclose portability limitations. Preserve existing noncanonical relations unless authorized to change them.

## Contract Categories

Evaluate every category against the system's purpose, constraints, and evidence. Skip irrelevant categories explicitly when documenting coverage; do not generate empty contracts to fill a checklist.

| Category | Consider |
| --- | --- |
| `accessibility` | Assistive technology, keyboard interaction, applicable standards |
| `api` | Interface schema, preconditions, responses, compatibility |
| `automation_test` | Automated test scope, execution, assertions, coverage expectations |
| `availability` | Service uptime and availability measurement |
| `backup_and_recovery` | Backup scope, retention, restore checks and recovery objectives |
| `compatibility` | Supported versions, platforms, clients, and upgrades |
| `compliance` | Applicable legal, policy, and audit obligations |
| `data_integrity` | Invariants, consistency, validation, and referential integrity |
| `data_privacy` | Data classification, minimization, retention, access, and deletion |
| `deployment` | Configuration, rollout, rollback, and environment assumptions |
| `disaster_recovery` | Failure scenarios, recovery objectives, failover, and exercises |
| `documentation` | Required user, operator, and developer documentation |
| `error_handling` | Failure classes, responses, retries, and error propagation |
| `functionality` | Core observable behavior and business rules |
| `integration` | Interactions, ownership, delivery, and failure handling across boundaries |
| `interoperability` | Protocol, format, and semantic compatibility between systems |
| `maintainability` | Modularity, ownership, changeability, and supportability |
| `monitoring` | Signals, thresholds, alerts, and operational response |
| `observability` | Logs, metrics, traces, correlation, and diagnostic context |
| `performance` | Latency, throughput, workload, and resource limits |
| `reliability` | Correctness and continuity over time under stated conditions |
| `resilience` | Degraded operation, isolation, timeouts, retries, and recovery |
| `scalability` | Capacity growth and behavior at stated workload levels |
| `security` | Authentication, authorization, boundaries, secrets, and controls |
| `testability` | Isolation, controllability, determinism, and verification interfaces |
| `usability` | User tasks, interaction outcomes, and usability evaluation |

## Example

For a payment API, model an API endpoint, payment service, and datastore only if evidenced or explicitly designed. The endpoint `calls` the service; the service `reads_from` or `writes_to` the datastore if those interactions exist. A component contract might require a successful payment request to return a specific response and persist a uniquely identified payment; an error contract specifies missing-input behavior. A performance contract needs an agreed percentile, threshold, workload, and measurement window. Cite an existing test only when it actually tests that behavior; otherwise identify a proposed test as planned. Record a passing result only after running it.