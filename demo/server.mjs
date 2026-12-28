// A butcher shop with two API endpoints and one page. No framework, no database.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const page = readFileSync(new URL('./public/index.html', import.meta.url));

/** @type {Record<string, unknown>} */
const api = {
  '/api/cuts': [
    { name: 'Ribeye', pricePerLb: 24.5 },
    { name: 'Short Ribs', pricePerLb: 11.25 },
    { name: 'Brisket', pricePerLb: 9 },
  ],
  '/api/cart': {
    items: [
      { name: 'Ribeye', lbs: 2, price: 49 },
      { name: 'Brisket', lbs: 5, price: 45 },
    ],
    total: 94,
  },
};

createServer((request, response) => {
  const data = api[request.url ?? ''];
  response.setHeader('content-type', data ? 'application/json' : 'text/html; charset=utf-8');
  response.end(data ? JSON.stringify(data) : page);
}).listen(4173, () => console.log('Butcher shop: http://localhost:4173'));
