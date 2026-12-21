'use strict';
// Each account has its own published copy. Neither metadata nor draft edits synchronize LINE Manager.
const oa=require('./oa604-routing');
const {hash}=require('./helper-engine');
const faq=require('./helper-604.json');
const {guides}=require('./reply-content');
const ids=['604gpqef','528scwxf','375umdzq'];
const seed={
 id:'spouse-guide',title:'夫妻贈與，先看哪一步？',keys:['夫妻贈與導覽'],
 text:'想把房子過戶給另一半？先看稅費，再看房貸。若準備換屋，還要確認買賣的先後順序。',
 links:[
  {label:'看完整解說 · 1:38',url:'https://youtu.be/7qvnPT5kAsA'},
  {label:'贈與稅費 · 0:52',url:'https://youtu.be/lWG_Sgzp-w4'},
  {label:'首購資格 · 0:56',url:'https://youtu.be/9NXWf0m9NVc'},
  {label:'換屋順序 · 1:19',url:'https://youtu.be/-V3WqgMxUWU'}
 ],enabled:true
};
const normalize=x=>x.normalize('NFKC').toLowerCase().replace(/[\s\u200b-\u200d\ufeff]/gu,'');
const shape=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(a=>Object.hasOwn(v,a));
function validateRule(r){
 const check=(t,msg)=>{if(!t)throw Error(msg)};
 const plain=(s,n,max,multi=false)=>typeof s==='string'&&s===s.trim()&&s.length>=n&&s.length<=max&&
   (multi||!s.includes('\n'))&&!/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/u.test(s);
 check(shape(r,['id','title','keys','text','links','enabled'])&&typeof r.enabled==='boolean'&&typeof r.id==='string'&&/^[a-z0-9][a-z0-9-]{0,47}$/.test(r.id),'回覆編號或格式有誤。');
 check(plain(r.title,2,36)&&plain(r.text,2,600,true),'請填寫 2 至 36 字標題和 2 至 600 字的回覆。');
 check(Array.isArray(r.keys)&&r.keys.length>=1&&r.keys.length<=15&&r.keys.every(k=>plain(k,2,30)&&/[\p{L}\p{N}]/u.test(k)),'每行一個完整關鍵字，每個 2 至 30 字，最多 15 個。');
 check(new Set(r.keys.map(normalize)).size===r.keys.length,'同一則回覆中有重複的關鍵字，請保留一個。');
 check(Array.isArray(r.links)&&r.links.length<=4,'最多 4 個影片或網頁按鈕。');
 const guide=guides[r.id];
 if(guide)check(r.links.length===guide.slots.length,'請完整填入'+guide.slots.join('、')+'的影片連結。');
 for(const l of r.links){
  check(shape(l,['label','url'])&&plain(l.label,1,20)&&plain(l.url,10,500)&&!/\s|\\/.test(l.url),'每個按鈕需填 1 至 20 字名稱和有效連結。');
  let u;try{u=new URL(l.url)}catch{check(false,'請檢查網址是否完整。')}
  const yt=/^https:\/\/(?:youtu\.be\/|(?:www\.)?youtube\.com\/(?:watch\?v=|shorts\/))[\w-]{11}$/.test(l.url);
  check(yt||(!guide&&u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&
    (u.hostname==='homegoestate.github.io'||u.hostname.endsWith('.gov.tw'))),'請用不含追蹤參數的 YouTube 影片網址。一般回覆亦可用公司官網或政府公開網頁。');
 }
 check(!/(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_|[a-z][12]\d{8}|09(?:[-\s]?\d){8}|-----BEGIN .*KEY-----|[\w.+-]+@[\w.-]+\.[a-z]{2,})/i.test([r.title,r.text,...r.keys,...r.links.map(l=>l.label)].join('\n')),'疑似含有私人資料或憑證，請先移除。');
 return r;
}
function reason(key,account,list,id,config){
 const n=normalize(key);
 if(oa.nativeKeyword(key,{},account))return 'LINE 原生回覆';
 if(oa.nativeKeyword(key,config,account))return '已保留的關鍵字';
 if(oa.isCommand(key)||oa.isCommand(n)||/^(歡迎圖卡|新屋主登錄|測試導覽|hg-map\/|【)/i.test(n))return '既有服務入口';
 if(list.some(q=>q.id!==id&&q.enabled&&q.keys.some(k=>normalize(k)===n)))return '同帳號其他回覆';
 if(config.enabled&&config.items.some(q=>q.enabled&&[q.title,q.keyword,...q.questions].some(f=>f&&normalize(f)===n)))return '共用問答';
 if(!oa.directEligible(key,config,account))return '個案或人工作業用語';
 return '';
}
function conflicts(rule,account,list,config=faq){
 if(!ids.includes(account))return ['未知帳號'];
 return rule.keys.flatMap(k=>{const why=reason(k,account,list,rule.id,config);return why?[k+'（'+why+'）']:[]});
}
module.exports={seed,validateRule,conflicts,hash,reason,normalize,ids};
