const database = db.getSiblingDB("system_contract_ws");

database.createUser({
  user: "contract_app",
  pwd: "contract_app_password",
  roles: [{ role: "readWrite", db: "system_contract_ws" }],
});

for (const name of ["systems", "components", "contracts", "contract_verifications"]) {
  if (!database.getCollectionNames().includes(name)) {
    database.createCollection(name);
  }
}

database.systems.createIndex({ name: 1 }, { unique: true });
database.components.createIndex({ system_id: 1, name: 1 }, { unique: true });
database.components.createIndex({ "versions.relations.target_component_id": 1 });
database.contracts.createIndex({ component_id: 1 });
database.contracts.createIndex({ title: 1 });
database.contract_verifications.createIndex({ contract_id: 1 });
database.contract_verifications.createIndex({ contract_id: 1, contract_version_id: 1 });
