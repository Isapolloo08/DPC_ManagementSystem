import {randomBytes, randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import type {Pool} from 'pg';

/** Local startup recovery only. Never expose recovery credentials through a public route. */
export async function recoverAdministrator(pool: Pick<Pool, 'connect'>, directory: string) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Serialize recovery and account writes, including simultaneous server startups.
    await client.query('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
    const counts = await client.query(`SELECT COUNT(*) AS users,
      COUNT(*) FILTER (WHERE LOWER(r.name) IN ('admin','pastor','it admin')) AS admins
      FROM users u LEFT JOIN roles r ON r.id=u.role_id`);
    if (Number(counts.rows[0].users) === 0 || Number(counts.rows[0].admins) > 0) {
      await client.query('COMMIT');
      return null;
    }
    const role = await client.query("SELECT id FROM roles WHERE LOWER(name)='admin' ORDER BY id LIMIT 1");
    if (!role.rows[0]) throw new Error('Admin role is missing; cannot recover an administrator.');
    let username = 'admin.it';
    while ((await client.query('SELECT id FROM users WHERE LOWER(username)=$1 OR LOWER(email)=$2', [username, `${username}@recovery.local`])).rowCount) {
      username = `admin.it.${randomBytes(6).toString('hex')}`;
    }
    const password = randomBytes(24).toString('base64url');
    const hash = await bcrypt.hash(password, 12);
    const database = await client.query('SELECT current_database() AS name');
    fs.mkdirSync(directory, {recursive:true, mode:0o700});
    const file = path.join(directory, `admin-recovery-${randomUUID()}.json`);
    // Save before committing so a disk error cannot leave an inaccessible new account.
    fs.writeFileSync(file, JSON.stringify({database:database.rows[0].name, username, password,
      name:'Admin IT', role:'Admin', createdAt:new Date().toISOString(),
      instructions:'Sign in locally, change this password in your profile, then delete this file.'}, null, 2), {flag:'wx', mode:0o600});
    const result = await client.query(`INSERT INTO users (name,username,email,password_hash,role_id)
      VALUES ($1,$2,$3,$4,$5) RETURNING id`, ['Admin IT',username,`${username}@recovery.local`,hash,role.rows[0].id]);
    const id = result.rows[0].id;
    await client.query(`INSERT INTO audit_logs (user_id,action,target_table,target_id,details)
      VALUES ($1,'CREATE','users',$1,$2)`, [id,'Automatic local recovery created an Admin IT account because no administrator remained.']);
    await client.query('COMMIT');
    return {id, username, file};
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
