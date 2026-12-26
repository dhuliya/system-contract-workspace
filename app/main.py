import os
import uuid
from typing import Optional

from fastapi import FastAPI, HTTPException, Query, status
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pymongo import ASCENDING
from pymongo.errors import DuplicateKeyError

from .database import find, new_version, replace_nested_version, store
from .models import (
    ApprovalCreate, ComponentCreate, ComponentUpdate, ComponentVersionCreate, ComponentVersionUpdate, ContractCreate,
    ContractUpdate, ContractVersionCreate, ContractVersionUpdate, ContractVerificationCreate, ContractVerificationUpdate,
    ReviewCreate, SystemCreate, SystemUpdate, VerificationApprovalCreate,
)

app = FastAPI(
    title="System Contracts API",
    version="2.0.0",
    description="System, component, contract, and verification management.",
)


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "storage": "mongodb"}


@app.get("/systems")
def list_systems() -> list[dict]:
    return [store.clean(item) for item in store.database.systems.find().sort("created_dt", ASCENDING)]


@app.post("/systems", status_code=status.HTTP_201_CREATED)
def create_system(payload: SystemCreate) -> dict:
    data = payload.model_dump(mode="json")
    item = {"id": str(uuid.uuid4()), **data, "created_dt": store.now()}
    try:
        store.database.systems.insert_one(item)
    except DuplicateKeyError as error:
        raise HTTPException(status_code=409, detail="System name already exists") from error
    return store.clean(item)


@app.get("/systems/{item_id}")
def get_system(item_id: str) -> dict:
    return find(store.database.systems, item_id, "System")


@app.put("/systems/{item_id}")
def update_system(item_id: str, payload: SystemUpdate) -> dict:
    find(store.database.systems, item_id, "System")
    updates = payload.model_dump(mode="json", exclude_unset=True)
    try:
        result = store.database.systems.find_one_and_update({"id": item_id}, {"$set": updates}, return_document=True)
    except DuplicateKeyError as error:
        raise HTTPException(status_code=409, detail="System name already exists") from error
    return store.clean(result)


