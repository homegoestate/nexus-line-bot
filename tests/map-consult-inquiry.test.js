const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { DEFAULT_ACCOUNT, SERVICE_ACCOUNTS } = require('../lib/service-accounts');
const { readMapInquiry } = require('../lib/map-consult-inquiry');
const destination = SERVICE_ACCOUNTS[DEFAULT_ACCOUNT].destination;
const rid = 'aaaaaaaa-bbbb-4ccc-8ddd-000000000001';
const door = 'door-0123456789abcdef';
const makeText = (kind = 'door', id = rid, title = '【台南房產地圖諮詢】') => {
  const p = new URLSearchParams({ kind, door, rid: id });
  if (kind !== 'door') { p.set('a', 'ABC123456789'); p.set('b', 'DEF123456789'); }
  return [title, '自由文字不入庫', 'HG-ID ' + id, 'HG-MAP/1 ' + p].join('\n');
};
const event = text => ({ type: 'message', mode: 'active', timestamp: Date.UTC(2026, 10, 29, 8),
  source: { type: 'user', userId: 'private-offline-user' }, message: { type: 'text', text } });
const read = ev => readMapInquiry(ev, destination, DEFAULT_ACCOUNT);

test('two real inquiry forms, four source kinds, only anonymous map fields', () => {
  for (const title of ['【台南房產地圖諮詢】', '【宏國地政｜易丞地政｜付費諮詢申請】']) {
    for (const kind of ['door', 'adjacent', 'unit', 'repeat']) {
      assert.deepEqual(read(event(makeText(kind, rid, title).replaceAll('\n','\r\n'))),
        { kind, door_id:door, request_id:rid, received_at:'2026-11-29T08:00:00.000Z',
          sale_a:kind === 'door' ? null : 'ABC123456789', sale_b:kind === 'door' ? null : 'DEF123456789' });
    }
  }
});

test('incomplete, ambiguous, shared-chat and unrelated messages do not count', () => {
  const message = makeText();
  for (const bad of [message.replace('【台南房產地圖諮詢】', '預約完成'), message.replace(door, '私人地址'),
    message.replace('HG-ID ' + rid, 'HG-ID invalid'), message + '&a=ABC123456789',
    message + '&door=' + door, message + '\nHG-MAP/1 x', message.replace(rid,'mistyped'),
    makeText('repeat').replace('DEF123456789','ABC123456789'), makeText('other'),
    makeText('unit').replace('&a=ABC123456789','')]) assert.equal(read(event(bad)),null);
  for (const change of [{ mode:'standby' }, {source:{type:'room'}}, {source:{type:'group'}},
    {timestamp:null}, {timestamp:1e18}, {type:'postback'}]) assert.equal(read({...event(message),...change}),null);
  assert.equal(readMapInquiry(event(message),'other',DEFAULT_ACCOUNT),null);
  assert.equal(readMapInquiry(event(message),destination,'528scwxf'),null);
});

test('signed HTTP receipt commits before acknowledgement, retries safely, no LINE send', async t => {
  Object.assign(process.env, { CHANNEL_ACCESS_TOKEN:'offline-token', CHANNEL_SECRET:'offline-secret',
    SUPABASE_URL:'https://storage.invalid', SUPABASE_KEY:'offline-key', HG_MAP_INQUIRY_INTAKE_TOKEN:'offline-capability' });
  const nativeFetch = global.fetch;
  let fail = false;
  const rows = new Map();
  let writes = 0;
  global.fetch = async (url, options) => {
    if (String(url) !== 'https://storage.invalid/rest/v1/rpc/hg_record_map_inquiry_v1') {
      assert.match(String(url),/^http:\/\/127\.0\.0\.1:/);
      return nativeFetch(url,options);
    }
    assert.equal(options.headers['x-hg-map-intake'],'offline-capability');
    const row = JSON.parse(options.body).p_record;
    if (fail) return new Response(null,{status:503});
    if (row) {
      writes++;
      if (!rows.has(row.request_id)) rows.set(row.request_id,row);
    }
    return new Response(null,{status:204});
  };
  t.after(()=>{global.fetch=nativeFetch;});
  const server = require('../api/index').listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>server.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/api';
  async function post(ev, secret = 'offline-secret') {
    const body = JSON.stringify({destination,events:[ev]});
    const signature = crypto.createHmac('sha256',secret).update(body).digest('base64');
    return nativeFetch(url,{method:'POST',body,headers:{'Content-Type':'application/json','X-Line-Signature':signature}});
  }
  const ev=event(makeText());
  assert.notEqual((await post(ev, 'bad-offline-signature')).status,200);
  assert.equal(writes,0);
  fail=true;
  assert.equal((await post(ev)).status,503);
  assert.equal(rows.size,0);
  fail=false;
  assert.deepEqual(await (await nativeFetch(url+'?map=inquiry-readiness')).json(),{version:1,ready:true});
  assert.equal(rows.size,0);
  assert.equal((await post(ev)).status,200);
  assert.equal((await post({...ev,deliveryContext:{isRedelivery:true}})).status,200);
  assert.equal((await post(event(makeText('repeat',rid,'【宏國地政｜易丞地政｜付費諮詢申請】')))).status,200);
  assert.equal(rows.size,1);
  assert.equal(rows.get(rid).kind,'door');
  const other='aaaaaaaa-bbbb-4ccc-8ddd-000000000002';
  assert.equal((await post(event(makeText('adjacent',other).replace(door,'raw-ffffffffffffffff')))).status,200);
  assert.equal(rows.size,2);
  assert.equal(rows.get(other).door_id,'raw-ffffffffffffffff');
  const count=writes;
  assert.equal((await post({...ev,source:{type:'group'}})).status,200);
  assert.equal(writes,count);
});
