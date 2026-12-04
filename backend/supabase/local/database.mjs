import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

export function localDatabase(connection) {
  const db = new URL(connection);
  assert.ok(['127.0.0.1', 'localhost'].includes(db.hostname) && db.port === '45432' &&
    db.pathname === '/postgres' && ['postgresql:', 'postgres:'].includes(db.protocol), 'Use the Mirona Local database.');
  const postgres = process.env.MIRONA_PSQL ?? (process.platform === 'win32' ?
    'C:/Program Files/PostgreSQL/17/bin/psql.exe' : 'psql');

  function sql(args, input) {
    const result = spawnSync(postgres, ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', db.hostname, '-p', db.port,
      '-U', decodeURIComponent(db.username), '-d', 'postgres', ...args],
      { input, encoding: 'utf8', env: { ...process.env, PGPASSWORD: decodeURIComponent(db.password) } });
    assert.ok(result.status === 0, 'Local PostgreSQL check failed. ' + (result.stderr ?? result.error?.code ?? ''));
    return result.stdout.trim();
  }

  assert.equal(sql(['-c', 'select name from mirona_v2.environment where singleton']), 'local', 'Missing database marker.');
  return sql;
}
