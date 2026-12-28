// Answers every /api/ request with the same body, and anything else with a blank page.
import { createServer } from 'node:http';

createServer((request, response) => {
  const isApi = (request.url ?? '').startsWith('/api/');
  response.setHeader('content-type', isApi ? 'application/json' : 'text/html');
  response.end(isApi ? '{"value":"real"}' : '<!doctype html><title>blank</title>');
}).listen(4174);
