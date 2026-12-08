export const catalogCampaignSchema = `
  CREATE TABLE catalog_campaigns (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{2,39}$'),
    status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','paused')),
    benefit_type text CHECK (benefit_type IN ('fixed','percent','table')),
    benefit_value text,
    starts_at timestamptz,
    ends_at timestamptz,
    signup_starts_at timestamptz,
    signup_ends_at timestamptz,
    revision integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (ends_at > starts_at),
    CHECK (status <> 'active' OR (signup_starts_at IS NULL) = (signup_ends_at IS NULL)),
    CHECK (signup_ends_at > signup_starts_at),
    CHECK (status <> 'active' OR (starts_at IS NOT NULL AND ends_at IS NOT NULL
      AND benefit_type IS NOT NULL AND benefit_value IS NOT NULL))
  );
  CREATE TABLE catalog_coupon_uses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    campaign_id uuid NOT NULL REFERENCES catalog_campaigns(id),
    account_id uuid NOT NULL,
    full_name text NOT NULL,
    email text,
    phone text,
    customer_code text,
    crm_customer_id uuid,
    quote_id uuid NOT NULL UNIQUE,
    quote_number integer NOT NULL CHECK (quote_number > 0),
    subtotal_cents bigint NOT NULL CHECK (subtotal_cents > 0),
    discount_cents bigint NOT NULL CHECK (discount_cents > 0),
    total_cents bigint NOT NULL CHECK (total_cents >= 0 AND total_cents = subtotal_cents - discount_cents),
    used_at timestamptz NOT NULL DEFAULT now(),
    order_number text,
    order_customer_id uuid,
    order_customer_code text,
    CHECK ((order_number IS NULL) = (order_customer_id IS NULL)
       AND (order_number IS NULL) = (order_customer_code IS NULL))
  );
  CREATE INDEX catalog_coupon_uses_campaign_date ON catalog_coupon_uses(campaign_id, used_at DESC);
  CREATE UNIQUE INDEX catalog_coupon_order_once ON catalog_coupon_uses(order_customer_id, order_number)
    WHERE order_number IS NOT NULL;
  ALTER TABLE catalog_campaigns ENABLE ROW LEVEL SECURITY;
  ALTER TABLE catalog_coupon_uses ENABLE ROW LEVEL SECURITY;
  INSERT INTO catalog_campaigns(name,code) VALUES ('Live da Lili','LIVE-LILI');
`;

export const catalogCampaignTablesMigration = `
  UPDATE catalog_campaigns SET status='draft', benefit_type=NULL, benefit_value=NULL, revision=revision+1
    WHERE benefit_type IN ('percent','fixed') OR (benefit_type='table' AND benefit_value IS NULL) OR (benefit_value IS NOT NULL AND
      (benefit_type IS DISTINCT FROM 'table' OR benefit_value NOT IN ('4','3','2','1','0','-1','-2','3%','5%')));
  ALTER TABLE catalog_campaigns ADD CONSTRAINT catalog_campaign_sheet_table_only CHECK (
    (benefit_type IS NULL AND benefit_value IS NULL) OR
    (benefit_type IS NOT NULL AND benefit_type='table' AND benefit_value IS NOT NULL AND
      benefit_value IN ('4','3','2','1','0','-1','-2','3%','5%')));
  CREATE TABLE catalog_coupon_selections (
    account_id uuid PRIMARY KEY,
    campaign_id uuid NOT NULL REFERENCES catalog_campaigns(id)
  );
  CREATE TABLE catalog_coupon_claims (
    campaign_id uuid NOT NULL REFERENCES catalog_campaigns(id),
    account_id uuid NOT NULL,
    full_name text NOT NULL,
    email text,
    phone text,
    claimed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (campaign_id, account_id)
  );
  CREATE INDEX catalog_coupon_claims_date ON catalog_coupon_claims(campaign_id, claimed_at DESC, account_id);
  ALTER TABLE catalog_coupon_selections ENABLE ROW LEVEL SECURITY;
  ALTER TABLE catalog_coupon_claims ENABLE ROW LEVEL SECURITY;
`;
