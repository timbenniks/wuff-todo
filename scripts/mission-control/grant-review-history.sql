-- After 0023, grant only append and owner-checked read access to the existing runtime.
GRANT SELECT, INSERT ON TABLE mission_control_pilot.review_history TO mission_control_pilot_runtime;
