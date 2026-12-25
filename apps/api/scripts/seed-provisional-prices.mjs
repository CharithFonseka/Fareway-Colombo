import 'dotenv/config';
import pg from 'pg';

const mode = process.argv[2] ?? '--check';
if (!['--check', '--apply'].includes(mode) || process.argv.length > 3) {
  throw new Error('Usage: node scripts/seed-provisional-prices.mjs [--check|--apply]');
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');

const apply = mode === '--apply';
const prices = new Map([
  ['Shirt', 250], ['T-shirt', 150], ['Blouse', 250], ['Trousers', 200],
  ['Dress', 400], ['Shorts', 175], ['Skirt', 200], ['Sarong', 100],
]);
const services = new Map([
  ['Wash & Fold', 80],
  ['Wash & Iron/Press', 100],
  ['Iron/Press Only', 60],
  ['Dry Cleaning', 160],
  ['Stain Removal/Special Treatment', 130],
]);
const tiers = [
  { name: 'Normal', hours: 24, surcharge: 0 },
  { name: 'Express', hours: 12, surcharge: 25 },
  { name: 'Fast', hours: 4, surcharge: 50 },
];
const customerTypes = ['GUEST', 'WALK_IN'];
const effectiveFrom = new Date();
const client = new pg.Client({ connectionString: databaseUrl });
let inTransaction = false;
let changes = 0;

async function audit(entity, id, details) {
  await client.query(
    `INSERT INTO audit_event (entity_name, entity_id, action, details)
     VALUES ($1, $2, 'SEED_PROVISIONAL_PRICING', $3::jsonb)`,
    [entity, id, JSON.stringify({ ...details, provisional: true })],
  );
  changes++;
}

async function ensureCatalogEntry(table, name) {
  // The table identifiers come from the two fixed calls below.
  const existing = (await client.query(`SELECT id, is_active FROM ${table} WHERE name=$1`, [name])).rows[0];
  if (existing) {
    if (!existing.is_active) throw new Error(`${name} is inactive; Admin review required`);
    return existing.id;
  }
  const result = await client.query(`INSERT INTO ${table} (name) VALUES ($1) RETURNING id`, [name]);
  await audit(table, result.rows[0].id, { name });
  return result.rows[0].id;
}

async function wasProvisionallyConfigured(entity, id) {
  const found = await client.query(
    `SELECT action FROM audit_event WHERE entity_name=$1 AND entity_id=$2
     ORDER BY occurred_at DESC, id DESC LIMIT 1`,
    [entity, id],
  );
  return ['SEED_PROVISIONAL_PRICING', 'ALIGN_SRS_CATALOG'].includes(found.rows[0]?.action);
}

async function requireUnusedTier(tier) {
  const used = await client.query('SELECT 1 FROM laundry_order WHERE service_tier_id=$1 LIMIT 1', [tier.id]);
  if (used.rowCount) throw new Error(`Tier ${tier.name} is used by orders; Admin must create a replacement`);
}

async function ensureTier({ name, hours, surcharge }) {
  let existing = (await client.query('SELECT * FROM service_tier WHERE name=$1', [name])).rows[0];
  // The older demo seed used Standard (48h); migrate it only if it remains an unused provisional tier.
  if (!existing && name === 'Normal') {
    const legacy = (await client.query("SELECT * FROM service_tier WHERE name='Standard'", [])).rows[0];
    if (legacy && legacy.is_active && await wasProvisionallyConfigured('service_tier', legacy.id)) {
      await requireUnusedTier(legacy);
      existing = legacy;
    }
  }
  if (!existing) {
    const row = (await client.query(
      'INSERT INTO service_tier(name,turnaround_hours,surcharge_percent) VALUES($1,$2,$3) RETURNING id',
      [name, hours, surcharge],
    )).rows[0];
    await audit('service_tier', row.id, { name, turnaroundHours: hours, surchargePercent: surcharge });
    return;
  }
  if (existing.is_active && existing.name === name && existing.turnaround_hours === hours && Number(existing.surcharge_percent) === surcharge) return;
  if (!existing.is_active || !await wasProvisionallyConfigured('service_tier', existing.id)) {
    throw new Error(`Tier ${name} differs from the provisional values; Admin review required`);
  }
  await requireUnusedTier(existing);
  await client.query('UPDATE service_tier SET name=$1,turnaround_hours=$2,surcharge_percent=$3 WHERE id=$4',
    [name, hours, surcharge, existing.id]);
  await audit('service_tier', existing.id, {
    before: { name: existing.name, turnaroundHours: existing.turnaround_hours, surchargePercent: existing.surcharge_percent },
    name, turnaroundHours: hours, surchargePercent: surcharge,
  });
}

async function retireLegacyService() {
  const legacy = (await client.query("SELECT id,is_active FROM service_type WHERE name='Wash, Dry & Iron'")).rows[0];
  if (!legacy) return;
  if (!await wasProvisionallyConfigured('service_type', legacy.id)) throw new Error('Legacy service requires Admin review');
  const rates = await client.query(
    'SELECT id,effective_from,effective_until FROM price_rule WHERE service_type_id=$1 AND (effective_until IS NULL OR effective_until>$2)',
    [legacy.id, effectiveFrom],
  );
  for (const rate of rates.rows) {
    if (!(await wasProvisionallyConfigured('price_rule', rate.id)) || rate.effective_from >= effectiveFrom) {
      throw new Error('Legacy service has a non-provisional or future price requiring Admin review');
    }
    await client.query('UPDATE price_rule SET effective_until=$1 WHERE id=$2', [effectiveFrom, rate.id]);
    await audit('price_rule', rate.id, { previousEffectiveUntil: rate.effective_until, effectiveUntil: effectiveFrom, reason: 'Retired provisional service' });
  }
  if (legacy.is_active) {
    await client.query('UPDATE service_type SET is_active=false WHERE id=$1', [legacy.id]);
    await audit('service_type', legacy.id, { name: 'Wash, Dry & Iron', isActive: false, reason: 'Replaced by SRS service choices' });
  }
}

async function ensurePrice(customerType, itemName, itemId, serviceName, serviceId, amount) {
  const existing = await client.query(
    `SELECT id,effective_from,effective_until,unit_price_lkr FROM price_rule
     WHERE customer_type=$1 AND corporate_account_id IS NULL AND item_type_id=$2 AND service_type_id=$3
       AND (effective_until IS NULL OR effective_until>$4)`,
    [customerType, itemId, serviceId, effectiveFrom],
  );
  if (existing.rowCount) {
    const rule = existing.rows[0];
    if (existing.rowCount === 1 && rule.effective_from <= effectiveFrom && rule.effective_until === null && Number(rule.unit_price_lkr) === Number(amount)) return;
    throw new Error(`Existing ${customerType} price for ${itemName} / ${serviceName} requires Admin review`);
  }
  const row = (await client.query(
    `INSERT INTO price_rule(customer_type,item_type_id,service_type_id,unit_price_lkr,effective_from)
     VALUES($1,$2,$3,$4,$5) RETURNING id`,
    [customerType, itemId, serviceId, amount, effectiveFrom],
  )).rows[0];
  await audit('price_rule', row.id, {
    customerType, itemName, serviceName, unitPriceLkr: amount,
    source: 'Development example derived from the prior provisional garment prices',
  });
}

try {
  await client.connect();
  await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
  inTransaction = true;
  await client.query('LOCK TABLE item_type, service_type, service_tier, price_rule, laundry_order, order_item IN SHARE ROW EXCLUSIVE MODE');
  const serviceIds = new Map();
  for (const serviceName of services.keys()) serviceIds.set(serviceName, await ensureCatalogEntry('service_type', serviceName));
  for (const tier of tiers) await ensureTier(tier);
  for (const [itemName, basePrice] of prices) {
    const itemId = await ensureCatalogEntry('item_type', itemName);
    for (const [serviceName, percent] of services) {
      const amount = (basePrice * percent / 100).toFixed(2);
      for (const customerType of customerTypes) {
        await ensurePrice(customerType, itemName, itemId, serviceName, serviceIds.get(serviceName), amount);
      }
    }
  }
  await retireLegacyService();
  await client.query(apply ? 'COMMIT' : 'ROLLBACK');
  inTransaction = false;
  console.log(`${apply ? 'Applied' : 'Check complete; no changes saved'}: ${changes} provisional catalog and price changes`);
} catch (error) {
  if (inTransaction) await client.query('ROLLBACK').catch(() => {});
  throw error;
} finally {
  await client.end().catch(() => {});
}
