'use strict';
const crypto=require('node:crypto');
const {SERVICE_ACCOUNTS,isAccountEnabled}=require('./service-accounts');
const {nativeKeyword}=require('./oa604-routing');
const {safeQuestion}=require('./faq-safe-question');
const {rank}=require('./helper-engine');
const config=require('./helper-604.json');

function metric(event,destination,reply,cfg=config){
  const account=Object.values(SERVICE_ACCOUNTS).find(a=>a.destination===destination);
  if(!cfg.enabled||!account||!isAccountEnabled(account.key)||
      event?.source?.type!=='user'||event.mode!=='active'||!event.replyToken)return null;
  // Keep the original hashes for old main-account cards and redeliveries.
  const receipt=s=>crypto.createHash('sha256').update((account.legacy?'faq604.v1:':'faq.v2:'+account.key+':')+s).digest('hex');
  const scoped=account.legacy?{}:{account:account.account};
  if(reply?.route==='helper:feedback'&&event.type==='postback'){
    if(reply.state.account!==account.key)return null;
    const {topic,stamp,kind}=reply.state;
    return {...scoped,receipt:receipt('v:'+topic+':'+stamp),kind,topic};
  }
  if(reply&&!['helper:clarify','helper:unknown'].includes(reply.route))return null;
  if(event.type!=='message'||event.message?.type!=='text'||typeof event.message.text!=='string')return null;
  const id=event.webhookEventId||event.message.id;
  if(typeof id!=='string'||!id||id.length>128||nativeKeyword(event.message.text,cfg,account.key))return null;
  const question=safeQuestion(event.message.text,cfg,account.key);
  if(!question)return null;
  const [best]=rank(question,cfg.items.filter(t=>t.enabled));
  return {...scoped,receipt:receipt('m:'+id),kind:reply?.route==='helper:clarify'?'clarify':'miss',
    question,topic:best?.score>=.42?best.q.id:null};
}

// The writer only has access to this one RPC. It cannot obtain a report.
// No fallback to a customer transcript, request body, or error detail in logs.
async function record(data,env=process.env){
  const key=env.SUPABASE_KEY,token=env.HG_FAQ604_WRITE;
  if(!key||!token||!env.SUPABASE_URL)throw Error('statistics unavailable');
  const url=new URL('/rest/v1/rpc/hg_faq604_record_v1',env.SUPABASE_URL);
  if(url.protocol!=='https:'||url.hostname!=='jteigfphgrspvrmkjaiz.supabase.co')throw Error('statistics unavailable');
  const result=await fetch(url,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4800),
    headers:{apikey:key,...(key.startsWith('eyJ')?{Authorization:'Bearer '+key}:{}),
      'x-hg-faq604':token,'Content-Type':'application/json'},body:JSON.stringify({data})});
  if(!result.ok)throw Error('statistics unavailable');
  const inserted=await result.json();
  if(typeof inserted!=='boolean')throw Error('statistics unavailable');
  return inserted;
}
async function track(event,destination,reply){
  try{
    const data=metric(event,destination,reply);
    if(data)return await record(data);
  }catch{console.warn('Private FAQ statistics unavailable');}
  return null;
}
module.exports={metric,record,track};
