import os

TEST_DATABASE = "system_contract_ws_test"
MAIN_DATABASE = "system_contract_ws"

os.environ["MONGO_MOCK"] = "1"
os.environ["MONGO_DATABASE"] = TEST_DATABASE
os.environ["MONGO_URI"] = (
    "mongodb://root:root_password@127.0.0.1:27018/"
    "system_contract_ws_test?authSource=admin"
)

from fastapi.testclient import TestClient

from app.main import app, store

client = TestClient(app)

assert TEST_DATABASE != MAIN_DATABASE
assert store.database.name == TEST_DATABASE


def setup_function():
    for collection in (store.database.systems, store.database.components,
                       store.database.contracts, store.database.contract_verifications):
        collection.delete_many({})


def test_health():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_component_requires_type():
    system = client.post("/systems", json={"name": "Component Types"}).json()

    type_only = client.post("/components", json={
        "name": "Type Only",
        "type": "endpoint",
        "system_id": system["id"],
    })
    assert type_only.status_code == 201
    assert type_only.json()["type"] == "endpoint"

    missing_type = client.post("/components", json={
        "name": "Missing Type",
        "system_id": system["id"],
    })
    assert missing_type.status_code == 422


def test_contract_filter_includes_derived_system_scope():
    first_system = client.post("/systems", json={"name": "System A"}).json()
    second_system = client.post("/systems", json={"name": "System B"}).json()
    first_component = client.post("/components", json={"name": "A Component", "type": "service", "system_id": first_system["id"]}).json()
    second_component = client.post("/components", json={"name": "B Component", "type": "service", "system_id": second_system["id"]}).json()

    first_contract = client.post("/contracts", json={"title": "A Contract", "category": "api", "component_id": first_component["id"]}).json()
    client.post("/contracts", json={"title": "B Contract", "category": "api", "component_id": second_component["id"]})

    response = client.get("/contracts", params={"system_id": first_system["id"]})
    assert response.status_code == 200
    assert [item["id"] for item in response.json()] == [first_contract["id"]]


def test_component_contract_verification_lifecycle():
    system = client.post("/systems", json={"name": "Payments", "description": "Payment platform"})
    assert system.status_code == 201
    system_id = system.json()["id"]

    component = client.post("/components", json={
        "name": "Payment API",
        "type": "endpoint",
        "description": "Processes payments",
        "system_id": system_id,
    })
    assert component.status_code == 201
    component_id = component.json()["id"]

    contract = client.post("/contracts", json={
        "title": "Create Payment",
        "description": "Payment creation contract",
        "category": "api",
        "component_id": component_id,
        "label": "env: dev",
    })
    assert contract.status_code == 201
    contract_id = contract.json()["id"]

    verification = client.post("/contract-verifications", json={
        "contract_id": contract_id,
        "contract_version_id": contract.json()["versions"][0]["version_id"],
    })
    assert verification.status_code == 201

    listed = client.get("/contract-verifications", params={"contract_id": contract_id})
    assert listed.status_code == 200
    assert len(listed.json()) == 1

    missing = client.get("/contract-verifications")
    assert missing.status_code == 422

    missing_contract = client.post("/contract-verifications", json={
        "contract_id": "missing",
        "contract_version_id": "missing",
        "system_id": system_id,
    })
    assert missing_contract.status_code == 404


def test_contract_filter_and_component_graph():
    system = client.post("/systems", json={"name": "Platform"}).json()
    first = client.post("/components", json={"name": "A", "type": "service", "system_id": system["id"]}).json()
    second = client.post("/components", json={"name": "B", "type": "service", "system_id": system["id"]}).json()

    first_contract = client.post("/contracts", json={
        "title": "A Contract", "category": "api", "component_id": first["id"]
    }).json()
    client.post("/contracts", json={
        "title": "B Contract", "category": "api", "component_id": second["id"]
    })

    filtered = client.get("/contracts", params={"component_id": first["id"]})
    assert filtered.status_code == 200
    assert [item["id"] for item in filtered.json()] == [first_contract["id"]]

    graph = client.get("/components/graph").json()
    assert len(graph["nodes"]) == 2


def test_version_editing_and_graph_relationships():
    system = client.post("/systems", json={"name": "Platform"}).json()
    first = client.post("/components", json={"name": "A", "type": "service", "system_id": system["id"]}).json()
    second = client.post("/components", json={"name": "B", "type": "service", "system_id": system["id"]}).json()
    first_version = first["versions"][0]["version_id"]
    relations = [{"relation_type": "depends_on", "target_component_id": second["id"]}]
    updated = client.put(f"/components/{first['id']}/versions/{first_version}", json={"relations": relations})
    assert updated.status_code == 200
    new_version = client.post(f"/components/{first['id']}/versions", json={"created_by": "author", "relations": relations})
    assert new_version.status_code == 201
    latest_version = new_version.json()["versions"][-1]["version_id"]
    edges = client.get("/components/graph", params={"component_id": first["id"]}).json()["edges"]
    assert {(edge["source_component_id"], edge["target_component_id"], edge["component_version_id"]) for edge in edges} == {
        (first["id"], second["id"], latest_version)
    }
    specified = client.get("/components/graph", params={"component_id": first["id"], "component_version_id": first_version}).json()["edges"]
    assert len(specified) == 1
    assert specified[0]["component_version_id"] == first_version
    assert client.put(f"/components/{first['id']}/versions/{first_version}", json={"relations": [{"relation_type": "uses", "target_component_id": "missing"}]}).status_code == 404

    contract = client.post("/contracts", json={"title": "API", "category": "api", "component_id": first["id"], "component_version_id": first_version}).json()
    contract_version = contract["versions"][0]["version_id"]
    details = {"requirements": {"functional": ["Create payment"], "non_functional": []}, "design": ["REST"], "verifications": {"programmatic": ["test"], "non_programmatic": []}}
    client.post(f"/contracts/{contract['id']}/versions/{contract_version}/reviews", json={"comment": "Review", "created_by": "reviewer"})
    response = client.put(f"/contracts/{contract['id']}/versions/{contract_version}", json={"contract_details": details})
    assert response.status_code == 200
    assert response.json()["versions"][0]["contract_details"] == details
    assert response.json()["versions"][0]["review_comments"][0]["comment"] == "Review"
    created = client.post(f"/contracts/{contract['id']}/versions", json={"created_by": "author", "contract_details": details})
    assert created.status_code == 201
    assert created.json()["versions"][-1]["review_comments"] == []
    assert client.put(f"/contracts/{contract['id']}", json={"component_id": second["id"]}).status_code == 404


