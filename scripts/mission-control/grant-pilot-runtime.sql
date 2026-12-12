-- Operator step, after migration 0022. The operator creates the ordinary LOGIN
-- role mission_control_pilot_runtime separately and binds its credentials securely.
BEGIN;
REVOKE ALL ON SCHEMA mission_control_pilot FROM PUBLIC;
GRANT USAGE ON SCHEMA mission_control_pilot TO mission_control_pilot_runtime;
GRANT SELECT ON ALL TABLES IN SCHEMA mission_control_pilot TO mission_control_pilot_runtime;
GRANT UPDATE (revision) ON mission_control_pilot.batches TO mission_control_pilot_runtime;
GRANT INSERT ON
  mission_control_pilot.review_decisions,
  mission_control_pilot.review_receipts
TO mission_control_pilot_runtime;
GRANT INSERT (approval_id) ON mission_control_pilot.export_jobs TO mission_control_pilot_runtime;
GRANT INSERT (approval_id) ON mission_control_pilot.export_outbox TO mission_control_pilot_runtime;
GRANT UPDATE (state, attempt, lease_id, lease_until, failure_code, manifest, updated_at)
ON mission_control_pilot.export_jobs TO mission_control_pilot_runtime;
GRANT UPDATE (dispatched_at) ON mission_control_pilot.export_outbox TO mission_control_pilot_runtime;
COMMIT;
