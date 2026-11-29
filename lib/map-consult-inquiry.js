const { DEFAULT_ACCOUNT, SERVICE_ACCOUNTS } = require('./service-accounts');

const titles = new Set(['【台南房產地圖諮詢】', '【宏國地政｜易丞地政｜付費諮詢申請】']);
const doorPattern = /^(?:door|cmp|raw)-[0-9a-f]{16}$/;
const salePattern = /^[A-Z0-9]{12,36}$/;
const requestPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const pairKinds = new Set(['adjacent', 'repeat', 'unit']);

function readMapInquiry(event, destination, account) {
  if (account !== DEFAULT_ACCOUNT || destination !== SERVICE_ACCOUNTS[DEFAULT_ACCOUNT].destination ||
      event?.type !== 'message' || event.mode !== 'active' || event.source?.type !== 'user' ||
      event.message?.type !== 'text' || typeof event.message.text !== 'string' ||
      !Number.isSafeInteger(event.timestamp) || event.timestamp <= 0) return null;
  const received = new Date(event.timestamp);
  if (!Number.isFinite(received.getTime())) return null;
  const lines = event.message.text.split(/\r?\n/);
  if (!titles.has(lines[0])) return null;
  const markers = lines.filter(line => line.startsWith('HG-MAP/1 '));
  if (markers.length !== 1 || markers[0].length > 350) return null;
  const params = new URLSearchParams(markers[0].slice('HG-MAP/1 '.length));
  const kind = params.get('kind');
  const door = params.get('door');
  const rid = params.get('rid');
  if (!doorPattern.test(door || '') || !requestPattern.test(rid || '')) return null;
  const staffIds = lines.filter(line => line.startsWith('HG-ID '));
  if (staffIds.length > 1 || (staffIds.length && staffIds[0] !== 'HG-ID ' + rid)) return null;
  const expected = kind === 'door' ? ['kind', 'door', 'rid'] : ['kind', 'door', 'a', 'b', 'rid'];
  if ((kind !== 'door' && !pairKinds.has(kind)) || [...params].length !== expected.length ||
      expected.some(key => params.getAll(key).length !== 1)) return null;
  const a = params.get('a');
  const b = params.get('b');
  if (kind !== 'door' && (!salePattern.test(a || '') || !salePattern.test(b || '') || a === b)) return null;
  return { request_id: rid, door_id: door, kind, sale_a: a, sale_b: b, received_at: received.toISOString() };
}

// The public web never receives the insert-only credential or calls this operation.
// A null record checks the credential and table path without creating a request.
async function persistMapInquiry(record, env = process.env) {
  const token = env.HG_MAP_INQUIRY_INTAKE_TOKEN;
  if (!token || !env.SUPABASE_URL || !env.SUPABASE_KEY) throw new Error('Map inquiry storage unavailable');
  const url = new URL('/rest/v1/rpc/hg_record_map_inquiry_v1', env.SUPABASE_URL);
  const response = await fetch(url, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_KEY, Authorization: 'Bearer ' + env.SUPABASE_KEY,
      'Content-Type': 'application/json', 'x-hg-map-intake': token },
    body: JSON.stringify({ p_record: record }),
    signal: AbortSignal.timeout(4500),
    redirect: 'error',
  });
  if (!response.ok) throw new Error('Map inquiry storage unavailable');
}

module.exports = { readMapInquiry, persistMapInquiry };
