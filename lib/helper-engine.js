'use strict';
// No transcripts, customer identifiers, network calls or free-form generation.
const crypto = require('node:crypto');
const groups = require('./helper-keywords.json');
const keywords = groups.flat();
const categories = ['買房','賣房','貸款','交屋','繼承贈與','其他服務'];
const prefix = 'hghelp:v1:';
const entry = /^(?:地政)?小幫手(?:[\s，,：:、？?！!]+|$)/u;
const clean = s => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const hash = obj => crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex').slice(0,16);
const validStr = (s,min,max) => typeof s==='string' && s.trim()===s && s.length>=min &&
  s.length<=max && !/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s);
const sensitive = /[a-z][12]\d{8}|09(?:[-\s]?\d){8}|\d{8,}|(?:身分證|身份證|帳號|信用卡|密碼|驗證碼|個人資料|權狀照片|門牌地址)|[\w.+-]+@[\w.-]+\.[a-z]{2,}/i;
function validate(config) {
  const shape=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&
    Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
  if (!shape(config,['schema','enabled','items'])||config.schema!==1||typeof config.enabled!=='boolean'||
      !Array.isArray(config.items)||config.items.length>180||Buffer.byteLength(JSON.stringify(config))>480000)
    throw Error('模板格式或容量有誤，上限為 180 題與 480 KB。');
  const ids=new Set(), seen=new Set();
  for(const [index,q] of config.items.entries()){
    const fail=msg=>{throw Error('第 '+(index+1)+' 題「'+String(q?.title||'未命名').slice(0,36)+'」'+msg);};
    if(!shape(q,['id','category','title','questions','answer','keyword','enabled'])||
       !validStr(q.id,1,32)||!/^[a-z0-9-]+$/.test(q.id)||ids.has(q.id)||
       !categories.includes(q.category)||typeof q.enabled!=='boolean') fail('的編號或分類有誤。');
    ids.add(q.id);
    if(!validStr(q.title,2,36)||q.title.includes('\n')||!validStr(q.answer,2,800)) fail('請填寫 2 至 36 字的標題及 2 至 800 字的回答。');
    if(!Array.isArray(q.questions)||q.questions.length<1||q.questions.length>15||
       q.questions.some(s=>!validStr(s,2,80)||s.includes('\n'))) fail('請填寫 1 至 15 種問法，每行 2 至 80 字。');
    if(q.keyword!==''&&!keywords.includes(q.keyword)) fail('的原關鍵字未列在可用清單。');
    if(/(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_|[a-z][12]\d{8}|09(?:[-\s]?\d){8}|-----BEGIN .*KEY-----)/i.test([q.title,q.answer,...q.questions].join('\n'))) fail('疑似有私人資料，請先移除。');
    if(!q.enabled)continue;
    const aliases=new Set([q.title,...q.questions,q.keyword].filter(Boolean).map(clean));
    for(const alias of aliases){
      if(alias.length<2)fail('請使用有意義的中文或英文問法。');
      if(seen.has(alias))fail('和另一題有相同的標題、問法或關鍵字，請調整後再存。');
      seen.add(alias);
    }
  }
  if(config.enabled&&!config.items.some(q=>q.enabled))throw Error('啟用小幫手前須至少開啟一題。');
  return config;
}

