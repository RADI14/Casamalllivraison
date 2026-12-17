import type { DatabaseSync } from 'node:sqlite';
import type { AtlasStock } from '../app/atlas-stock';

type StockAlert = {
  id: number;
  name: string;
  previous: number;
  available: number;
  attempts: number;
};

export function recordStockSnapshot(db: DatabaseSync, scope: string, stocks: AtlasStock[], observedAt: number) {
  if (!stocks.length) return;
  db.prepare(`
    INSERT INTO atlas_stock_snapshots (scope, stock_id, name, available, observed_at)
    SELECT ?, json_extract(value, '$.stockId'), json_extract(value, '$.name'),
      json_extract(value, '$.available'), ?
    FROM json_each(?) WHERE true
    ON CONFLICT (scope, stock_id) DO UPDATE SET
      name = excluded.name, available = excluded.available, observed_at = excluded.observed_at
    WHERE excluded.observed_at > atlas_stock_snapshots.observed_at
  `).run(scope, observedAt, JSON.stringify(stocks));
}

export function stockAlertParameters(alert: Pick<StockAlert, 'name' | 'previous' | 'available'>) {
  const status = alert.available === 0 ? 'Rupture de stock'
    : alert.available <= 5 ? 'Stock faible'
    : alert.available > alert.previous ? 'Stock en hausse' : 'Stock en baisse';
  return [alert.name.replace(/\s+/g, ' ').trim(), String(alert.previous), String(alert.available), status]
    .map(text => ({ type: 'text', text }));
}

export function stockWhatsAppConfig(env = process.env) {
  const {
    STOCK_WHATSAPP_TOKEN: token, STOCK_WHATSAPP_PHONE_ID: phoneId,
    STOCK_WHATSAPP_RECIPIENT: recipient, STOCK_WHATSAPP_TEMPLATE: template,
    STOCK_WHATSAPP_LANGUAGE: language = 'fr', STOCK_WHATSAPP_GRAPH_VERSION: version = 'v27.0',
  } = env;
  if (!token || !phoneId || !recipient || !template) return null;
  if (!/^\d+$/.test(phoneId) || !/^\+?[1-9]\d{6,14}$/.test(recipient)
      || !/^v\d+\.\d+$/.test(version)) return null;
  return { token, phoneId, recipient, template, language, version };
}

export async function sendStockAlerts(
  db: DatabaseSync, scope: string, config: NonNullable<ReturnType<typeof stockWhatsAppConfig>>,
  sendRequest = fetch,
) {
  const { token, phoneId, recipient, template, language, version } = config;
  const now = Date.now();
  // Claim a batch atomically. Deliver each product's changes in observation order.
  const results = db.prepare(`
    UPDATE atlas_stock_alerts SET retry_at = ?, attempts = attempts + 1
    WHERE id IN (
      SELECT current.id FROM atlas_stock_alerts current
      WHERE current.scope = ? AND current.retry_at <= ? AND NOT EXISTS (
        SELECT 1 FROM atlas_stock_alerts older
        WHERE older.scope = current.scope AND older.stock_id = current.stock_id AND older.id < current.id
      )
      ORDER BY current.id LIMIT 20
    )
    RETURNING id, name, previous, available, attempts
  `).all(now + 120_000, scope, now) as StockAlert[];

  const send = async (alert: StockAlert) => {
    try {
      const response = await sendRequest(`https://graph.facebook.com/${version}/${phoneId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: recipient.replace(/^\+/, ''),
          type: 'template',
          template: {
            name: template,
            language: { code: language },
            components: [{ type: 'body', parameters: stockAlertParameters(alert) }],
          },
        }),
      });
      if (!response.ok) throw Error(`WhatsApp API returned HTTP ${response.status}`);
    } catch (error) {
      console.error('Stock alert send failed', alert.id, error instanceof Error ? error.message : 'Unknown error');
      const delay = Math.min(60 * 60_000, 60_000 * 2 ** Math.min(alert.attempts, 6));
      db.prepare('UPDATE atlas_stock_alerts SET retry_at = ? WHERE id = ? AND attempts = ?')
        .run(Date.now() + delay, alert.id, alert.attempts);
      return;
    }
    db.prepare('DELETE FROM atlas_stock_alerts WHERE id = ? AND attempts = ?')
      .run(alert.id, alert.attempts);
  };

  for (let offset = 0; offset < results.length; offset += 5) {
    await Promise.all(results.slice(offset, offset + 5).map(send));
  }
}
