import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { pool } from './db';
import { migrate } from './migrate';

async function main() {
  const name = process.env.BOOTSTRAP_PRINCIPAL_NAME;
  const username = process.env.BOOTSTRAP_PRINCIPAL_USERNAME;
  const password = process.env.BOOTSTRAP_PRINCIPAL_PASSWORD;
  if (!name || !username || !password || password.length < 12) {
    throw new Error('Set BOOTSTRAP_PRINCIPAL_NAME, BOOTSTRAP_PRINCIPAL_USERNAME and BOOTSTRAP_PRINCIPAL_PASSWORD (minimum 12 characters).');
  }
  await migrate();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const hash = await bcrypt.hash(password, 12);
    const user = await client.query(
      `INSERT INTO users(name,username,password_hash) VALUES($1,$2,$3)
       ON CONFLICT(username) DO UPDATE SET name=EXCLUDED.name
       RETURNING id`, [name, username, hash]
    );
    const role = await client.query("SELECT id FROM roles WHERE name='Principal'");
    await client.query(
      'INSERT INTO user_roles(user_id,role_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
      [user.rows[0].id, role.rows[0].id]
    );
    await client.query('COMMIT');
    console.log(`Principal account ready for username: ${username}`);
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
    await pool.end();
  }
}
main().catch(err => { console.error(err); process.exit(1); });
