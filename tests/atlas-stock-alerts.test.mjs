import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordStockSnapshot, sendStockAlerts, stockWhatsAppConfig } from '../server/atlas-stock-alerts.ts';

test('Atlas stock changes enqueue once, survive retry, and preserve product order', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(readFileSync(new URL('../drizzle/0033_stock_alerts.sql', import.meta.url), 'utf8'));
  const stock = available => [{ stockId: 'A', name: 'قواعد الغسالة', available }];
  recordStockSnapshot(db, 'store', stock(8), 10);
  recordStockSnapshot(db, 'store', stock(8), 11);
  recordStockSnapshot(db, 'store', [], 12);
  recordStockSnapshot(db, 'store', stock(5), 13);
  recordStockSnapshot(db, 'store', stock(2), 12);
  recordStockSnapshot(db, 'store', stock(0), 14);
  recordStockSnapshot(db, 'store', stock(12), 15);
  recordStockSnapshot(db, 'other', stock(100), 15);
  assert.equal(db.prepare('SELECT count(*) AS n FROM atlas_stock_alerts').get().n, 3);
  assert.equal(stockWhatsAppConfig({}), null);

  const config = stockWhatsAppConfig({
    STOCK_WHATSAPP_TOKEN: 'test', STOCK_WHATSAPP_PHONE_ID: '123',
    STOCK_WHATSAPP_RECIPIENT: '+212600000000', STOCK_WHATSAPP_TEMPLATE: 'stock_change',
  });
  const messages = [];
  const send = async (_url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.to, '212600000000');
    messages.push(body.template.components[0].parameters.map(param => param.text));
    return new Response(null, { status: 200 });
  };
  await sendStockAlerts(db, 'store', config, async () => new Response(null, { status: 429 }));
  await sendStockAlerts(db, 'store', config, send);
  assert.deepEqual(messages, []);
  db.exec('UPDATE atlas_stock_alerts SET retry_at = 0');
  await Promise.all([sendStockAlerts(db, 'store', config, send), sendStockAlerts(db, 'store', config, send)]);
  await sendStockAlerts(db, 'store', config, send);
  await sendStockAlerts(db, 'store', config, send);
  assert.deepEqual(messages, [
    ['قواعد الغسالة', '8', '5', 'Stock faible'],
    ['قواعد الغسالة', '5', '0', 'Rupture de stock'],
    ['قواعد الغسالة', '0', '12', 'Stock en hausse'],
  ]);
});
