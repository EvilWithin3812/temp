-- circle_identity may update only the columns the app changes. Who someone is (ms_oid,
-- enrollment, kind, programme, batch, masked email) is fixed at sign-up and can't be rewritten,
-- even by a bug or an injection in the identity role.
REVOKE UPDATE ON identity.accounts FROM circle_identity;
GRANT UPDATE (status, full_name, visibility, updated_at) ON identity.accounts TO circle_identity;
