const {Client} = require('pg');

// Read-only checks: never initialize schema or change the active connection.
async function checkDatabase(connectionString, {ClientImpl = Client, credentialsOnly = false, ssl} = {}) {
  let client;
  try {
    const target = new URL(connectionString);
    const database = decodeURIComponent(target.pathname.slice(1));
    if (credentialsOnly) target.pathname = '/postgres';
    client = new ClientImpl({connectionString:target.toString(), connectionTimeoutMillis:5000, query_timeout:5000, ...(ssl ? {ssl} : {})});
    await client.connect();
    if (credentialsOnly) {
      const result = await client.query('SELECT 1 FROM pg_database WHERE datname=$1', [database]);
      return {state:result.rowCount ? 'exists' : 'missing'};
    }
    await client.query('SELECT 1');
    return {state:'exists'};
  } catch (error) {
    if (error.code === '3D000' && !credentialsOnly) return {state:'missing'};
    if (['28P01','28000'].includes(error.code)) return {state:'authentication_failed', error:'PostgreSQL rejected the username or password. Check the PostgreSQL credentials using Ctrl+D.'};
    return {state:'unavailable', error:'Cannot verify the database. Check the PostgreSQL service, host, port, and connection settings. Use Ctrl+D to check the connection.'};
  } finally {
    if (client) await client.end().catch(() => {});
  }
}

module.exports = {checkDatabase};
