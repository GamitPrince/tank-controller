// The two CloudFront functions, run in Node. CloudFront itself is not part of this test.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

function run(file, event) {
  const code = readFileSync(new URL(file, import.meta.url), 'utf8');
  return vm.runInNewContext(`${code}\nJSON.stringify(handler(${JSON.stringify(event)}))`);
}

const uriAfter = (uri) => JSON.parse(run('page.js', { request: { uri } })).uri;

test('addresses inside the app get the start page', () => {
  for (const uri of ['/', '/alarms', '/alarms/', '/tanks/7']) {
    assert.equal(uriAfter(uri), '/index.html');
  }
});

test('files keep their address, also those that may be missing', () => {
  for (const uri of ['/index.html', '/config.json', '/assets/index-5M9y9EcW.css']) {
    assert.equal(uriAfter(uri), uri);
  }
});

test('without a web API the answer is a 503 that nobody keeps', () => {
  const answer = JSON.parse(run('switched_off.js', { request: { uri: '/v1/x' } }));
  assert.equal(answer.statusCode, 503);
  assert.equal(answer.headers['cache-control'].value, 'no-store');
  assert.equal(answer.headers['content-type'].value, 'application/json');
  assert.equal(typeof JSON.parse(answer.body).detail, 'string');
});
