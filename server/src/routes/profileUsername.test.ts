import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import { db } from '../db/schema';
import { JWT_SECRET } from '../middleware/auth';
import router from './auth';

test('saved username and unlinked personal details survive refresh and subsequent saves', async () => {
  const original = { get: db.get, all: db.all, run: db.run };
  const details = { contact_phone: '09171234567', birthdate: '1990-05-12', gender: 'Female', address: 'Daet', occupation: 'Teacher', hobbies: 'Reading', school_name: 'Test School', program_major: 'Education' };
  const account = { profile_details: {} as Record<string, string>, id: 7, name: 'Test Reader', username: null as string | null, email: 'reader@example.test', role_id: 1, role_name: 'Admin' };
  db.get = (async (sql: string) => {
    if (sql.includes('LOWER(username)')) return undefined;
    if (sql.includes('SELECT profile_details FROM users')) return { profile_details: account.profile_details };
    if (sql.includes('FROM users')) {
      const { username, ...rest } = account;
      return sql.includes('SELECT *') || sql.includes('u.username') ? { ...account } : rest;
    }
    if (sql.includes('FROM members')) return undefined;
    throw new Error('Unexpected profile query');
  }) as any;
  db.all = (async () => []) as any;
  db.run = (async (sql: string, params: any[]) => {
    if (sql.includes('UPDATE users')) {
      account.name = params[0]; account.username = params[1]; account.email = params[2];
      if (sql.includes("profile_details =")) Object.assign(account.profile_details, JSON.parse(params[3]));
    }
    return { changes: 1 };
  }) as any;
  const app = express();
  app.use(express.json()); app.use('/auth', router);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address() as { port: number };
  const base = `http://127.0.0.1:${address.port}/auth`;
  const headers = { Authorization: `Bearer ${jwt.sign({ id: account.id }, JWT_SECRET)}`, 'Content-Type': 'application/json' };
  try {
    const save = await fetch(`${base}/profile`, { method: 'PUT', headers, body: JSON.stringify({ username: 'reader.updated', ...details }) });
    assert.equal(save.status, 200);
    const saved = (await save.json() as any).user;
    assert.equal(saved.username, 'reader.updated');
    assert.deepEqual(saved.profile_details, details, 'all personal fields must be stored even without a member record');
    const refresh = await fetch(`${base}/me`, { headers });
    assert.equal(refresh.status, 200);
    const refreshed = (await refresh.json() as any).user;
    assert.equal(refreshed.username, 'reader.updated', 'refresh must not clear the saved username from the form');
    assert.deepEqual(refreshed.profile_details, details);
    const secondSave = await fetch(`${base}/profile`, { method: 'PUT', headers, body: JSON.stringify({ name: 'Updated Reader', username: refreshed.username || '' }) });
    assert.equal(secondSave.status, 200);
    assert.equal(account.username, 'reader.updated');
    const finalRefresh = await fetch(`${base}/me`, { headers });
    assert.deepEqual((await finalRefresh.json() as any).user.profile_details, details, 'omitted fields must retain saved values');
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    Object.assign(db, original);
  }
});