def test_component_graph_traverses_children_and_parents_by_level():
    system = client.post("/systems", json={"name": "Graph System"}).json()
    root = client.post("/components", json={"name": "Root", "type": "module", "system_id": system["id"]}).json()
    child = client.post("/components", json={"name": "Child", "type": "module", "system_id": system["id"]}).json()
    grandchild = client.post("/components", json={"name": "Grandchild", "type": "module", "system_id": system["id"]}).json()

    client.put(f"/components/{root['id']}/versions/{root['versions'][0]['version_id']}", json={"relations": [{"relation_type": "depends_on", "target_component_id": child["id"]}]})
    client.put(f"/components/{child['id']}/versions/{child['versions'][0]['version_id']}", json={"relations": [{"relation_type": "depends_on", "target_component_id": grandchild["id"]}]})

    level_one = client.get("/components/graph", params={"component_id": root["id"], "depth": "1", "direction": "children"}).json()
    assert {node["id"] for node in level_one["nodes"]} == {root["id"], child["id"]}

    all_children = client.get("/components/graph", params={"component_id": root["id"], "depth": "all", "direction": "children"}).json()
    assert {node["id"] for node in all_children["nodes"]} == {root["id"], child["id"], grandchild["id"]}

    parents = client.get("/components/graph", params={"component_id": grandchild["id"], "depth": "all", "direction": "parents"}).json()
    assert {node["id"] for node in parents["nodes"]} == {root["id"], child["id"], grandchild["id"]}


def test_nested_approvals_and_reviews():
    system = client.post("/systems", json={"name": "Platform"}).json()
    component = client.post("/components", json={"name": "API", "type": "endpoint", "system_id": system["id"]}).json()
    component_version = component["versions"][0]["version_id"]

    component_approval = client.post(
        f"/components/{component['id']}/versions/{component_version}/approvals",
        json={"status": "approved", "created_by": "reviewer"},
    )
    assert component_approval.status_code == 201
    assert component_approval.json()["versions"][0]["approval_statuses"][-1]["status"] == "approved"

    component_review = client.post(
        f"/components/{component['id']}/versions/{component_version}/reviews",
        json={"comment": "Looks good", "created_by": "reviewer"},
    )
    assert component_review.status_code == 201
    assert component_review.json()["versions"][0]["review_comments"][-1]["comment"] == "Looks good"

    contract = client.post("/contracts", json={"title": "Create", "category": "api", "component_id": component["id"]}).json()
    contract_version = contract["versions"][0]["version_id"]

    contract_approval = client.post(
        f"/contracts/{contract['id']}/versions/{contract_version}/approvals",
        json={"status": "approved", "created_by": "reviewer"},
    )
    assert contract_approval.status_code == 201
    assert contract_approval.json()["versions"][0]["approval_statuses"][-1]["status"] == "approved"

    verification = client.post(
        "/contract-verifications",
        json={"contract_id": contract["id"], "contract_version_id": contract_version},
    ).json()
    verification_approval = client.post(
        f"/contract-verifications/{verification['id']}/approvals",
        json={"status": "verified", "created_by": "reviewer"},
    )
    assert verification_approval.status_code == 201
    assert verification_approval.json()["approval_statuses"][-1]["status"] == "verified"

    assert client.post(
        f"/components/{component['id']}/versions/{component_version}/approvals",
        json={"status": "verified"},
    ).status_code == 422
    assert client.post(
        f"/contract-verifications/{verification['id']}/approvals",
        json={"status": "submitted"},
    ).status_code == 422


def test_deletes_are_blocked_by_dependencies():
    first_system = client.post("/systems", json={"name": "First"}).json()
    second_system = client.post("/systems", json={"name": "Second"}).json()
    target = client.post("/components", json={"name": "Target", "type": "service", "system_id": first_system["id"]}).json()
    source = client.post("/components", json={"name": "Source", "type": "service", "system_id": second_system["id"], "versions": [{"relations": [{"relation_type": "uses", "target_component_id": target["id"]}]}]}).json()
    contract = client.post("/contracts", json={"title": "Contract", "category": "api", "component_id": target["id"]}).json()
    verification = client.post("/contract-verifications", json={"contract_id": contract["id"], "contract_version_id": contract["versions"][0]["version_id"]}).json()

    assert client.delete(f"/systems/{first_system['id']}").status_code == 409
    assert client.delete(f"/components/{target['id']}").status_code == 409
    assert client.delete(f"/contracts/{contract['id']}").status_code == 409
    assert client.delete(f"/contract-verifications/{verification['id']}").status_code == 204
    assert client.delete(f"/contracts/{contract['id']}").status_code == 204
    assert client.delete(f"/components/{target['id']}").status_code == 409
    assert client.delete(f"/components/{source['id']}").status_code == 204
