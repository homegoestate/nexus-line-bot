'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const oa=require('../lib/oa604-routing');
const cfg=require('../lib/helper-604.json');
const {route,validate,hash}=require('../lib/helper-engine');
const {SERVICE_ACCOUNTS}=require('../lib/service-accounts');
const {getPilotReply,PILOT_DESTINATION}=require('../lib/pilot-dispatch');
const event=text=>({source:{type:'user'},type:'message',mode:'active',replyToken:'offline',message:{type:'text',text}});
const direct=text=>getPilotReply(event(text),PILOT_DESTINATION);

test('normal questions return exactly one saved answer and no arbitrary text',async()=>{
  if(!cfg.enabled||hash(cfg)!=='1c9811a86fa1822e')return;
  const samples=[
    ['交屋要帶什麼？','handover-check'],['交屋的時候要帶什麼？','handover-check'],
    ['你好，請問交屋要準備哪些資料？謝謝','handover-check'],['我想詢問交屋要帶什麼','handover-check'],
    ['請問去銀行對保要帶什麼？','loan-sign'],['想請問代書費怎麼算？','service-quote'],
    ['請問公司電話','office-route'],['地政士怎麼收費？','service-quote'],
    ['買房除了頭期款還要付哪些費用？','buy-cost'],['我想知道如何辦理房貸塗銷','loan-cancellation'],
    ['過戶需要什麼資料','transfer-docs'],['辦繼承需要帶哪些資料呢','inheritance-docs'],
    ['請問房貸要準備什麼資料？','loan-prep'],
  ];
  for(const [text,id] of samples){
    const res=await direct(text),q=cfg.items.find(i=>i.id===id);
    assert.equal(res?.matched,q.title,text);
    assert.equal(res.messages.length,1);
    assert.ok(res.messages[0].contents.body.contents.some(node=>node.text===q.answer));
  }
  assert.equal((await direct('我想買房和賣房')).route,'helper:clarify');
  assert.equal((await direct('小幫手 交屋要帶什麼')).route,'helper:answer');
  assert.equal((await direct('房貸能貸幾成？')).route,'helper:review');
  for(const q of cfg.items){
    if(q.keyword)assert.ok(oa.nativeKeyword(q.keyword));
    for(const s of [q.title,...q.questions]){
      const res=await direct(s);
      if(oa.nativeKeyword(s))assert.equal(res,null,s);
      else assert.equal(res?.matched,q.title,s);
    }
  }
});
test('preserve OA keywords, individual arrangements, legacy guide and lookup commands',async()=>{
  assert.equal(oa.count,255);
  for(const s of ['交屋','估價','估價文件','買房','對保要帶什麼','寬限期','預約稅務諮詢',' 買 房 ']){
    assert.equal(oa.nativeKeyword(s),true,s);assert.equal(await direct(s),null,s);
  }
  for(const s of ['收到，謝謝！','這樣就好','請問明天交屋幾點？','約在哪裡對保？','請問貸款下來了嗎？',
    '請問我的過戶進度？','我已經辦完了，謝謝','交屋文件有收到嗎？','我會帶權狀去簽約',
    '【需求諮詢】交屋要帶什麼？','請問買房可以打給我嗎','估價 北門路','租屋 台南','💰試算',
    '想請問我的身分證 A123456789 可以交屋嗎','請問交屋要帶什麼？\n我明天再去','請問明天可以過去簽約嗎？']){
    assert.equal(await direct(s),null,s);
  }
  for(const s of ['服務導覽','備件清單','宏國服務體驗'])assert.equal(route(event(s),cfg),null);
});
test('private account and switch rules also apply to direct questions',async()=>{
  const e=event('交屋要帶什麼？');
  for(const key of ['528scwxf','375umdzq']){
    const a=SERVICE_ACCOUNTS[key];process.env[a.enabledEnv]='true';
    assert.equal((await getPilotReply(e,a.destination,{account:key}))?.route,cfg.enabled?'helper:answer':undefined);
    for (const type of ['group','room'])assert.equal(await getPilotReply({...e,source:{type}},a.destination,{account:key}),null);
  }
  for(const type of ['group','room'])assert.equal(await getPilotReply({...e,source:{type}},PILOT_DESTINATION),null);
  assert.equal(await getPilotReply(e,'wrong-destination'),null);
  assert.equal(await getPilotReply({...e,mode:'standby'},PILOT_DESTINATION),null);
  assert.equal(route(e,{...cfg,enabled:false}),null);
});
test('editable custom phrases work independently of the original subject list; optional reserved words win',()=>{
  const local={schema:1,enabled:true,items:[{category:'其他服務',id:'custom',title:'週末開放參觀嗎',questions:['週末參觀','週末可以參觀嗎'],keyword:'',answer:'請先預約。',enabled:true}]};
  const e=event('週末可以參觀嗎');
  assert.equal(route(e,validate(local)).route,'helper:answer');
  assert.equal(route(event('請問週末可以參觀嗎？'),local).route,'helper:answer');
  local.reserved=['週末可以參觀嗎'];
  assert.equal(route(e,validate(local)),null);
  assert.equal(route(event('小幫手 週末可以參觀嗎'),local).route,'helper:answer');
  assert.throws(()=>validate({...local,reserved:'x'}));
  assert.throws(()=>validate({...local,reserved:['a\nb']}));
});
