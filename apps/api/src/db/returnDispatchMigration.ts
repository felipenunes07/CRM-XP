export const returnDispatchMigration = `
INSERT INTO permissions(key,name,description) VALUES('returns.invite','Trocas: links de remessa','Gerar declarações por cliente') ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(role,permission_key) VALUES('vendas','returns.invite'),('operacional','returns.invite'),('admin','returns.invite') ON CONFLICT DO NOTHING;
ALTER TABLE return_cases ADD COLUMN has_declaration boolean NOT NULL DEFAULT false;
CREATE TABLE return_deadline_rules (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 triage_days int NOT NULL DEFAULT 7 CHECK(triage_days BETWEEN 0 AND 365),
 vv_days int NOT NULL DEFAULT 14 CHECK(vv_days BETWEEN 0 AND 365),
 warranty_days int CHECK(warranty_days BETWEEN 0 AND 3650),
 weekdays boolean NOT NULL DEFAULT false, version int NOT NULL DEFAULT 1
);
INSERT INTO return_deadline_rules DEFAULT VALUES;
CREATE TABLE return_customer_shipments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid NOT NULL REFERENCES customers(id),
 token_hash text UNIQUE NOT NULL, issued_by uuid NOT NULL REFERENCES profiles(id),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '30 days',
 sent_on date, lines jsonb, warranty_days int, weekdays boolean NOT NULL DEFAULT false,
 submission_hash text, submitted_at timestamptz, checked jsonb,
 case_id uuid UNIQUE REFERENCES return_cases(id)
);
CREATE INDEX return_shipments_submitted ON return_customer_shipments(submitted_at DESC) WHERE submitted_at IS NOT NULL;
`;
