# Admission V4 security / RLS matrix

| Resource | anon | Staff | Admin | Student |
|---|---|---|---|---|
| Students | none | none | select/insert; approved contact-column updates | own row select |
| Courses | none | none | select/insert; catalogue-column updates | courses through own admission |
| Admissions | none | none | select; approved operational-column updates; create via RPC | own admission select |
| Fee dues | none | none | select; label/date updates; create only in schedule RPC | own dues/balance select |
| Payments | none | none | select/insert; no update/delete | own receipt select |
| Allocation ledger | none | none | select; writes only via allocator/reversal/correction RPCs | own ledger read |
| Receipt correction events | none | none | select; append via audited RPC | own linked events select |
| Student attendance | none | none | select/insert; approved attendance-column updates | own row select |
| Existing staff attendance/leave | unchanged existing RLS | existing own-row workflows | existing admin workflow | no new access |

## Enforcement
- RLS is enabled on all Admission tables; Staff has no policy or grant for Admission tables.
- Student reads derive from `students.auth_user_id = auth.uid()`.
- Table-wide UPDATE grants are replaced by explicit column grants for editable master/operational fields.
- Receipt/allocation/correction-event rows are append-only.
- Definer RPCs use `search_path=pg_catalog`, explicit qualified names, admin checks against trusted `app_metadata`, execute ACLs limited to `authenticated`, and explicit `postgres` ownership.
- Verify the effective owner/ACLs and `has_table_privilege()` results in staging. The migration does not FORCE RLS; trusted owner assumption must hold.
- Existing `attendance` and `leave_requests` tables, grants and policies are not modified. Production currently has broad table grants including anon; RLS policies currently target authenticated users only. That legacy grant finding must be addressed separately after a staff workflow regression plan, not silently changed by Admission migration.
- No service-role credential is used by the frontend.
