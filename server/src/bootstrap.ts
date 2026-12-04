import bcrypt from 'bcryptjs';
import { pool } from './db';

// On a brand new database, creates the Principal login from the .env values.
export async function ensurePrincipal() {
  const users = await pool.query('SELECT 1 FROM users LIMIT 1');
  if (users.rowCount) return;

  const name = process.env.BOOTSTRAP_PRINCIPAL_NAME || 'School Principal';
  const username = process.env.BOOTSTRAP_PRINCIPAL_USERNAME;
  const password = process.env.BOOTSTRAP_PRINCIPAL_PASSWORD;
  if (!username || !password || password.length < 12) {
    console.warn('No Principal created: set BOOTSTRAP_PRINCIPAL_USERNAME and a password of 12+ characters in .env');
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const user = await client.query(
      'INSERT INTO users(name,username,password_hash) VALUES($1,$2,$3) RETURNING id',
      [name, username, await bcrypt.hash(password, 12)]);
    await client.query(
      "INSERT INTO user_roles(user_id,role_id) SELECT $1, id FROM roles WHERE name='Principal'",
      [user.rows[0].id]);
    await client.query('COMMIT');
    console.log(`Principal login created for username: ${username}`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
