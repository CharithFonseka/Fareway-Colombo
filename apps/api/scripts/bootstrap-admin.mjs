import 'dotenv/config';
import { PasswordHasher } from '@nestjs/authentication';
import pg from 'pg';

const username = process.env.BOOTSTRAP_ADMIN_USERNAME?.trim().toLowerCase();
const displayName = process.env.BOOTSTRAP_ADMIN_DISPLAY_NAME?.trim();
const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) throw new Error('DATABASE_URL is required');
if (!username || !/^[a-z0-9._-]{3,80}$/.test(username)) {
    throw new Error('Admin username must be 3–80 lowercase letters, digits, dots, underscores or hyphens');
}
if (!displayName || displayName.length > 120) {
    throw new Error('Admin display name is required and must fit 120 characters');
}
if (!password || password.length < 12 || password.length > 128) {
    throw new Error('Admin password must be 12–128 characters');
}

const passwordHash = await new PasswordHasher().hash(password);
const client = new pg.Client({ connectionString: databaseUrl });
let inTransaction = false;

try {
    await client.connect();
    await client.query('BEGIN');
    inTransaction = true;
    await client.query('LOCK TABLE staff_user IN EXCLUSIVE MODE');

    const count = await client.query('SELECT count(*)::integer AS count FROM staff_user');
    if (count.rows[0].count !== 0) {
        throw new Error('Bootstrap is allowed only while staff_user is empty');
    }

    const inserted = await client.query(
        `INSERT INTO staff_user (username, display_name, password_hash, role)
     VALUES ($1, $2, $3, 'ADMIN')
     RETURNING id, username`,
        [username, displayName, passwordHash],
    );
    const admin = inserted.rows[0];

    await client.query(
        `INSERT INTO audit_event
       (actor_staff_id, entity_name, entity_id, action, details)
     VALUES ($1, 'staff_user', $1, 'BOOTSTRAP_ADMIN', $2::jsonb)`,
        [admin.id, JSON.stringify({ username: admin.username })],
    );

    await client.query('COMMIT');
    inTransaction = false;
    console.log(`Created first Admin: ${admin.username} (${admin.id})`);
} catch (error) {
    if (inTransaction) await client.query('ROLLBACK').catch(() => { });
    throw error;
} finally {
    await client.end().catch(() => { });
}
