import 'dotenv/config';
import pg from 'pg';

const mode = process.argv[2] ?? '--check';
if (!['--check', '--apply'].includes(mode) || process.argv.length > 3) {
  throw new Error('Usage: node scripts/seed-provisional-prices.mjs [--check|--apply]');
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');

const apply = mode === '--apply';
const effectiveFrom = '2026-12-05T00:00:00+05:30';
const serviceName = 'Wash, Dry & Iron';
const prices = new Map([
  ['Shirt', 250],
  ['T-shirt', 150],
  ['Blouse', 250],
  ['Trousers', 200],
  ['Dress', 400],
  ['Shorts', 175],
  ['Skirt', 200],
  ['Sarong', 100],
]);

const client = new pg.Client({ connectionString: databaseUrl });
let inTransaction = false;
let createdCount = 0;

async function audit(entityName, entityId, details) {
  await client.query(
    `INSERT INTO audit_event
       (entity_name, entity_id, action, details)
     VALUES ($1, $2, 'SEED_PROVISIONAL_PRICING', $3::jsonb)`,
    [entityName, entityId, JSON.stringify(details)],
  );
}

async function ensureItem(name) {
  const existing = await client.query(
    'SELECT id, is_active FROM item_type WHERE name = $1',
    [name],
  );

  if (existing.rows.length) {
    if (!existing.rows[0].is_active) {
      throw new Error(`Item "${name}" exists but is inactive`);
    }
    return existing.rows[0].id;
  }

  const result = await client.query(
    'INSERT INTO item_type (name) VALUES ($1) RETURNING id',
    [name],
  );
  const id = result.rows[0].id;
  await audit('item_type', id, { name, provisional: true });
  createdCount++;
  console.log(`${apply ? 'Created' : 'Would create'} item: ${name}`);
  return id;
}

async function ensureService() {
  const existing = await client.query(
    'SELECT id, is_active FROM service_type WHERE name = $1',
    [serviceName],
  );

  if (existing.rows.length) {
    if (!existing.rows[0].is_active) {
      throw new Error(`Service "${serviceName}" exists but is inactive`);
    }
    return existing.rows[0].id;
  }

  const result = await client.query(
    'INSERT INTO service_type (name) VALUES ($1) RETURNING id',
    [serviceName],
  );
  const id = result.rows[0].id;
  await audit('service_type', id, { name: serviceName, provisional: true });
  createdCount++;
  console.log(`${apply ? 'Created' : 'Would create'} service: ${serviceName}`);
  return id;
}

async function ensureTier(name, hours, surchargePercent) {
  const existing = await client.query(
    `SELECT id, is_active, turnaround_hours, surcharge_percent
     FROM service_tier WHERE name = $1`,
    [name],
  );

  if (existing.rows.length) {
    const tier = existing.rows[0];
    if (
      !tier.is_active ||
      tier.turnaround_hours !== hours ||
      Number(tier.surcharge_percent) !== surchargePercent
    ) {
      throw new Error(`Tier "${name}" exists with different settings`);
    }
    return;
  }

  const result = await client.query(
    `INSERT INTO service_tier (name, turnaround_hours, surcharge_percent)
     VALUES ($1, $2, $3) RETURNING id`,
    [name, hours, surchargePercent],
  );
  await audit('service_tier', result.rows[0].id, {
    name,
    turnaroundHours: hours,
    surchargePercent,
    provisional: true,
  });
  createdCount++;
  console.log(`${apply ? 'Created' : 'Would create'} tier: ${name}`);
}

async function ensurePrice(customerType, itemName, itemId, serviceId, amount) {
  const existing = await client.query(
    `SELECT effective_from, effective_until, unit_price_lkr
     FROM price_rule
     WHERE customer_type = $1
       AND corporate_account_id IS NULL
       AND item_type_id = $2
       AND service_type_id = $3`,
    [customerType, itemId, serviceId],
  );

  if (existing.rows.length) {
    const rule = existing.rows[0];
    const matches =
      existing.rows.length === 1 &&
      rule.effective_from.getTime() === new Date(effectiveFrom).getTime() &&
      rule.effective_until === null &&
      Number(rule.unit_price_lkr) === amount;

    if (!matches) {
      throw new Error(
        `Existing ${customerType} price rules for "${itemName}" need Admin review`,
      );
    }
    return;
  }

  const result = await client.query(
    `INSERT INTO price_rule
       (customer_type, item_type_id, service_type_id,
        unit_price_lkr, effective_from)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [customerType, itemId, serviceId, amount, effectiveFrom],
  );

  await audit('price_rule', result.rows[0].id, {
    customerType,
    itemName,
    serviceName,
    unitPriceLkr: amount,
    effectiveFrom,
    provisional: true,
    source: 'https://thelaundry-galle.com/',
  });
  createdCount++;
  console.log(
    `${apply ? 'Created' : 'Would create'} ${customerType} price: ` +
      `${itemName} LKR ${amount}`,
  );
}

try {
  await client.connect();
  await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
  inTransaction = true;

  await client.query(
    `LOCK TABLE item_type, service_type, service_tier, price_rule
     IN SHARE ROW EXCLUSIVE MODE`,
  );

  const serviceId = await ensureService();
  await ensureTier('Standard', 48, 0);
  await ensureTier('Express', 24, 50);

  for (const [itemName, amount] of prices) {
    const itemId = await ensureItem(itemName);
    await ensurePrice('GUEST', itemName, itemId, serviceId, amount);
    await ensurePrice('WALK_IN', itemName, itemId, serviceId, amount);
  }

  await client.query(apply ? 'COMMIT' : 'ROLLBACK');
  inTransaction = false;
  console.log(
    `${apply ? 'Applied' : 'Check complete; no changes saved'}: ` +
      `${createdCount} new records`,
  );
} catch (error) {
  if (inTransaction) await client.query('ROLLBACK').catch(() => {});
  throw error;
} finally {
  await client.end().catch(() => {});
}
