from datetime import datetime
from enum import Enum
from typing import Literal, Optional

from pydantic import AliasChoices, BaseModel, ConfigDict, Field


ContractCategory = Literal[
    "accessibility", "api", "automation_test", "availability", "backup_and_recovery",
    "compatibility", "compliance", "data_integrity", "data_privacy", "deployment",
    "disaster_recovery", "documentation", "error_handling", "functionality", "integration",
    "interoperability", "maintainability", "monitoring", "observability", "performance",
    "reliability", "resilience", "scalability", "security", "testability", "usability",
]

ComponentType = Literal[
    "agent", "api", "application", "backend", "cache", "class", "configuration",
    "consumer", "container", "database", "datastore", "endpoint", "event_stream",
    "file", "frontend", "function", "gateway", "infrastructure", "interface", "job",
    "library", "method", "model", "module", "network", "observability", "package",
    "platform", "provider", "queue", "search_engine", "secret", "serverless",
    "service", "storage", "sub_module", "tool", "workflow",
]

ReviewStatus = Literal[
    "drafted", "submitted", "approved", "rejected", "revision", "archieved", "cancelled",
]

VerificationStatus = Literal[
    "drafted", "verified", "checked", "rejected", "revision", "archieved", "cancelled",
]


class ApprovalCreate(BaseModel):
    status: ReviewStatus
    created_by: str = Field(default="architecture-team", min_length=1)


class VerificationApprovalCreate(BaseModel):
    status: VerificationStatus
    created_by: str = Field(default="architecture-team", min_length=1)


class Approval(BaseModel):
    status: str
    created_dt: datetime
    created_by: str


class ReviewCreate(BaseModel):
    comment: str = Field(min_length=1)
    created_by: str = Field(default="architecture-team", min_length=1)


class Review(BaseModel):
    comment: str
    created_dt: datetime
    created_by: str


class RelationCreate(BaseModel):
    relation_type: str = Field(min_length=1)
    target_component_id: str = Field(min_length=1)


class Relation(BaseModel):
    relation_type: str
    target_component_id: str


class ComponentVersionCreate(BaseModel):
    created_by: str = Field(default="architecture-team", min_length=1)
    approval_statuses: list[ApprovalCreate] = Field(default_factory=list)
    review_comments: list[ReviewCreate] = Field(default_factory=list)
    relations: list[RelationCreate] = Field(default_factory=list)


class ComponentCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    type: ComponentType
    description: Optional[str] = None
    system_id: Optional[str] = None
    versions: list[ComponentVersionCreate] = Field(default_factory=list)


class ComponentUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    type: Optional[ComponentType] = None
    description: Optional[str] = None


class ComponentVersionUpdate(BaseModel):
    relations: list[RelationCreate]


class Requirements(BaseModel):
    functional: list[str] = Field(default_factory=list)
    non_functional: list[str] = Field(default_factory=list)


class Verifications(BaseModel):
    programmatic: list[str] = Field(default_factory=list)
    non_programmatic: list[str] = Field(default_factory=list)


class ContractDetails(BaseModel):
    requirements: Requirements = Field(default_factory=Requirements)
    design: list[str] = Field(default_factory=list)
    verifications: Verifications = Field(default_factory=Verifications)


class ContractVersionCreate(BaseModel):
    created_by: str = Field(default="architecture-team", min_length=1)
    approval_statuses: list[ApprovalCreate] = Field(default_factory=list)
    review_comments: list[ReviewCreate] = Field(default_factory=list)
    contract_details: ContractDetails = Field(default_factory=ContractDetails)


class ContractVersionUpdate(BaseModel):
    contract_details: ContractDetails


class ContractCreate(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    title: str = Field(min_length=1, max_length=255)
    description: Optional[str] = None
    category: ContractCategory = Field(validation_alias=AliasChoices("category", "type"))
    component_id: str = Field(min_length=1)
    component_version_id: Optional[str] = None
    label: Optional[str] = None
    system_id: Optional[str] = None
    versions: list[ContractVersionCreate] = Field(default_factory=list)


class ContractUpdate(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    description: Optional[str] = None
    category: Optional[ContractCategory] = Field(default=None, validation_alias=AliasChoices("category", "type"))
    component_id: Optional[str] = None
    component_version_id: Optional[str] = None
    label: Optional[str] = None
    system_id: Optional[str] = None


class ContractVerificationCreate(BaseModel):
    contract_id: str = Field(min_length=1)
    contract_version_id: str = Field(min_length=1)
    system_id: Optional[str] = None
    approval_statuses: list[VerificationApprovalCreate] = Field(default_factory=list)
    review_comments: list[ReviewCreate] = Field(default_factory=list)


class ContractVerificationUpdate(BaseModel):
    contract_version_id: Optional[str] = Field(default=None, min_length=1)
    system_id: Optional[str] = None


class SystemCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    description: Optional[str] = None
    created_by: str = Field(default="architecture-team", min_length=1)


class SystemUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    description: Optional[str] = None
