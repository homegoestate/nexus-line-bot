'use strict';
const {brand,guides,booking}=require('./reply-content');
const {ids,normalize,reason,validateRule,hash,conflicts}=require('./reply-rules');
const rules=require('./reply-rules.json');
const faq=require('./helper-604.json');
const {nativeKeyword}=require('./oa604-routing');
const inventory=hash([require('./oa-service-keywords.json'),require('./oa604-keywords.json')]);
const ink='#103F39', body='#344F4C', gold='#906020', leaf='#116455', paper='#EFF6F2';
const txt=(text,size='sm',color=body,extra={})=>({type:'text',text,wrap:true,size,color,...extra});
const box=(contents,extra={})=>({type:'box',layout:'vertical',contents,...extra});
const bold={weight:'bold'};
const uri=l=>({type:'uri',label:l.label,uri:l.url});
const btn=(act,primary=false)=>({type:'button',height:'sm',style:primary?'primary':'link',color:primary?leaf:ink,action:act});
const book=()=>btn({type:'message',label:booking,text:booking});
function render(rule,page='home'){
 const special=guides[rule.id];
 const info=special?.topics.find(t=>t.id===page);
 const action=(id,label)=>({type:'postback',data:special.prefix+id,label});
 const menuCell=t=>box([txt(t.label,'sm',ink,{...bold,align:'center'})],{flex:1,paddingAll:'12px',backgroundColor:paper,cornerRadius:'10px',justifyContent:'center',action:action(t.id,t.label)});
 const menuRow=i=>box(special.topics.slice(i,i+2).map(menuCell),{layout:'horizontal',spacing:'sm',margin:i?'sm':'lg'});
 if(page!=='home'&&!info)return null;
 const label=info?info.title:rule.title;
 const bubble={type:'bubble',size:'mega'};
 if(special&&!info)bubble.hero={type:'image',url:'https://nexus-line-bot.vercel.app/images/'+special.hero,size:'full',aspectRatio:'3:1',aspectMode:'cover',action:uri(rule.links[0])};
 const top=[txt(brand+(info?'　／　'+special.name:''),'xs',gold,bold),txt(label,'xl',ink,{...bold,margin:'sm'})];
 const foot=[];
 if(info){
  for(const [idx,[h,copy]] of info.points.entries()){
   top.push(box([txt('0'+(idx+1)+'　'+h,'md',leaf,bold),txt(copy,'sm',body,{lineSpacing:'4px',margin:'xs'})],{margin:'lg'}));
  }
  top.push(box([txt(info.tip,'sm',ink,{lineSpacing:'4px'})],{backgroundColor:paper,paddingAll:'12px',margin:'lg',cornerRadius:'10px'}));
  if(info.clip!=null)foot.push(btn(uri(rule.links[info.clip]),true));
  foot.push(box([btn(action('home','回到導覽')),book()],{layout:'horizontal',spacing:'xs'}));
 }else{
  top.push(txt(rule.text,'sm',body,{lineSpacing:'5px',margin:'md'}));
  if(special){
   top.push(box([btn(uri(rule.links[0]),true)],{margin:'lg',cornerRadius:'10px'}),menuRow(0),menuRow(2));
   foot.push(book());
  }else for(const [i,l] of rule.links.entries())foot.push(btn(uri(l),i===0));
 }
 bubble.body=box(top,{paddingAll:'18px',paddingBottom:foot.length?'10px':'18px'});
 if(foot.length)bubble.footer=box(foot,{paddingAll:'12px',paddingTop:'4px',spacing:'xs'});
 return {route:'rule:'+(special?page:'custom'),state:{flow:'selected-reply',step:info?info.id:'home'},messages:[{type:'flex',altText:label+'｜'+(info?info.points[0][1]:rule.text).slice(0,100),contents:bubble}]};
}
function route(event,id,config=rules){
 if(!ids.includes(id)||event?.mode!=='active'||event.source?.type!=='user'||config?.version!==1)return null;
 const items=config.accounts[id];
 if(!Array.isArray(items))return null;
 if(event.type==='postback'){
  const data=event.postback?.data;
  if(typeof data!=='string'||data.length>60)return null;
  const s=items.find(x=>x.enabled&&guides[x.id]&&data.startsWith(guides[x.id].prefix));
  return s?render(validateRule(s),data.slice(guides[s.id].prefix.length)):null;
 }
 if(event.type!=='message'||event.message?.type!=='text')return null;
 const text=event.message.text;
 if(typeof text!=='string'||text.length>60||/[\n\r]/.test(text))return null;
 const n=normalize(text);
 const found=items.filter(x=>x.enabled&&x.keys.some(k=>normalize(k)===n));
 if(found.length!==1||reason(text,id,items,found[0].id,faq))return null;
 return render(validateRule(found[0]));
}
function probe(id){
 const list=rules.accounts[id];
 if(!ids.includes(id)||rules.version!==1||!Array.isArray(list))throw Error('Invalid account rules');
 const meta={version:1,revision:hash(rules),accountRevision:hash(list),inventory,faq:hash(faq),active:list.filter(r=>r.enabled).length};
 for(const r of list){
  validateRule(r);
  if(r.enabled&&conflicts(r,id,list).length)throw Error('Keyword conflict');
 }
 for(const entry of list.filter(r=>r.enabled&&guides[r.id])){
  const {topics,prefix,name}=guides[entry.id];
  const sample=(k)=>route({type:'message',mode:'active',source:{type:'user'},message:{type:'text',text:k}},id);
  const cards=[sample(entry.keys[0]),...topics.map(t=>route({type:'postback',mode:'active',source:{type:'user'},postback:{data:prefix+t.id}},id))];
  const key=entry.id.replace(/-guide$/,'');
  meta[key]=cards.every(x=>x?.messages?.length===1)&&nativeKeyword(booking,undefined,id)&&!sample(name);
  meta[key+'Cards']=hash(cards.map(x=>x?.messages));
 }
 return meta;
}
module.exports={route,render,probe};
