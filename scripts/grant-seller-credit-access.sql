-- Run once for existing sales accounts. Future sales accounts inherit the role template.
-- Amanda and Suelen still have legacy viewer profiles; keep their other permissions.
BEGIN;
INSERT INTO user_permissions (user_id, permission_key, allowed)
SELECT id, 'finance.customers.view', TRUE
FROM profiles
WHERE is_active AND (
  role = 'vendas' OR id IN (
    '3c4f772e-453e-4b0b-9263-6f12fe1c647b',
    'c42df4e9-b786-4454-82c5-1c7b25d7a64e'
  )
)
ON CONFLICT (user_id, permission_key) DO UPDATE SET allowed = TRUE;
COMMIT;
