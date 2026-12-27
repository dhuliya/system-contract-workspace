import os
from typing import Any, Optional

import httpx
from mcp.server.fastmcp import FastMCP


API_BASE_URL = os.getenv("CONTRACT_API_BASE_URL", "http://127.0.0.1:8001").rstrip("/")
mcp = FastMCP(
    "Project System Contracts API",
    host=os.getenv("MCP_HOST", "127.0.0.1"),
    port=int(os.getenv("MCP_PORT", "8002")),
    streamable_http_path="/mcp",
    json_response=True,
    stateless_http=True,
)


async def get_api(path: str, params: Optional[dict[str, Any]] = None) -> Any:
    async with httpx.AsyncClient(base_url=API_BASE_URL, timeout=10.0) as client:
        response = await client.get(path, params=params)
        response.raise_for_status()
        return response.json()


async def post_api(path: str, payload: dict[str, Any]) -> Any:
    async with httpx.AsyncClient(base_url=API_BASE_URL, timeout=10.0) as client:
        response = await client.post(path, json=payload)
        response.raise_for_status()
        return response.json()


async def put_api(path: str, payload: dict[str, Any]) -> Any:
    async with httpx.AsyncClient(base_url=API_BASE_URL, timeout=10.0) as client:
        response = await client.put(path, json=payload)
        response.raise_for_status()
        return response.json()


@mcp.tool()
async def api_health() -> dict:
    """Check API availability and confirm MongoDB-backed storage is reachable."""
    return await get_api("/health")


@mcp.tool()
async def list_systems() -> list[dict]:
    """List every system in creation order."""
    return await get_api("/systems")


@mcp.tool()
async def get_system(system_id: str) -> dict:
    """Retrieve one system by its system_id UUID."""
    return await get_api(f"/systems/{system_id}")


@mcp.tool()
async def list_components(system_id: Optional[str] = None) -> list[dict]:
    """List components; set system_id to return only components in that system UUID."""
    params = {"system_id": system_id} if system_id else None
    return await get_api("/components", params)


@mcp.tool()
async def get_component(component_id: str) -> dict:
    """Retrieve one component and its versions by component_id UUID."""
    return await get_api(f"/components/{component_id}")


@mcp.tool()
async def get_component_graph(
    component_id: Optional[str] = None,
    component_version_id: Optional[str] = None,
    depth: str = "all",
    direction: str = "both",
) -> dict:
    """Get component relationship nodes and edges. Filter by component_id/version, traversal depth, and parent/child/both direction."""
    params = {
        "component_id": component_id,
        "component_version_id": component_version_id,
        "depth": depth,
        "direction": direction,
    }
    return await get_api("/components/graph", {key: value for key, value in params.items() if value is not None})


@mcp.tool()
async def list_contracts(component_id: Optional[str] = None, system_id: Optional[str] = None) -> list[dict]:
    """List contracts; filter by component_id, system_id, or both using UUIDs."""
    params = {key: value for key, value in {"component_id": component_id, "system_id": system_id}.items() if value}
    return await get_api("/contracts", params or None)


@mcp.tool()
async def get_contract(contract_id: str) -> dict:
    """Retrieve one contract and its versions by contract_id UUID."""
    return await get_api(f"/contracts/{contract_id}")


@mcp.tool()
async def list_contract_verifications(contract_id: str, system_id: Optional[str] = None) -> list[dict]:
    """List verification records for a contract_id UUID, optionally scoped to system_id."""
    params = {"contract_id": contract_id}
    if system_id:
        params["system_id"] = system_id
    return await get_api("/contract-verifications", params)


@mcp.tool()
async def get_contract_verification(verification_id: str) -> dict:
    """Retrieve one contract verification by its verification_id UUID."""
    return await get_api(f"/contract-verifications/{verification_id}")


@mcp.tool()
async def create_system(payload: dict[str, Any]) -> dict:
    """Create a system. Payload requires name; description and created_by are optional."""
    return await post_api("/systems", payload)


@mcp.tool()
async def update_system(system_id: str, payload: dict[str, Any]) -> dict:
    """Update a system by UUID. Payload may contain name and/or description."""
    return await put_api(f"/systems/{system_id}", payload)


@mcp.tool()
async def create_component(payload: dict[str, Any]) -> dict:
    """Create a component. Payload requires name and type; type may be agent/api/application/backend/cache/class/configuration/consumer/container/database/datastore/endpoint/event_stream/file/frontend/function/gateway/infrastructure/interface/job/library/method/model/module/network/observability/package/platform/provider/queue/search_engine/secret/serverless/service/storage/sub_module/tool/workflow. Optional fields: description, system_id, versions."""
    return await post_api("/components", payload)