@app.delete("/systems/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_system(item_id: str) -> None:
    find(store.database.systems, item_id, "System")
    if store.database.components.count_documents({"system_id": item_id}, limit=1):
        raise HTTPException(status_code=409, detail="System cannot be deleted while components exist")
    store.database.systems.delete_one({"id": item_id})


@app.get("/components")
def list_components(system_id: Optional[str] = None) -> list[dict]:
    query = {"system_id": system_id} if system_id else {}
    return [store.clean(item) for item in store.database.components.find(query).sort("created_dt", ASCENDING)]


@app.post("/components", status_code=status.HTTP_201_CREATED)
def create_component(payload: ComponentCreate) -> dict:
    system_id = payload.system_id
    if not system_id:
        systems = list(store.database.systems.find({}, {"id": 1}))
        if len(systems) != 1:
            raise HTTPException(status_code=400, detail="A system must be specified or exactly one system must exist")
        system_id = systems[0]["id"]
    find(store.database.systems, system_id, "System")
    for relation in payload.versions:
        for item in relation.relations:
            find(store.database.components, item.target_component_id, "Component")
    data = payload.model_dump(mode="json", exclude={"versions", "system_id"})
    data["system_id"] = system_id
    if payload.versions:
        versions = [new_version(version) for version in payload.versions]
    else:
        versions = [new_version({"created_by": "architecture-team", "approval_statuses": [], "review_comments": [], "relations": []})]
    item = {"id": str(uuid.uuid4()), **data, "versions": versions, "created_dt": store.now()}
    try:
        store.database.components.insert_one(item)
    except DuplicateKeyError as error:
        raise HTTPException(status_code=409, detail="Component name already exists in this system") from error
    return store.clean(item)


@app.get("/components/graph")
def component_graph(
    component_id: Optional[str] = None,
    component_version_id: Optional[str] = None,
    depth: str = "all",
    direction: str = "both",
) -> dict:
    if direction not in {"both", "parents", "children"}:
        raise HTTPException(status_code=400, detail="direction must be both, parents, or children")

    if depth != "all":
        try:
            depth_level = int(depth)
        except ValueError as error:
            raise HTTPException(status_code=400, detail="depth must be an integer or all") from error
        if depth_level < 1:
            raise HTTPException(status_code=400, detail="depth must be at least 1")
    else:
        depth_level = None

    if not component_id:
        components = list(store.database.components.find())
        nodes = [store.clean(item) for item in components]
        edges = []
        for item in components:
            versions = item.get("versions", [])
            selected = versions[-1] if versions else None
            if not selected:
                continue
            for relation in selected.get("relations", []):
                edges.append({
                    "source_component_id": item["id"],
                    "target_component_id": relation["target_component_id"],
                    "relation_type": relation["relation_type"],
                    "component_version_id": selected["version_id"],
                })
        return {"nodes": nodes, "edges": edges}

    component = find(store.database.components, component_id, "Component")
    components = list(store.database.components.find())
    by_id = {item["id"]: item for item in components}

    def relations_for(item: dict, root: bool = False) -> list[dict]:
        versions = item.get("versions", [])
        if root and component_version_id:
            selected = next((version for version in versions if version["version_id"] == component_version_id), None)
            if selected is None:
                raise HTTPException(status_code=404, detail="Component version not found")
        else:
            selected = versions[-1] if versions else None
        return (selected or {}).get("relations", [])

    visited = {component["id"]}
    included_edges = {}
    frontier = {component["id"]}
    level = 0

    while frontier and (depth_level is None or level < depth_level):
        next_frontier = set()
        for current_id in frontier:
            if direction in {"both", "children"}:
                current = by_id.get(current_id)
                if current:
                    relations = relations_for(current, root=current_id == component["id"])
                    for relation in relations:
                        target_id = relation["target_component_id"]
                        if target_id not in by_id:
                            continue
                        target = by_id[target_id]
                        version_id = (target.get("versions", [])[-1]["version_id"] if target.get("versions") else "")
                        edge = {
                            "source_component_id": current_id,
                            "target_component_id": target_id,
                            "relation_type": relation["relation_type"],
                            "component_version_id": (current.get("versions", [])[-1]["version_id"] if current_id != component["id"] or not component_version_id else component_version_id) if current.get("versions") else "",
                        }
                        key = (edge["source_component_id"], edge["target_component_id"], edge["relation_type"], edge["component_version_id"])
                        included_edges[key] = edge
                        if target_id not in visited:
                            visited.add(target_id)
                            next_frontier.add(target_id)
            if direction in {"both", "parents"}:
                for candidate in components:
                    if candidate["id"] == component["id"] and component_version_id:
                        continue
                    candidate_versions = candidate.get("versions", [])
                    candidate_selected = candidate_versions[-1] if candidate_versions else None
                    for relation in (candidate_selected or {}).get("relations", []):
                        if relation["target_component_id"] != current_id:
                            continue
                        source_id = candidate["id"]
                        edge = {
                            "source_component_id": source_id,
                            "target_component_id": current_id,
                            "relation_type": relation["relation_type"],
                            "component_version_id": candidate_selected["version_id"],
                        }
                        key = (source_id, current_id, edge["relation_type"], edge["component_version_id"])
                        included_edges[key] = edge
                        if source_id not in visited:
                            visited.add(source_id)
                            next_frontier.add(source_id)
        frontier = next_frontier
        level += 1

    edges = list(included_edges.values())
    nodes = [store.clean(by_id[item_id]) for item_id in visited if item_id in by_id]
    return {"nodes": nodes, "edges": edges}


@app.get("/components/{item_id}")
def get_component(item_id: str) -> dict:
    return find(store.database.components, item_id, "Component")


@app.put("/components/{item_id}")
def update_component(item_id: str, payload: ComponentUpdate) -> dict:
    find(store.database.components, item_id, "Component")
    updates = payload.model_dump(mode="json", exclude_unset=True)
    try:
        result = store.database.components.find_one_and_update({"id": item_id}, {"$set": updates}, return_document=True)
    except DuplicateKeyError as error:
        raise HTTPException(status_code=409, detail="Component name already exists in this system") from error
    return store.clean(result)


@app.put("/components/{item_id}/versions/{version_id}")
def update_component_version(item_id: str, version_id: str, payload: ComponentVersionUpdate) -> dict:
    component = find(store.database.components, item_id, "Component")
    if not any(version["version_id"] == version_id for version in component["versions"]):
        raise HTTPException(status_code=404, detail="Component version not found")
    for relation in payload.relations:
        find(store.database.components, relation.target_component_id, "Component")
    return replace_nested_version(
        store.database.components,
        item_id,
        version_id,
        lambda version: version.update({"relations": [relation.model_dump(mode="json") for relation in payload.relations]}),
    )


@app.post("/components/{item_id}/versions", status_code=status.HTTP_201_CREATED)
def create_component_version(item_id: str, payload: ComponentVersionCreate) -> dict:
    find(store.database.components, item_id, "Component")
    for relation in payload.relations:
        find(store.database.components, relation.target_component_id, "Component")
    store.database.components.update_one({"id": item_id}, {"$push": {"versions": new_version(payload)}})
    return find(store.database.components, item_id, "Component")


@app.delete("/components/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_component(item_id: str) -> None:
    component = find(store.database.components, item_id, "Component")
    if store.database.contracts.count_documents({"component_id": item_id}, limit=1):
        raise HTTPException(status_code=409, detail="Component cannot be deleted while contracts exist")
    if store.database.components.count_documents({"versions.relations.target_component_id": item_id}, limit=1):
        raise HTTPException(status_code=409, detail="Component cannot be deleted while dependent components reference it")
    for source in store.database.components.find({"id": {"$ne": item_id}}):
        versions = source.get("versions", [])
        changed = False
        for version in versions:
            relations = version.get("relations", [])
            filtered = [relation for relation in relations if relation["target_component_id"] != item_id]
            if len(filtered) != len(relations):
                version["relations"] = filtered
                changed = True
        if changed:
            store.database.components.update_one({"id": source["id"]}, {"$set": {"versions": versions}})
    store.database.components.delete_one({"id": item_id})


@app.post("/components/{item_id}/versions/{version_id}/approvals", status_code=status.HTTP_201_CREATED)
def add_component_approval(item_id: str, version_id: str, payload: ApprovalCreate) -> dict:
    component = find(store.database.components, item_id, "Component")
    for version in component["versions"]:
        if version["version_id"] == version_id:
            approval = payload.model_dump(mode="json")
            approval["created_dt"] = store.now()
            return replace_nested_version(
                store.database.components,
                item_id,
                version_id,
                lambda current: current.setdefault("approval_statuses", []).append(approval),
            )
    raise HTTPException(status_code=404, detail="Component version not found")


@app.post("/components/{item_id}/versions/{version_id}/reviews", status_code=status.HTTP_201_CREATED)
def add_component_review(item_id: str, version_id: str, payload: ReviewCreate) -> dict:
    component = find(store.database.components, item_id, "Component")
    for version in component["versions"]:
        if version["version_id"] == version_id:
            review = payload.model_dump(mode="json")
            review["created_dt"] = store.now()
            return replace_nested_version(
                store.database.components,
                item_id,
                version_id,
                lambda current: current.setdefault("review_comments", []).append(review),
            )
    raise HTTPException(status_code=404, detail="Component version not found")


@app.get("/contracts")
def list_contracts(component_id: Optional[str] = None, system_id: Optional[str] = None) -> list[dict]:
    query = {"component_id": component_id} if component_id else {}
    contracts = list(store.database.contracts.find(query).sort("created_dt", ASCENDING))
    if not system_id:
        return [store.clean(item) for item in contracts]

    scoped = []
    for contract in contracts:
        if contract.get("system_id") == system_id:
            scoped.append(contract)
            continue
        component = store.database.components.find_one({"id": contract.get("component_id")})
        if component and component.get("system_id") == system_id:
            scoped.append(contract)
    return [store.clean(item) for item in scoped]


@app.post("/contracts", status_code=status.HTTP_201_CREATED)
def create_contract(payload: ContractCreate) -> dict:
    component = find(store.database.components, payload.component_id, "Component")
    system_id = payload.system_id or component["system_id"]
    find(store.database.systems, system_id, "System")
    if component["system_id"] != system_id:
        raise HTTPException(status_code=400, detail="Contract system_id must match the component system")
    if payload.component_version_id:
        if not any(version["version_id"] == payload.component_version_id for version in component["versions"]):
            raise HTTPException(status_code=404, detail="Component version not found")
    data = payload.model_dump(mode="json", exclude={"versions"})
    versions = [new_version(version) for version in payload.versions]
    if not versions:
        versions = [new_version({"created_by": "architecture-team", "approval_statuses": [], "review_comments": [], "contract_details": {"requirements": {"functional": [], "non_functional": []}, "design": [], "verifications": {"programmatic": [], "non_programmatic": []}}})]
    item = {"id": str(uuid.uuid4()), **data, "system_id": system_id, "versions": versions, "created_dt": store.now()}
    store.database.contracts.insert_one(item)
    return store.clean(item)


@app.get("/contracts/{item_id}")
def get_contract(item_id: str) -> dict:
    return find(store.database.contracts, item_id, "Contract")


@app.put("/contracts/{item_id}")
def update_contract(item_id: str, payload: ContractUpdate) -> dict:
    contract = find(store.database.contracts, item_id, "Contract")
    updates = payload.model_dump(mode="json", exclude_unset=True)
    component = find(store.database.components, updates.get("component_id", contract["component_id"]), "Component")
    system_id = updates.get("system_id", contract["system_id"])
    find(store.database.systems, system_id, "System")
    if component["system_id"] != system_id:
        raise HTTPException(status_code=400, detail="Contract system_id must match the component system")
    version_id = updates.get("component_version_id", contract.get("component_version_id"))
    if version_id and not any(version["version_id"] == version_id for version in component["versions"]):
        raise HTTPException(status_code=404, detail="Component version not found")
    result = store.database.contracts.find_one_and_update({"id": item_id}, {"$set": updates}, return_document=True)
    return store.clean(result)


@app.put("/contracts/{item_id}/versions/{version_id}")
def update_contract_version(item_id: str, version_id: str, payload: ContractVersionUpdate) -> dict:
    contract = find(store.database.contracts, item_id, "Contract")
    if not any(version["version_id"] == version_id for version in contract["versions"]):
        raise HTTPException(status_code=404, detail="Contract version not found")
    return replace_nested_version(
        store.database.contracts,
        item_id,
        version_id,
        lambda version: version.update({"contract_details": payload.contract_details.model_dump(mode="json")}),
    )


@app.post("/contracts/{item_id}/versions", status_code=status.HTTP_201_CREATED)
def create_contract_version(item_id: str, payload: ContractVersionCreate) -> dict:
    find(store.database.contracts, item_id, "Contract")
    store.database.contracts.update_one({"id": item_id}, {"$push": {"versions": new_version(payload)}})
    return find(store.database.contracts, item_id, "Contract")


@app.delete("/contracts/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_contract(item_id: str) -> None:
    find(store.database.contracts, item_id, "Contract")
    if store.database.contract_verifications.count_documents({"contract_id": item_id}, limit=1):
        raise HTTPException(status_code=409, detail="Contract cannot be deleted while verifications exist")
    store.database.contracts.delete_one({"id": item_id})


@app.post("/contracts/{item_id}/versions/{version_id}/approvals", status_code=status.HTTP_201_CREATED)
def add_contract_approval(item_id: str, version_id: str, payload: ApprovalCreate) -> dict:
    contract = find(store.database.contracts, item_id, "Contract")
    if not any(version["version_id"] == version_id for version in contract["versions"]):
        raise HTTPException(status_code=404, detail="Contract version not found")
    approval = payload.model_dump(mode="json")
    approval["created_dt"] = store.now()
    return replace_nested_version(
        store.database.contracts,
        item_id,
        version_id,
        lambda version: version.setdefault("approval_statuses", []).append(approval),
    )


@app.post("/contracts/{item_id}/versions/{version_id}/reviews", status_code=status.HTTP_201_CREATED)
def add_contract_review(item_id: str, version_id: str, payload: ReviewCreate) -> dict:
    contract = find(store.database.contracts, item_id, "Contract")
    if not any(version["version_id"] == version_id for version in contract["versions"]):
        raise HTTPException(status_code=404, detail="Contract version not found")
    review = payload.model_dump(mode="json")
    review["created_dt"] = store.now()
    return replace_nested_version(
        store.database.contracts,
        item_id,
        version_id,
        lambda version: version.setdefault("review_comments", []).append(review),
    )


@app.get("/contract-verifications")
def list_verifications(contract_id: str = Query(..., min_length=1), system_id: Optional[str] = None) -> list[dict]:
    contract = find(store.database.contracts, contract_id, "Contract")
    if system_id and contract["system_id"] != system_id:
        return []
    return [store.clean(item) for item in store.database.contract_verifications.find({"contract_id": contract_id}).sort("created_dt", ASCENDING)]


@app.post("/contract-verifications", status_code=status.HTTP_201_CREATED)
def create_verification(payload: ContractVerificationCreate) -> dict:
    contract = find(store.database.contracts, payload.contract_id, "Contract")
    system_id = payload.system_id or contract["system_id"]
    if contract["system_id"] != system_id:
        raise HTTPException(status_code=400, detail="Verification system_id must match the contract system")
    if not any(version["version_id"] == payload.contract_version_id for version in contract["versions"]):
        raise HTTPException(status_code=404, detail="Contract version not found")
    data = payload.model_dump(mode="json")
    approvals = [{**item, "created_dt": store.now()} for item in data.pop("approval_statuses", [])]
    reviews = [{**item, "created_dt": store.now()} for item in data.pop("review_comments", [])]
    item = {"id": str(uuid.uuid4()), **data, "version_id": str(uuid.uuid4()), "system_id": system_id, "approval_statuses": approvals, "review_comments": reviews, "created_dt": store.now()}
    store.database.contract_verifications.insert_one(item)
    return store.clean(item)


@app.get("/contract-verifications/{item_id}")
def get_verification(item_id: str) -> dict:
    return find(store.database.contract_verifications, item_id, "Contract verification")


@app.put("/contract-verifications/{item_id}")
def update_verification(item_id: str, payload: ContractVerificationUpdate) -> dict:
    verification = find(store.database.contract_verifications, item_id, "Contract verification")
    updates = payload.model_dump(mode="json", exclude_unset=True)
    if "contract_version_id" in updates:
        contract = find(store.database.contracts, verification["contract_id"], "Contract")
        if not any(version["version_id"] == updates["contract_version_id"] for version in contract["versions"]):
            raise HTTPException(status_code=404, detail="Contract version not found")
    if "system_id" in updates and updates["system_id"] != verification["system_id"]:
        contract = find(store.database.contracts, verification["contract_id"], "Contract")
        if contract["system_id"] != updates["system_id"]:
            raise HTTPException(status_code=400, detail="Verification system_id must match the contract system")
    result = store.database.contract_verifications.find_one_and_update({"id": item_id}, {"$set": updates}, return_document=True)
    return store.clean(result)


@app.delete("/contract-verifications/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_verification(item_id: str) -> None:
    find(store.database.contract_verifications, item_id, "Contract verification")
    store.database.contract_verifications.delete_one({"id": item_id})


@app.post("/contract-verifications/{item_id}/approvals", status_code=status.HTTP_201_CREATED)
def add_verification_approval(item_id: str, payload: VerificationApprovalCreate) -> dict:
    find(store.database.contract_verifications, item_id, "Contract verification")
    approval = payload.model_dump(mode="json")
    approval["created_dt"] = store.now()
    store.database.contract_verifications.update_one({"id": item_id}, {"$push": {"approval_statuses": approval}})
    return find(store.database.contract_verifications, item_id, "Contract verification")


@app.post("/contract-verifications/{item_id}/reviews", status_code=status.HTTP_201_CREATED)
def add_verification_review(item_id: str, payload: ReviewCreate) -> dict:
    find(store.database.contract_verifications, item_id, "Contract verification")
    review = payload.model_dump(mode="json")
    review["created_dt"] = store.now()
    store.database.contract_verifications.update_one({"id": item_id}, {"$push": {"review_comments": review}})
    return find(store.database.contract_verifications, item_id, "Contract verification")

STATIC_DIRECTORY = os.path.join(os.path.dirname(__file__), "static")


@app.get("/", include_in_schema=False)
def ui_index() -> FileResponse:
    return FileResponse(os.path.join(STATIC_DIRECTORY, "index.html"))


app.mount("/static", StaticFiles(directory=STATIC_DIRECTORY), name="ui-static")


@app.middleware("http")
async def prevent_ui_cache(request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/static/") or request.url.path == "/":
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    return response
