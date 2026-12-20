'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {getPilotReply}=require('../lib/pilot-dispatch');
const {SERVICE_ACCOUNTS}=require('../lib/service-accounts');
const {validateRule,conflicts,seed,ids}=require('../lib/reply-rules');
const {route,probe}=require('../lib/reply-dispatch');
const {prefix,topics}=require('../lib/reply-content');
const event=(text,type='user')=>({source:{type},mode:'active',replyToken:'mock',...(text.startsWith(prefix)?{type:'postback',postback:{data:text}}:{type:'message',message:{type:'text',text}})});
const actions=x=>x&&typeof x==='object'?[...(x.action?[x.action]:[]),...Object.values(x).flatMap(actions)]:[];
test('account-specific exact replies: one reply and no cross-account or group calls',async t=>{
 for(const id of ids){
  const a=SERVICE_ACCOUNTS[id];
  if(a.enabledEnv){const prev=process.env[a.enabledEnv];process.env[a.enabledEnv]='true';t.after(()=>{if(prev===undefined)delete process.env[a.enabledEnv];else process.env[a.enabledEnv]=prev});}
  const ask=(text,kind='user',dest=a.destination)=>getPilotReply(event(text,kind),dest,{account:id});
  const rule=require('../lib/reply-rules.json').accounts[id].find(r=>r.id===seed.id&&r.enabled);
  if(!rule){assert.equal(await ask(prefix+'home'),null);continue;}
  const k=rule.keys[0];
  assert.equal(probe(id).spouse,true);
  const main=await ask(k);
  assert.equal(main.route,'rule:home');
  assert.equal(main.messages.length,1);
  assert.deepEqual(main,await ask(prefix+'home'));
  assert.equal(await ask(k,'user','other'),null);
  for(const kind of ['group','room'])for(const kw of [k,prefix+'tax'])assert.equal(await ask(kw,kind),null);
  for(const old of ['夫妻','夫妻贈與','夫妻移轉','二親等','二親等移轉','專人諮詢預約'])assert.equal(await ask(old),null);
  assert.equal((await ask('夫妻贈與要先了解哪些重點？')).route,'helper:answer');
  assert.equal(await ask(prefix+'unknown'),null);
  assert.equal(actions(main.messages).filter(a=>a.type==='postback').length,4);
  for(const topic of topics){
   const answer=await ask(prefix+topic.id);
   assert.equal(answer.messages.length,1);
   const links=actions(answer.messages);
   assert.deepEqual(links.filter(a=>a.type==='uri').map(a=>a.uri),topic.clip?[rule.links[topic.clip].url]:[]);
   assert.ok(links.some(l=>l.data===prefix+'home'));
   assert.ok(links.some(l=>l.type==='message'&&l.text==='專人諮詢預約'));
  }
 }
});
test('selected keywords: preserve native, shared FAQ, built-in, account isolation and opt out',()=>{
 const custom={...seed,id:'custom',keys:['春季活動'],links:[],title:'報名活動',text:'請洽同仁。'};
 const config={version:1,accounts:{'604gpqef':[custom],'528scwxf':[],'375umdzq':[{...custom,enabled:false}]}};
 assert.equal(route(event('春季活動'),'604gpqef',config).route,'rule:custom');
 for(const id of ids.slice(1))assert.equal(route(event('春季活動'),id,config),null);
 for(const k of ['歡迎圖卡','服務導覽','夫妻贈與','小幫手','夫妻贈與要先了解哪些重點？','春季活動']){
   assert.ok(conflicts({...custom,id:'other',keys:[k]},ids[0],[custom]).length>0);
 }
 assert.throws(()=>validateRule({...custom,keys:['TEST','ｔｅｓｔ']}));
 assert.throws(()=>validateRule({...custom,links:[{label:'測試',url:'https://not-approved.example/'}]}));
});
