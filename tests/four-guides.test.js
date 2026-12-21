'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const {getPilotReply}=require('../lib/pilot-dispatch');
const {SERVICE_ACCOUNTS}=require('../lib/service-accounts');
const {ids,validateRule,conflicts}=require('../lib/reply-rules');
const {guides,booking}=require('../lib/reply-content');
const {probe,route}=require('../lib/reply-dispatch');
const config=require('../lib/reply-rules.json');
const {nativeKeyword}=require('../lib/oa604-routing');
const actions=obj=>obj&&typeof obj==='object'?[...(obj.action?[obj.action]:[]),...Object.values(obj).flatMap(actions)]:[];
const event=(s,type='user')=>({source:{type},mode:'active',replyToken:'mock',
  ...(s.startsWith('hgrule:')?{type:'postback',postback:{data:s}}:{type:'message',message:{type:'text',text:s}})});
const names=['inherit','sale','gift','loan'];
for (const id of ids) test(id+' / four independent guides in direct chat',async t=>{
  const a=SERVICE_ACCOUNTS[id];
  if(a.enabledEnv){
    const old=process.env[a.enabledEnv];process.env[a.enabledEnv]='true';
    t.after(()=>{if(old===undefined)delete process.env[a.enabledEnv];else process.env[a.enabledEnv]=old;});
  }
  const go=(s,type='user',dest=a.destination)=>getPilotReply(event(s,type),dest,{account:id});
  const meta=probe(id);
  for(const k of ['繼承','買賣','贈與','房貸','繼承應備文件','買賣流程','贈與稅','貸款應備','貸款','夫妻贈與',booking]){
    assert.equal(nativeKeyword(k,undefined,id),true,k);
    assert.equal(await go(k),null,k);
  }
  for(const name of names){
    const which=name+'-guide';
    const g=guides[which], list=config.accounts[id], r=list.find(x=>x.id===which);
    const callback=g.prefix+'home';
    if(!r?.enabled){assert.equal(await go(callback),null);continue;}
    assert.equal(meta[name],true);
    assert.deepEqual(conflicts(r,id,list),[]);
    assert.throws(()=>validateRule({...r,links:r.links.slice(1)}));
    assert.throws(()=>validateRule({...r,links:r.links.map(x=>({...x,url:'https://example.gov.tw/test'}))}));
    const disabled=structuredClone(config);
    disabled.accounts[id].find(x=>x.id===which).enabled=false;
    assert.equal(route(event(callback),id,disabled),null);
    const home=await go(r.keys[0]);
    assert.equal(home.messages.length,1);
    assert.equal(home.messages[0].type,'flex');
    const file=readFileSync(path.join(__dirname,'../public/images',g.hero));
    assert.equal(file.readUInt16BE(0),0xffd8);
    assert.ok(home.messages[0].contents.hero.url.endsWith('/'+g.hero));
    assert.deepEqual(await go(callback),home);
    assert.equal(await go(g.prefix+'missing'),null);
    for(const key of r.keys){
      assert.deepEqual(await go(key),home);
      assert.equal(route(event(key),id,disabled),null);
      assert.equal(await go(key,'user','unknown'),null);
      assert.equal(route(event('不需要'+key),id),null);
      assert.equal(route(event(key+'\n'),id),null);
    }
    const pages=actions(home.messages).filter(x=>x.type==='postback');
    assert.equal(pages.length,4);
    assert.equal(new Set(pages.map(x=>x.data)).size,4);
    const urls=new Set(actions(home.messages).filter(x=>x.type==='uri').map(x=>x.uri));
    for(const k of [r.keys[0],callback,...pages.map(p=>p.data)]){
      for(const type of ['group','room'])assert.equal(await go(k,type),null);
    }
    for(const [i,pg] of pages.entries()){
      const info=g.topics[i];
      assert.equal(pg.data,g.prefix+info.id);
      const sub=await go(pg.data);
      assert.equal(sub.messages.length,1);
      assert.ok(sub.messages[0].altText.startsWith(info.title));
      const acts=actions(sub.messages);
      assert.deepEqual(acts.filter(x=>x.type==='postback').map(x=>x.data),[callback]);
      assert.ok(acts.some(x=>x.type==='message'&&x.text===booking));
      const links=acts.filter(x=>x.type==='uri').map(x=>x.uri);
      assert.deepEqual(links,info.clip==null?[]:[r.links[info.clip].url]);
      links.forEach(x=>urls.add(x));
    }
    assert.deepEqual(urls,new Set(r.links.map(x=>x.url)));
  }
});
test('distinct guide namespaces and disjoint family and spousal gift keywords',()=>{
 const all=Object.values(guides);
 assert.equal(new Set(all.map(x=>x.prefix)).size,all.length);
 for(const g of all)assert.ok(g.topics.every(t=>t.id!=='home'));
 for(const id of ids){
  const cfg=structuredClone(config);
  cfg.accounts[id]=cfg.accounts[id].filter(x=>x.id!=='gift-guide');
  assert.equal(route(event(guides['gift-guide'].prefix+'home'),id,cfg),null);
  assert.equal(route(event('贈與導覽'),id,cfg),null);
 }
});
