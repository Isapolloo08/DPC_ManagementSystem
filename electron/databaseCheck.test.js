const {test} = require('node:test');
const assert = require('node:assert/strict');
const {checkDatabase} = require('./databaseCheck');

const url = 'postgres://postgres:private-fixture@localhost:5432/dpc_fixture';

for (const [code,state] of [['3D000','missing'],['28P01','authentication_failed'],['28000','authentication_failed'],['ECONNREFUSED','unavailable'],['ETIMEDOUT','unavailable'],['42501','unavailable']]) {
  test(`startup classifies ${code} as ${state} and closes the connection`, async () => {
    let ended = false;
    class Client {
      async connect() { throw Object.assign(new Error('private-fixture'), {code}); }
      async end() { ended = true; }
    }
    const result = await checkDatabase(url, {ClientImpl:Client});
    assert.equal(result.state, state);
    assert.ok(!JSON.stringify(result).includes('private-fixture'));
    assert.equal(ended, true);
  });
}

test('startup verifies an existing database with a read-only query', async () => {
  let options, ended = false;
  class Client {
    constructor(value) { options = value; }
    async connect() {}
    async query(sql) { assert.equal(sql, 'SELECT 1'); }
    async end() { ended = true; }
  }
  assert.deepEqual(await checkDatabase(url, {ClientImpl:Client}), {state:'exists'});
  assert.equal(new URL(options.connectionString).pathname, '/dpc_fixture');
  assert.equal(options.connectionTimeoutMillis, 5000);
  assert.equal(ended, true);
});

for (const exists of [true,false]) test(`credential check authenticates against postgres and reads target existence (${exists})`, async () => {
  let ended = false;
  class Client {
    constructor(options) { assert.equal(new URL(options.connectionString).pathname, '/postgres'); }
    async connect() {}
    async query(sql, values) {
      assert.equal(sql, 'SELECT 1 FROM pg_database WHERE datname=$1');
      assert.deepEqual(values, ['dpc_fixture']);
      return {rowCount:exists ? 1 : 0};
    }
    async end() { ended = true; }
  }
  assert.deepEqual(await checkDatabase(url, {ClientImpl:Client, credentialsOnly:true}), {state:exists ? 'exists' : 'missing'});
  assert.equal(ended, true);
});

test('a missing maintenance database cannot be treated as a missing DPC database', async () => {
  class Client {
    async connect() { throw Object.assign(new Error('missing postgres'), {code:'3D000'}); }
    async end() {}
  }
  assert.equal((await checkDatabase(url, {ClientImpl:Client, credentialsOnly:true})).state, 'unavailable');
});
