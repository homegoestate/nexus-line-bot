'use strict';
// LINE Manager is independent of the webhook. Only compare whole triggers,
// keeping the display names and personal shortcuts out of the source tree.
const crypto=require('node:crypto');
const snapshot=require('./oa604-keywords.json');
const original=new Set(snapshot.signatures);
const inventories=new Map([['604gpqef',original]]);
for(const [account,{plus,minus,count}] of Object.entries(require('./oa-service-keywords.json').accounts)){
  const signatures=new Set([...original,...plus]);
  for(const removed of minus)signatures.delete(removed);
  if(signatures.size!==count)throw Error('Native keyword snapshot mismatch');
  inventories.set(account,signatures);
}
const countFor=account=>inventories.get(account)?.size||0;
const key=s=>s.normalize('NFKC').toLowerCase().replace(/[\s\u200b-\u200d\ufeff]/gu,'');
function nativeKeyword(s,config,account='604gpqef'){
  if(typeof s!=='string'||s.length>256)return false;
  const normalized=key(s);
  return inventories.get(account)?.has(crypto.createHash('sha256').update(normalized).digest('hex'))||
    (config?.reserved||[]).some(x=>normalized===key(x));
}
function isCommand(s){
  return /^(?:估價|租屋|租金|查租|💰試算|【|HG-MAP\/|安心城$|服務導覽|備件清單|測試服務導覽|測試導覽|宏國.{0,10}(?:導覽|服務體驗)|小幫手|地政小幫手)/u.test(s);
}
function isConversation(s){
  if(/(?:房貸|貸款|款項).*(?:下來了嗎|下來沒|撥了沒|有過嗎|有消息|批了嗎|有結果|好了嗎)|收到沒|收到了嗎|您方便|你方便|回電給|請打電話|什麼時候(?:碰面|見面|可以過去|會到)|安排在|約在哪|改成明天|請稍等|請等我/.test(s))return true;
  if(!s||s.length>140||/[\r\n]|https?:|www\.|@|(?:\d[ .-]?){7}|[\d０-９]+(?:段|巷|弄|號|樓|室)|(?:\d+[:：]\d+)|【|】/.test(s))return true;
  return /不用回|不需要|不想|不要再|先不用|已經|我已|我剛|我會|我再|我晚點|我等等|我明天會|我等一下|我只是|改時間|改約|取消預約|改期|^收到|我收到|已收到|請查收|轉交|轉給|找真人|找專人|轉真人|轉人工|接電話|請回電|打給我|幫我聯絡|回覆我|給承辦|請代書回|方便通話|稍後|處理好了|寄出了|傳給你|傳給您|傳好了|辦完了|約好了|約好時間|不用再|已收到|謝謝不用|等一下見|先別|不方便|我不打算|不必|不用了|謝謝您提醒|已完成|我傳|[點時]見|您有空|你有空/.test(s);
}
const question=/(?:[?？]|請問|想問|想了解|想知道|詢問|我想|我需要|我要|可不可以|可以嗎|怎[麼樣]|如何|哪[些裡個邊時家裡兒種一]|幾[個種成天]|多少|要帶|要準備|要注意|什[麼麽]|甚麼|有沒有|能否|能不能|需要[帶準]|是否|嗎|呢|誰|怎辦|怎算)/u;
function directEligible(s,config,account){
  return !isCommand(s)&&!isConversation(s)&&!nativeKeyword(s,config,account);
}
module.exports={nativeKeyword,isCommand,directEligible,question,checked:snapshot.checked,count:original.size,countFor};
