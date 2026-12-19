const test=require('node:test');
const assert=require('node:assert/strict');
const {createHmac}=require('node:crypto');
const {route,validate,hash,keywords}=require('../lib/helper-engine');
const cfg=require('../lib/helper-604.json');
const {getPilotReply,PILOT_DESTINATION}=require('../lib/pilot-dispatch');
const {SERVICE_ACCOUNTS}=require('../lib/service-accounts');
const event=(s,source='user')=>({source:{type:source},mode:'active',replyToken:'local-probe',
  ...(s.startsWith('hghelp:')?{type:'postback',postback:{data:s}}:{type:'message',message:{type:'text',text:s}})});
const ask=s=>route(event('小幫手 '+s),cfg);
const actions=x=>!x||typeof x!=='object'?[]:[...(x.action?[x.action]:[]),...Object.values(x).flatMap(actions)];
test('private helper is opt-in per service account, bare keywords unchanged',async()=>{
  for(const key of ['528scwxf','375umdzq']){
    process.env[SERVICE_ACCOUNTS[key].enabledEnv]='true';
    for(const s of ['小幫手','地政小幫手','小幫手 交屋','hghelp:v1:home'])
      assert.equal((await getPilotReply(event(s),SERVICE_ACCOUNTS[key].destination,{account:key}))?.route,
        cfg.enabled?(s==='小幫手 交屋'?'helper:topics':'helper:home'):undefined);
  }
  for(const source of ['room','group'])for(const s of ['小幫手','hghelp:v1:home'])
    assert.equal(await getPilotReply(event(s,source),PILOT_DESTINATION),null);
  for(const k of [...keywords,'小幫手你好','我要買房','【需求諮詢】我想請同仁協助。','hghelp:v1:unknown'])
    assert.equal(await getPilotReply(event(k),PILOT_DESTINATION),null,k);
  assert.equal(await getPilotReply(event('小幫手'),'bad'),null);
  assert.equal(await getPilotReply({...event('小幫手'),mode:'standby'},PILOT_DESTINATION),null);
  assert.equal(route(event('小幫手'),{...cfg,enabled:false}),null);
  assert.equal(route(event('hghelp:v1:home'),{...cfg,enabled:false}),null);
});
test('menu paging reaches each enabled item, every CTA has a bounded target',()=>{
  validate(cfg);
  if(!cfg.enabled)return;
  const queue=['地政小幫手'],visited=new Set();
  for(const s of queue){
    if(visited.has(s))continue;
    visited.add(s);
    const reply=route(event(s),cfg);
    assert.ok(reply,s);assert.equal(reply.messages.length,1);
    const m=reply.messages[0];
    if(s.startsWith('hghelp:v1:v:')){
      assert.equal(m.type,'text');assert.equal(reply.route,'helper:feedback');
      assert.ok(m.quickReply.items.some(item=>item.action.data==='hghelp:v1:ask'));
      continue;
    }
    assert.equal(m.type,'flex');
    assert.ok(Buffer.byteLength(JSON.stringify(m.contents))<=30000);
    assert.ok(m.altText.length<=400);
    for(const a of actions(m)){
      assert.ok(a.label.length<=40);
      if(a.type==='message'){
        assert.ok(keywords.includes(a.text)||a.text.startsWith('【需求諮詢】'));continue;
      }
      assert.equal(a.type,'postback');assert.ok(a.data.length<=300);
      if(a.data.startsWith('hghelp:'))queue.push(a.data);
      else assert.ok(['hgchat:v2:home','hgchat:v2:closing','hgpilot:v1:owner'].includes(a.data));
    }
  }
  for(const q of cfg.items){
    assert.equal(visited.has('hghelp:v1:q:'+q.id),q.enabled,q.id);
    if(q.enabled){
      const res=route(event('hghelp:v1:q:'+q.id),cfg);
      assert.equal(res.matched,q.title);
      assert.ok(res.messages[0].contents.body.contents.some(x=>x.text===q.answer));
      assert.deepEqual(actions(res).filter(a=>a.type==='message').map(a=>a.text),q.keyword?[q.keyword]:[]);
    }
  }
});
test('clarification, privacy, high-stakes and handoffs never echo user data',()=>{
  if(!cfg.enabled)return;
  for(const [q,kind] of [['我的身分證 A123456789','privacy'],['貸款能貸幾成','review'],['案件查詢','private'],
    ['可以查一下案件嗎','private'],['查進度','private'],['有沒有詐騙','human'],['想找真人','human'],['新屋主登錄','owner']]){
    const reply=ask(q);
    assert.equal(reply.route,'helper:'+kind);
    assert.ok(!JSON.stringify(reply).includes('A123456789'));
  }
  if(['買房','賣房'].every(x=>cfg.items.some(q=>q.enabled&&q.category===x)))
    assert.equal(ask('我想買房和賣房').route,'helper:clarify');
  assert.equal(route(event('hghelp:v1:q:no-longer-current'),cfg).route,'helper:retired');
  const fake=structuredClone(cfg);fake.items[0].keyword='untrusted text';assert.throws(()=>validate(fake));
  const dupe=structuredClone(cfg);dupe.items[0].enabled=true;dupe.items.push({...dupe.items[0],id:'duplicate-id-test'});assert.throws(()=>validate(dupe));
});
test('signed webhook sends a single helper reply only after validation, status probes send none',async t=>{
  Object.assign(process.env,{CHANNEL_SECRET:'dummy-secret',CHANNEL_ACCESS_TOKEN:'dummy-access',SUPABASE_URL:'https://example.supabase.co',SUPABASE_KEY:'dummy-key'});
  const sent=[];
  t.mock.method(require('@line/bot-sdk').Client.prototype,'replyMessage',async (token,messages)=>{sent.push(messages);return {};});
  const server=require('../api/index').listen(0,'127.0.0.1');
  t.after(()=>server.close());await new Promise(resolve=>server.once('listening',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/api';
  for(const id of Object.keys(SERVICE_ACCOUNTS)){
    const h=await (await fetch(url+'?pilot=version&account='+id)).json();
    assert.equal(h.helper.schema,2);
    assert.equal(h.helper.revision,hash(cfg));assert.equal(h.helper.ready,cfg.enabled);
  }
  const body=JSON.stringify({destination:PILOT_DESTINATION,events:[event('地政小幫手')]});
  const post=secret=>fetch(url,{method:'POST',body,headers:{'content-type':'application/json','x-line-signature':createHmac('sha256',secret).update(body).digest('base64')}});
  assert.notEqual((await post('bad')).status,200);
  assert.equal(sent.length,0);assert.equal((await post('dummy-secret')).status,200);
  await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(sent.length,cfg.enabled?1:0);if(cfg.enabled)assert.equal(sent[0][0].type,'flex');
});
