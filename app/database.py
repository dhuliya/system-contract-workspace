import os
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import HTTPException
from pymongo import ASCENDING, MongoClient


class MongoStore:
    def __init__(self) -> None:
        uri = os.getenv(
            "MONGO_URI",
            "mongodb://contract_app:contract_app_password@127.0.0.1:27018/system_contract_ws?authSource=system_contract_ws",
        )
        database_name = os.getenv("MONGO_DATABASE", "system_contract_ws")
        mock_mode = os.getenv("MONGO_MOCK") == "1"
        if mock_mode:
            if database_name == "system_contract_ws":
                raise RuntimeError(
                    "MONGO_MOCK cannot use the production database system_contract_ws"
                )
            import mongomock

            self.client = mongomock.MongoClient()
        else:
            self.client = MongoClient(uri, serverSelectionTimeoutMS=5000)
        self.database = self.client[database_name]
        self._ensure_indexes()

    def _ensure_indexes(self) -> None:
        self.database.systems.create_index("name", unique=True)
        self.database.components.create_index([("system_id", ASCENDING), ("name", ASCENDING)], unique=True)
        self.database.components.create_index("versions.relations.target_component_id")
        self.database.components.create_index("system_id")
        self.database.contracts.create_index("component_id")
        self.database.contracts.create_index("system_id")
        self.database.contract_verifications.create_index("contract_id")
        self.database.contract_verifications.create_index("system_id")

    @staticmethod
    def now() -> datetime:
        return datetime.now(timezone.utc)

    @staticmethod
    def clean(document: Optional[dict]) -> Optional[dict]:
        if document is None:
            return None
        result = dict(document)
        result.pop("_id", None)
        return result


store = MongoStore()


def find(collection, item_id: str, resource: str) -> dict:
    item = store.clean(collection.find_one({"id": item_id}))
    if item is None:
        raise HTTPException(status_code=404, detail=f"{resource} not found")
    return item


def new_version(payload, created_by: str = "architecture-team") -> dict:
    data = payload.model_dump(mode="json") if hasattr(payload, "model_dump") else payload
    data["version_id"] = str(uuid.uuid4())
    data["created_dt"] = store.now()
    data["created_by"] = data.get("created_by", created_by)
    approvals = []
    for approval in data.get("approval_statuses", []):
        approvals.append({**approval, "created_dt": store.now()})
    data["approval_statuses"] = approvals
    reviews = []
    for review in data.get("review_comments", []):
        reviews.append({**review, "created_dt": store.now()})
    data["review_comments"] = reviews
    return data


def replace_nested_version(collection, item_id: str, version_id: str, mutate) -> dict:
    item = find(collection, item_id, "Item")
    versions = item.get("versions", [])
    matched = False
    for version in versions:
        if version.get("version_id") == version_id:
            mutate(version)
            matched = True
            break
    if not matched:
        raise HTTPException(status_code=404, detail="Version not found")
    collection.update_one({"id": item_id}, {"$set": {"versions": versions}})
    return find(collection, item_id, "Item")