@mcp.tool()
async def update_component(component_id: str, payload: dict[str, Any]) -> dict:
    """Update a component by UUID. Payload may contain name, type, and/or description."""
    return await put_api(f"/components/{component_id}", payload)


@mcp.tool()
async def create_component_version(component_id: str, payload: dict[str, Any]) -> dict:
    """Create a component version. Payload may include created_by, approval_statuses, review_comments, and relations."""
    return await post_api(f"/components/{component_id}/versions", payload)


@mcp.tool()
async def update_component_version(component_id: str, version_id: str, payload: dict[str, Any]) -> dict:
    """Replace a component version's relations with relation_type/target_component_id pairs."""
    return await put_api(f"/components/{component_id}/versions/{version_id}", payload)


@mcp.tool()
async def add_component_approval(component_id: str, version_id: str, payload: dict[str, Any]) -> dict:
    """Append an approval to a component version. Status: drafted, submitted, approved, rejected, revision, archieved, or cancelled. Payload may include created_by."""
    return await post_api(f"/components/{component_id}/versions/{version_id}/approvals", payload)


@mcp.tool()
async def add_component_review(component_id: str, version_id: str, payload: dict[str, Any]) -> dict:
    """Append a review comment to a component version. Payload requires comment and may include created_by."""
    return await post_api(f"/components/{component_id}/versions/{version_id}/reviews", payload)


@mcp.tool()
async def create_contract(payload: dict[str, Any]) -> dict:
    """Create a contract. Payload requires title, category, and component_id; category must be one of accessibility/api/automation_test/availability/backup_and_recovery/compatibility/compliance/data_integrity/data_privacy/deployment/disaster_recovery/documentation/error_handling/functionality/integration/interoperability/maintainability/monitoring/observability/performance/reliability/resilience/scalability/security/testability/usability. Optional fields: description, component_version_id, label, system_id, and versions."""
    return await post_api("/contracts", payload)


@mcp.tool()
async def update_contract(contract_id: str, payload: dict[str, Any]) -> dict:
    """Update a contract by UUID. Payload may contain title, category, description, component_id, component_version_id, label, or system_id; use create_contract category values."""
    return await put_api(f"/contracts/{contract_id}", payload)


@mcp.tool()
async def create_contract_version(contract_id: str, payload: dict[str, Any]) -> dict:
    """Create a contract version. Payload may include created_by, approval_statuses, review_comments, and contract_details."""
    return await post_api(f"/contracts/{contract_id}/versions", payload)


@mcp.tool()
async def update_contract_version(contract_id: str, version_id: str, payload: dict[str, Any]) -> dict:
    """Replace a contract version's contract_details, including requirements, design, and verifications."""
    return await put_api(f"/contracts/{contract_id}/versions/{version_id}", payload)


@mcp.tool()
async def add_contract_approval(contract_id: str, version_id: str, payload: dict[str, Any]) -> dict:
    """Append an approval to a contract version. Status: drafted, submitted, approved, rejected, revision, archieved, or cancelled. Payload may include created_by."""
    return await post_api(f"/contracts/{contract_id}/versions/{version_id}/approvals", payload)


@mcp.tool()
async def add_contract_review(contract_id: str, version_id: str, payload: dict[str, Any]) -> dict:
    """Append a review comment to a contract version. Payload requires comment and may include created_by."""
    return await post_api(f"/contracts/{contract_id}/versions/{version_id}/reviews", payload)


@mcp.tool()
async def create_contract_verification(payload: dict[str, Any]) -> dict:
    """Create a contract verification. Payload requires contract_id and contract_version_id; system_id is optional."""
    return await post_api("/contract-verifications", payload)


@mcp.tool()
async def update_contract_verification(verification_id: str, payload: dict[str, Any]) -> dict:
    """Update a verification by UUID. Payload may contain contract_version_id and/or system_id."""
    return await put_api(f"/contract-verifications/{verification_id}", payload)


@mcp.tool()
async def add_contract_verification_approval(verification_id: str, payload: dict[str, Any]) -> dict:
    """Append an approval to a contract verification. Status: drafted, verified, checked, rejected, revision, archieved, or cancelled. Payload may include created_by."""
    return await post_api(f"/contract-verifications/{verification_id}/approvals", payload)


@mcp.tool()
async def add_contract_verification_review(verification_id: str, payload: dict[str, Any]) -> dict:
    """Append a review comment to a contract verification. Payload requires comment and may include created_by."""
    return await post_api(f"/contract-verifications/{verification_id}/reviews", payload)


if __name__ == "__main__":
    mcp.run(transport="streamable-http")
