// Read-only comparison of the imported balances against the original RESUMO cells.
import assert from "node:assert/strict";
import { pool } from "../apps/api/src/db/client.js";
import { safeNumber } from "../apps/api/src/lib/normalize.js";
import { computeEffectivePermissions } from "../apps/api/src/modules/platform/permissionService.js";

try {
  const snapshot = (await pool.query("SELECT id, parser_version FROM customer_credit_snapshots WHERE is_active ORDER BY imported_at DESC LIMIT 1")).rows[0];
  assert(snapshot && Number(snapshot.parser_version) >= 9, "Reimport the workbook with parser v9 first");
  const rows = (await pool.query("SELECT customer_code, balance_amount, raw_payload FROM customer_credit_snapshot_rows WHERE snapshot_id=$1", [snapshot.id])).rows;
  assert(rows.length > 0, "Empty financial snapshot");
  for (const row of rows) {
    const cell = Object.entries(row.raw_payload).find(([key]) => /^devedor(?:\s*$|\/)/i.test(key.trim()));
    assert(cell, `Missing Devedor cell: ${row.customer_code}`);
    assert(Math.abs(Number(row.balance_amount) - safeNumber(cell[1])) < 0.005, `Incorrect balance: ${row.customer_code}`);
  }
  const sales = (await pool.query(`SELECT p.id,p.full_name,p.role,
    COALESCE(json_agg(json_build_object('permissionKey',u.permission_key,'allowed',u.allowed)) FILTER(WHERE u.permission_key IS NOT NULL),'[]') AS overrides
    FROM profiles p LEFT JOIN user_permissions u ON u.user_id=p.id
    WHERE p.is_active AND (p.role='vendas' OR p.id=ANY($1::uuid[])) GROUP BY p.id`, [process.argv.slice(2)])).rows;
  for (const seller of sales) {
    const permissions = computeEffectivePermissions({ role: seller.role, overrides: seller.overrides });
    assert(permissions.includes("finance.customers.view"), `Credit access denied: ${seller.full_name}`);
    assert(!permissions.includes("finance.manage"), `Financial editing enabled: ${seller.full_name}`);
  }
  console.log(JSON.stringify({ snapshotId: snapshot.id, balancesChecked: rows.length, owing: rows.filter(row => Number(row.balance_amount) < 0).length, salesReadOnly: sales.map(seller => seller.full_name) }, null, 2));
} finally {
  await pool.end();
}
