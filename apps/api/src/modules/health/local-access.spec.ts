import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { isAllowedOrigin, isLocalHost, localAccessMiddleware } from '../../common/http/local-access';

test('local access accepts known web origins and rejects untrusted sites and DNS rebinding hosts', () => {
  assert.equal(isAllowedOrigin('http://localhost:5173'), true);
  assert.equal(isAllowedOrigin('http://127.0.0.1:5173'), true);
  assert.equal(isAllowedOrigin('https://untrusted.example'), false);
  assert.equal(isAllowedOrigin('null'), false);
  assert.equal(isLocalHost('localhost:3000'), true);
  assert.equal(isLocalHost('[::1]:3000'), true);
  assert.equal(isLocalHost('untrusted.example:3000'), false);
  assert.equal(isLocalHost('localhost.untrusted.example'), false);
});

test('untrusted origin is rejected before the route runs', () => {
  let called = false;
  let status = 0;
  localAccessMiddleware({ headers: { host: 'localhost:3000', origin: 'https://untrusted.example' } }, {
    status: (value) => { status = value; return { json: () => undefined }; },
  }, () => { called = true; });
  assert.equal(status, 403);
  assert.equal(called, false);
});
