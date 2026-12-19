'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {getPilotReply,PILOT_DESTINATION:dest}=require('../lib/pilot-dispatch');
const {route,validate}=require('../lib/helper-engine');
const c=require('../lib/helper-604.json');
const {metric,record}=require('../lib/faq-insights');
const event=(text,id='offline-001')=>({mode:'active',type:'message',source:{type:'user',userId:'never-retain-user'},
  message:{type:'text',text},webhookEventId:id,replyToken:'never-retain-token'});
const post=(data,id)=>({...event('',id),type:'postback',postback:{data}});
const vote=(reply,index)=>reply.messages[0].contents.body.contents.at(-1).contents[index].action.data;
test('feedback is per rendered card; retries and opposing votes produce the same receipt',async()=>{
  if(!c.enabled)return;
  const first=c.items.find(q=>q.enabled);
  const card=await getPilotReply(post('hghelp:v1:q:'+first.id,'card-1'),dest);
  const yes=vote(card,0),no=vote(card,1);
  assert.ok(yes.length<=80&&no.length<=80);
  assert.notEqual(yes,no);
  const follow=async(data,id)=>{
    const e=post(data,id),reply=await getPilotReply(e,dest);
    return {reply,data:metric(e,dest,reply)};
  };
  const a=await follow(yes,'click1'),b=await follow(no,'click2');
  assert.equal(a.data.kind,'yes');assert.equal(b.data.kind,'no');assert.equal(a.data.topic,first.id);
  assert.equal(a.data.receipt,b.data.receipt);
  assert.equal(a.data.receipt,(await follow(yes,'click3')).data.receipt);
  assert.match(b.reply.messages[0].text,/請同仁協助/);
  assert.deepEqual(Object.keys(a.data).sort(),['kind','receipt','topic']);
  assert.doesNotMatch(JSON.stringify([a,b]),/never-retain|card-1|click[12]/);
  const other=await getPilotReply(post('hghelp:v1:q:'+first.id,'card-2'),dest);
  assert.notEqual((await follow(vote(other,1),'click4')).data.receipt,a.data.receipt);
  assert.equal(await getPilotReply(post(yes.replace(':y:',':n:'),'click5'),dest),null);
  for(const type of ['group','room']){
    const e={...post(yes,'click6'),source:{type}};
    assert.equal(await getPilotReply(e,dest),null);
    assert.equal(metric(e,dest,a.reply),null);
  }
});
test('miss vs clarification; no raw input, personal chats, unrelated accounts or high-risk requests',()=>{
  const q=event('請問共有土地如何分割？');
  const m=metric(q,dest,null);
  assert.equal(m.question,'共有土地如何分割？');assert.equal(m.kind,'miss');
  assert.doesNotMatch(JSON.stringify(m),/請問|never-retain|offline-001/);
  assert.equal(metric(q,dest,{route:'helper:clarify'}).kind,'clarify');
  assert.equal(metric(q,dest,{route:'helper:unknown'}).kind,'miss');
  for(const route of ['helper:private','helper:review','helper:privacy','helper:answer','helper:topics','native:home','helper:human'])
    assert.equal(metric(q,dest,{route}),null);
  for(const s of ['交屋','收到謝謝','請問我的申請進度','王先生的共有土地可以分割嗎？','聯絡我0912345678','請問土地台南市地址','【需求諮詢】共有土地如何分割？','對保要帶什麼','我想找真人'])
    assert.equal(metric(event(s),dest,null),null);
  assert.equal(metric(q,dest,null,{...c,enabled:false}),null);
  assert.equal(metric(q,'wrong',null),null);
  for(const type of ['group','room'])assert.equal(metric({...q,source:{type}},dest,null),null);
  for(const key of ['528scwxf','375umdzq']){
    const a=require('../lib/service-accounts').SERVICE_ACCOUNTS[key];
    const old=process.env[a.enabledEnv];
    try {
      process.env[a.enabledEnv]='false';assert.equal(metric(q,a.destination,null),null);
      process.env[a.enabledEnv]='true';
      const own=metric(q,a.destination,null);
      assert.equal(own.account,a.account);
      assert.notEqual(own.receipt,m.receipt);
      assert.equal(own.question,m.question);
    }finally{if(old===undefined)delete process.env[a.enabledEnv];else process.env[a.enabledEnv]=old;}
  }
  assert.equal(metric({...q,mode:'standby'},dest,null),null);
});
test('a normalized question added to the editor can answer the original request',()=>{
  const e=event('您好，農業用地可以申請分割嗎？');
  const q=metric(e,dest,null);
  const draft=validate({schema:1,enabled:true,items:[{id:'demo',enabled:true,category:'其他服務',keyword:'',
    title:'新建模板示範',questions:[q.question],answer:'這是測試內容。'}]});
  assert.equal(route(e,draft).matched,'新建模板示範');
});
test('stats writer only posts an allowed payload and never silently reports successful delivery on error',async t=>{
  const env={SUPABASE_KEY:'not-real',HG_FAQ604_WRITE:'not-real',SUPABASE_URL:'https://jteigfphgrspvrmkjaiz.supabase.co'};
  const data=metric(event('請問共有土地如何分割？'),dest,null);
  let status=200;
  const mock=t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(url.pathname,'/rest/v1/rpc/hg_faq604_record_v1');
    assert.deepEqual(JSON.parse(opts.body),{data});
    return new Response('true',{status});
  });
  assert.equal(await record(data,env),true);
  status=403;await assert.rejects(record(data,env));
  await assert.rejects(record(data,{...env,SUPABASE_URL:'https://example.org'}));
  assert.equal(mock.mock.callCount(),2);
});
