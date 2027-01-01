// Runs in CloudFront for /v1 while there is no web API (S-208). It answers by itself, so the
// request goes nowhere. The dashboard shows a 503 as "The server is not available".
function handler() {
  return {
    statusCode: 503,
    statusDescription: 'Service Unavailable',
    headers: {
      'content-type': { value: 'application/json' },
      'cache-control': { value: 'no-store' },
    },
    body: '{"detail":"The server is switched off"}',
  };
}