function norm(s) {
  return clean(s).replace(/^(?:你好|您好|不好意思|請問一下|請問|我想問一下|想問一下|我想請問|我想了解|我想知道|我想問|想請問|想問)+/,'')
    .replace(/移轉登記/g,'過戶').replace(/點交|交房|交屋驗收/g,'交屋')
    .replace(/銀行貸款|貸房貸|房貸/g,'貸款').replace(/鑑估|估價|估值/g,'鑑價')
    .replace(/自備金|頭期款|頭款/g,'自備款').replace(/買房子|購買房屋|買屋|購屋/g,'買房')
    .replace(/賣房子|賣屋|出售房屋|賣掉房子/g,'賣房').replace(/實拿到|淨拿|入袋/g,'實拿')
    .replace(/履保/g,'履約保證').replace(/簽合同|簽契約|簽合約/g,'簽約')
    .replace(/證件|資料|備件|文書/g,'文件').replace(/花費|費用有哪些|要花多少錢|要花什麼錢|要付哪些錢|要付什麼錢|開銷|成本/g,'費用')
    .replace(/應該|需要|什麼|哪些|有沒有|怎麼|如何|要不要|哪一些|可以|能不能|準備|要帶|是否|有什麼|一下|[嗎呢啊喔呀了的要]/g,'');
}
function grams(s){
  return new Set(Array.from({length:Math.max(0,s.length-1)},(_,i)=>s.slice(i,i+2)));
}
function rank(query,items){
  const raw=clean(query),n=norm(query),g=grams(n);
  return items.map(q=>{
    const forms=[q.title,...q.questions,q.keyword].filter(Boolean);
    if(forms.some(f=>clean(f)===raw))return {q,score:1.5};
    let score=0;
    for(const f of forms){
      const m=norm(f);
      if(m.length<2)continue;
      if(m===n){score=Math.max(score,1);continue;}
      const h=grams(m);let hit=0;
      for(const bit of g)if(h.has(bit))hit++;
      if(!hit)continue;
      let value=2*hit/(g.size+h.size);
      if(hit===1)value=Math.min(value,0.4);
      if(n.includes(m)&&m.length>=3)value=Math.max(value,Math.min(.91,.59+.34*m.length/n.length));
      if(m.includes(n)&&n.length>=2)value=Math.max(value,.45);
      score=Math.max(score,value);
    }
    return {q,score};
  }).sort((a,b)=>b.score-a.score);
}
const block=(layout,contents,props={})=>({type:'box',layout,contents,...props});
const txt=(text,size='sm',color='#274653',bold=false)=>({type:'text',text,size,color,wrap:true,...(bold?{weight:'bold'}:{})});
const post=(label,data,extra={})=>({type:'postback',label,data:prefix+data,...extra});
const btn=(action,strong=false)=>({type:'button',action,height:'sm',style:strong?'primary':'link',color:strong?'#08776D':'#12685F'});
const home=()=>post('所有主題','home');
const ask=()=>post('直接打字問','ask',{inputOption:'openKeyboard',fillInText:'小幫手 '});
const human=q=>post('請同仁協助','human'+(q?':'+q.id:''));
const row=(action,name=action.label)=>block('horizontal',[
  {...txt(name,'md','#123E49',true),flex:1}, {...txt('›','lg','#08776D',true),flex:0}
],{action,spacing:'md',paddingAll:'12px',backgroundColor:'#F0F7F6',cornerRadius:'8px',alignItems:'center'});
const pair=(a,b)=>block('horizontal',[a,b],{spacing:'sm'});
const cut=s=>s.length>19?Array.from(s).slice(0,17).join('')+'…':s;
const topic=q=>post(cut(q.title),'q:'+q.id);
function card(step,title,copy,content=[],footer=[],section='地政小幫手'){
  const bubble={type:'bubble',size:'mega',
    header:block('vertical',[txt('宏國地政|易丞地政　／　'+section,'xs','#B6E6DE',true),
      txt(title,'xl','#FFFFFF',true)],{backgroundColor:'#103E48',spacing:'sm',paddingAll:'18px'}),
    body:block('vertical',[...(copy?[{...txt(copy,'md'),lineSpacing:'5px'}]:[]),...content],{spacing:'sm',paddingAll:'16px'}),
    ...(footer.length?{footer:block('vertical',footer,{spacing:'xs',paddingAll:'12px'})}:{})};
  return {route:'helper:'+step,state:{flow:'helper',step},messages:[{type:'flex',altText:(title+'　'+copy).slice(0,360),contents:bubble}]};
}
function menu(items){
  const choices=categories.flatMap((name,i)=>items.some(t=>t.category===name)?[row(post(name,'cat:'+i+':0'))]:[]);
  const lines=[];
  for(let i=0;i<choices.length;i+=2)lines.push(choices[i+1]?pair(choices[i],choices[i+1]):choices[i]);
  return card('home','今天想問什麼？','選一個主題，或輸入「小幫手 交屋要帶什麼」試試看。',[
    ...lines,txt('請勿傳送證件、帳號或完整地址。','xs','#5B7379')
  ],[btn(ask(),true),pair(btn(human()),btn({type:'postback',label:'服務導覽',data:'hgchat:v2:home'}))]);
}
function listing(items,i,page){
  const name=categories[i], all=items.filter(t=>t.category===name);
  if(!all.length||page*5>=all.length)return menu(items);
  const nav=[];
  if(page)nav.push(btn(post('上一頁','cat:'+i+':'+(page-1))));
  if((page+1)*5<all.length)nav.push(btn(post('下一頁','cat:'+i+':'+(page+1))));
  return card('topics',name+'常見問題'+(all.length>5?'　'+(page+1)+' / '+Math.ceil(all.length/5):''),'',
    all.slice(page*5,page*5+5).map(q=>row(topic(q),q.title)),
    [...(nav.length?[block('horizontal',nav)]:[]),pair(btn(home()),btn(ask())),btn(human())]);
}
function answer(q){
  const more=[];
  if(q.keyword)more.push(btn({type:'message',label:'看原回覆',text:q.keyword},true));
  if(q.category==='交屋')more.push(btn({type:'postback',label:'交屋核對清單',data:'hgchat:v2:closing'}));
  const res=card('answer',q.title,q.answer,[
    ...(q.keyword?[txt('按「看原回覆」會在本聊天室送出「'+q.keyword+'」。','xs','#587076')]:[])
  ],[...more,pair(btn(post('同類問題','cat:'+categories.indexOf(q.category)+':0')),btn(human(q))),pair(btn(home()),btn(ask()))],'小幫手 · '+q.category);
  res.matched=q.title;
  return res;
}
function handoff(q){
  const text='【需求諮詢】'+(q?q.title:'我想請同仁協助。');
  return card('human','想請同仁協助嗎？','確認後，按下方按鈕把這句話傳到本聊天室。您也可以直接打字留言。',[
    block('vertical',[txt(text,'md','#103E48',true)],{backgroundColor:'#EFF7F5',paddingAll:'12px',cornerRadius:'8px'}),
    txt('請勿附上證件或帳號。留言後請等候同仁回覆。','sm','#587076')
  ],[btn({type:'message',label:'送出諮詢留言',text},true),btn(home())]);
}
function fallback(step,title,text){
  return card(step,title,text,[],[btn(human(),true),pair(btn(home()),btn(ask()))]);
}
function search(query,items){
  if(query.length>180||sensitive.test(query.normalize('NFKC')))return fallback('privacy','請先移除個人資料','只需簡述想問的事。若需要核對身分或文件，請先和同仁確認提供方式。');
  if(/(進度|辦到哪|辦好了|查案|查詢碼|查.{0,6}案件|案件.{0,5}(查詢|狀態|到哪)|我的案件|辦完沒|過戶了嗎)/.test(query))
    return fallback('private','個案請交由同仁確認','小幫手不查詢案件。請先留下想確認的事項，等同仁與您核對身分。');
  if(/(找真人|專人服務|找專人|人工|找代書|我想諮詢|轉接|請同仁|詐騙|詐欺|偽造|爭議|訴訟|法院|急件|今天到期|被騙)/.test(query))return handoff();
  if(/(幫我算|試算|(?<!代書費)多少錢|多少萬|幾成|能貸多少|可以貸多少|要繳多少|利率.{0,4}多少|稅多少|免稅嗎|免繳嗎|一定|保證核貸|來得及嗎|期限|幾天內|何時到期|[\d一二兩三四五六七八九十百千]+[萬億％%年月日])/.test(query))
    return fallback('review','這題需要個別確認','金額、資格和期限會受個案條件影響。請先說明您要辦的事和目前階段，由同仁協助核對。');
  if(/(?:貸款|房貸|銀行).*(?:成數|過了嗎|核准|核貸了嗎|[一二三四五六七八九十\d]成)/.test(query))
    return fallback('review','請同仁協助核對貸款條件','核貸與實際成數請以承貸銀行的正式回覆為準。您可先說明是簽約前評估，還是已經向銀行送件。');
  if(/新屋主|承購戶|建案登[錄記]|找不到建案/.test(query))return card('owner','新屋主登錄','請先選擇您的情況。正式登錄會開啟建案服務中心，請在表單內填寫資料。',[],
    [btn({type:'postback',label:'開啟新屋主導覽',data:'hgpilot:v1:owner'},true),pair(btn(home()),btn(human()))]);
  const broad=categories.indexOf(clean(query).replace(/^房貸$/,'貸款'));
  if(broad>=0&&items.some(t=>t.category===categories[broad]))return listing(items,broad,0);
  const scored=rank(query,items);
  const [best,next]=scored;
  if(best?.score!==1.5 && /和|跟|以及|還有|又想|[、，,]|同時|還想|也想|還要問|還想問/.test(query)){
    const topics=[/買房|買屋|購屋|頭期款|自備款/,/賣房|賣屋|出售/,/貸款|房貸|對保/,/點交|交屋|過戶/,/繼承|贈與/,/塗銷|預約/];
    const choices=categories.flatMap((name,i)=>topics[i].test(query)&&items.some(q=>q.category===name)?[row(post(name,'cat:'+i+':0'))]:[]);
    if(choices.length>1)return card('clarify','您想先問哪一類？','我們可以一次核對一件事。',choices,[pair(btn(home()),btn(human()))]);
  }
  if(best&&(best.score===1.5||best.score>=.67&&best.score-(next?.score||0)>=.14))return answer(best.q);
  const legacy=groups.find(group=>!['貸款','利率','利率表','房地合一','貸款應備','收支比','新青安比較','我想洽詢房貸專案'].includes(group[0])&&group.some(k=>clean(k)===clean(query)));
  if(legacy){
    const k=legacy.find(k=>clean(k)===clean(query));
    return card('original','找到相關的原回覆','按下按鈕會送出「'+k+'」，由原本的官方帳號回覆。想再提問時，輸入「小幫手」即可。',[],
      [btn({type:'message',label:'看原回覆',text:k},true),pair(btn(home()),btn(human()))]);
  }
  const candidates=scored.filter(x=>x.score>=Math.max(.32,(best?.score||0)-.36)).slice(0,3);
  if(candidates.length)return card('clarify','您想問的是哪一項？','點選最接近的問題，或補充一個重點再問一次。',
    candidates.map(({q})=>row(topic(q),q.title)),[pair(btn(ask()),btn(human())),btn(home())]);
  return fallback('unknown','目前沒有合適的答案','可以換個問法，例如「小幫手 買房有哪些費用」，或請同仁協助。');
}
function route(event,config){
  if(!config.enabled||event?.source?.type!=='user')return null;
  const items=config.items.filter(q=>q.enabled);
  if(event.type==='message'&&event.message?.type==='text'&&typeof event.message.text==='string'){
    const s=event.message.text.trim();
    if(!entry.test(s))return null;
    const query=s.replace(entry,'').trim();
    return query?search(query,items):menu(items);
  }
  const d=event.type==='postback'?event.postback?.data:null;
  if(typeof d!=='string'||!d.startsWith(prefix)||d.length>80)return null;
  const key=d.slice(prefix.length);
  if(key==='home')return menu(items);
  if(key==='ask')return card('ask','請在輸入框接著寫','用「小幫手」加空格，再寫下問題。每次先問一件事，不用填姓名或地址。\n\n例如「小幫手 對保要帶什麼」',[],[btn(home())]);
  const m=/^cat:([0-5]):(\d{1,2})$/.exec(key);
  if(m)return listing(items,+m[1],+m[2]);
  if(key==='human')return handoff();
  const a=/^(q|human):([a-z0-9-]{1,32})$/.exec(key);
  if(!a)return null;
  const q=items.find(t=>t.id===a[2]);
  if(!q)return fallback('retired','這個題目已更新','請回到所有主題重新選擇，或直接留言。');
  return a[1]==='q'?answer(q):handoff(q);
}
module.exports={route,validate,hash,keywords,categories,entry,prefix,rank};
