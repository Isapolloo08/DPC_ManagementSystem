import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import bcrypt from 'bcryptjs';
import {Pool} from 'pg';
import {recoverAdministrator} from './adminRecovery';

test('administrator recovery uses isolated PostgreSQL, preserves accounts and serializes startup', async t => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString || !/^\/dpc_suite_[a-f0-9]{32}$/.test(new URL(connectionString).pathname)) {
    t.skip('Run through scripts/test-isolated.cjs to provision a disposable database.'); return;
  }
  const schema = `recovery_${randomUUID().replace(/-/g,'')}`;
  const admin = new Pool({connectionString});
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'dpc-recovery-'));
  const pool = new Pool({connectionString, options:`-c search_path=${schema}`});
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await pool.query(`CREATE TABLE roles(id SERIAL PRIMARY KEY,name TEXT UNIQUE);
      CREATE TABLE users(id SERIAL PRIMARY KEY,name TEXT,username TEXT UNIQUE,email TEXT UNIQUE,password_hash TEXT,role_id INT REFERENCES roles(id));
      CREATE TABLE audit_logs(id SERIAL PRIMARY KEY,user_id INT REFERENCES users(id),action TEXT,target_table TEXT,target_id INT,details TEXT);
      INSERT INTO roles(name) VALUES ('Admin'),('Member'),('Pastor'),('IT Admin');`);
    assert.equal(await recoverAdministrator(pool,directory),null, 'empty installation stays empty');
    assert.deepEqual(fs.readdirSync(directory),[]);
    await pool.query("INSERT INTO users(name,username,email,password_hash,role_id) VALUES ('Existing member','admin.it','member@example.test','unchanged',2)");
    const results = await Promise.all([recoverAdministrator(pool,directory),recoverAdministrator(pool,directory)]);
    const recovered = results.find(Boolean)!;
    assert.equal(results.filter(Boolean).length,1);
    assert.notEqual(recovered.username,'admin.it', 'username collision does not promote or overwrite member');
    const credentials = JSON.parse(fs.readFileSync(recovered.file,'utf8'));
    const user = (await pool.query('SELECT * FROM users WHERE id=$1',[recovered.id])).rows[0];
    assert.equal(user.name,'Admin IT');
    assert.equal(user.role_id,1);
    assert.equal(await bcrypt.compare(credentials.password,user.password_hash),true);
    assert.notEqual(credentials.password,'admin123');
    const existing = (await pool.query("SELECT * FROM users WHERE username='admin.it'")).rows[0];
    assert.equal(existing.role_id,2); assert.equal(existing.password_hash,'unchanged');
    assert.equal((await pool.query('SELECT * FROM audit_logs')).rowCount,1);
    assert.equal(await recoverAdministrator(pool,directory),null);
    assert.equal(fs.readdirSync(directory).length,1);
    for (const role of [3,4]) {
      await pool.query('UPDATE users SET role_id=$1 WHERE id=$2',[role,recovered.id]);
      assert.equal(await recoverAdministrator(pool,directory),null,'existing Pastor/IT Admin keeps access');
    }
    await pool.query('DELETE FROM audit_logs');
    await pool.query('DELETE FROM users WHERE id=$1',[recovered.id]);
    const blocked = path.join(directory,'not-a-directory'); fs.writeFileSync(blocked,'fixture');
    await assert.rejects(recoverAdministrator(pool,blocked));
    assert.equal((await pool.query('SELECT * FROM users')).rowCount,1,'credential save failure rolls back account creation');
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
    fs.rmSync(directory,{recursive:true,force:true});
  }
});
