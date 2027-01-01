// Runs in CloudFront for every address outside /v1 (S-208). The addresses inside the app, such
// as /alarms, are not files: they get the start page, and the app shows the right screen.
// A missing file stays an error, or a missing /config.json would look like a page.
function handler(event) {
  const request = event.request;
  const lastPart = request.uri.split('/').pop();
  if (!lastPart.includes('.')) {
    request.uri = '/index.html';
  }
  return request;
}
