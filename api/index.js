const express = require('express');
const line = require('@line/bot-sdk');
const { createClient } = require('@supabase/supabase-js');
const { waitUntil } = require('@vercel/functions');
const crypto = require('crypto');
const { getPilotReply, PILOT_VERSION } = require('../lib/pilot-dispatch');
const { resolveRequestAccount, isAccountEnabled, isAccountConfigReady } = require('../lib/service-accounts');
const { createStatelessLineClient } = require('../lib/stateless-line-client');
const { welcomeContentRevision } = require('../lib/welcome-content');
const { readMapInquiry, persistMapInquiry } = require('../lib/map-consult-inquiry');

const app = express();

const config = {
  channelAccessToken: process.env.CHANNEL_ACCESS_TOKEN,
  channelSecret: process.env.CHANNEL_SECRET,
};

const client = new line.Client(config);
const serviceClients = new Map();
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY, {
  auth: { persistSession: false }
});

const QUERY_TIMEOUT_MS = Number(process.env.QUERY_TIMEOUT_MS || 8000);
const QUERY_CACHE_TTL_MS = Number(process.env.QUERY_CACHE_TTL_MS || 5 * 60 * 1000);
const DICTIONARY_CACHE_TTL_MS = Number(process.env.DICTIONARY_CACHE_TTL_MS || 30 * 60 * 1000);
const MAX_CACHE_ENTRIES = 100;
const queryCache = new Map();

function selectAccount(req, res, next) {
  try {
    req.serviceAccount = resolveRequestAccount(req.query, req.originalUrl || req.url);
    return next();
  } catch {
    return res.status(400).json({ error: 'Invalid account selector' });
  }
}

app.get(['/api', '/'], selectAccount, async (req, res) => {
  const account = req.serviceAccount;
  if(req.query.faq==='readiness'&&account.key==='604gpqef'){
    res.set('Cache-Control','no-store');
    try{
      const ready=await require('../lib/faq-insights').record(null);
      return res.status(ready?200:503).json({ready});
    }catch{return res.status(503).json({ready:false});}
  }
  if (req.query.map === 'inquiry-readiness' && account.legacy) {
    res.set('Cache-Control', 'no-store');
    try {
      await persistMapInquiry(null);
      return res.status(200).json({ version: 1, ready: true });
    } catch {
      return res.status(503).json({ version: 1, ready: false });
    }
  }
  if (req.query.pilot === 'version') {
    // Read-only packaging probe: render in memory, never send a LINE reply.
    const probe = await getPilotReply({ type: 'message', mode: 'active', source: { type: 'user' }, replyToken: 'read-only-health-probe', message: { type: 'text', text: '宏國服務體驗' } }, account.destination, { account: account.key });
    const welcomeProbe = await getPilotReply({ type: 'follow', mode: 'active', source: { type: 'user' }, replyToken: 'read-only-health-probe' }, account.destination, { account: account.key });
    // Render-only release evidence. No LINE send or customer/case state is read.
    const formalProbe = await getPilotReply({ type: 'message', mode: 'active', source: { type: 'user' }, replyToken: 'read-only-health-probe', message: { type: 'text', text: '服務導覽' } }, account.destination, { account: account.key });
    const documentsProbe = await getPilotReply({ type: 'message', mode: 'active', source: { type: 'user' }, replyToken: 'read-only-health-probe', message: { type: 'text', text: '備件清單' } }, account.destination, { account: account.key });
    const servicesProbe = await getPilotReply({ type: 'postback', mode: 'active', source: { type: 'user' }, replyToken: 'read-only-health-probe', postback: { data: 'hgchat:v2:services' } }, account.destination, { account: account.key });
    const processProbe = await getPilotReply({ type: 'message', mode: 'active', source: { type: 'user' }, replyToken: 'read-only-health-probe', message: { type: 'text', text: '服務導覽：交易流程' } }, account.destination, { account: account.key });
    const anxinCityProbe = await getPilotReply({ type: 'message', mode: 'active', source: { type: 'user' }, replyToken: 'read-only-health-probe', message: { type: 'text', text: '安心城' } }, account.destination, { account: account.key });
    const anxinCityContexts = {};
    for (const type of ['user', 'group', 'room']) {
      const contextReply = type === 'user' ? anxinCityProbe : await getPilotReply({ type: 'message', mode: 'active', source: { type }, replyToken: 'read-only-health-probe', message: { type: 'text', text: '安心城' } }, account.destination, { account: account.key });
      anxinCityContexts[type] = { ready: contextReply?.route === (type === 'user' ? 'anxin-city:home' : 'anxin-city:group-home'), contentSha256: contextReply ? crypto.createHash('sha256').update(JSON.stringify(contextReply.messages)).digest('hex') : null };
    }
    const publicGuideContexts = {};
    for (const type of ['user', 'group', 'room']) {
      const contextProbe = type === 'user' ? processProbe : await getPilotReply({ type: 'message', mode: 'active', source: { type }, replyToken: 'read-only-health-probe', message: { type: 'text', text: '服務導覽：交易流程' } }, account.destination, { account: account.key });
      publicGuideContexts[type] = { ready: contextProbe?.route === 'native:process', stages: contextProbe?.messages[0]?.contents?.contents?.length ?? 0, contentSha256: contextProbe?.route === 'native:process' ? crypto.createHash('sha256').update(JSON.stringify(contextProbe.messages)).digest('hex') : null };
    }
    const ready = probe?.route === 'home';
    const configReady = isAccountConfigReady(account.key);
    const privateHelper = {};
    if (isAccountEnabled(account.key)) {
      try { privateHelper.replyRules = require('../lib/reply-dispatch').probe(account.key); }
      catch { privateHelper.replyRules = { ready:false }; }
      try {
        const config = require('../lib/helper-604.json');
        const engine = require('../lib/helper-engine');
        const probeHelper = text => getPilotReply({ type:'message', mode:'active', source:{ type:'user' },
          replyToken:'read-only-health-probe', message:{ type:'text', text } }, account.destination, {account:account.key});
        const home = await probeHelper('地政小幫手');
        const first = config.items.find(q => q.enabled);
        const sample = first && await probeHelper('小幫手 ' + first.title);
        const direct = await probeHelper('請問交屋要帶什麼？');
        const original = await probeHelper('交屋');
        const chat = await probeHelper('收到，我晚點再回覆。');
        const callback = await getPilotReply({type:'postback',mode:'active',source:{type:'user'},
          replyToken:'read-only-health-probe',postback:{data:'hghelp:v1:home'}},account.destination,{account:account.key});
        const button = JSON.stringify(welcomeProbe?.messages?.[1]||{}).includes('"data":"hghelp:v1:home"');
        const reopened = await probeHelper('歡迎圖卡');
        const tools = welcomeProbe?.messages?.[1]?.contents?.contents?.[0]?.footer?.contents?.[1]?.contents;
        const voteAction=direct?.messages?.[0]?.contents?.body?.contents?.at(-1)?.contents?.[0]?.action;
        const vote=voteAction&&await getPilotReply({type:'postback',mode:'active',source:{type:'user'},
          replyToken:'read-only-health-probe',postback:{data:voteAction.data}},account.destination,{account:account.key});
        privateHelper.helper = { schema:2, enabled:config.enabled, revision:engine.hash(config),
          welcomeTools:tools?.length===2 && tools[0].action?.uri==='https://homegoestate.github.io/anxin-city/' &&
            tools[1].action?.uri==='https://homegoestate.github.io/tainan-map/',
          reopenCards:reopened?.route==='welcome:cards' && reopened.messages.length===1 &&
            JSON.stringify(reopened.messages[0])===JSON.stringify(welcomeProbe?.messages?.[1]),
          feedback:vote?.route==='helper:feedback', compactWelcome:button&&welcomeProbe.messages[1].contents.contents.every(card=>card.footer?.contents?.length===3),
          directRoute:direct?.route||null, nativeSkipped:!original, chatSkipped:!chat,
          welcomeEntry:button&&callback?.route==='helper:home', reservedCount:require('../lib/oa604-routing').countFor(account.key),
          ready:home?.route === 'helper:home', active:config.items.filter(q=>q.enabled).length,
          sampleRoute:sample?.route || null, keywords:engine.hash(engine.keywords) };
      } catch { privateHelper.helper = { ready:false }; }
    }
    return res.status(ready && (account.legacy || configReady) ? 200 : 503).json({ ...privateHelper, version: PILOT_VERSION, anxinCityReady:anxinCityProbe?.route==='anxin-city:home', anxinCityContentSha256:anxinCityProbe?.route==='anxin-city:home'?crypto.createHash('sha256').update(JSON.stringify(anxinCityProbe.messages)).digest('hex'):null, anxinCityContexts, nativeGuideVersion:'0.4.6', publicGuideContexts, processOverviewReady:processProbe?.route==='native:process', processOverviewStages:processProbe?.messages[0]?.contents?.contents?.length ?? 0, processOverviewContentSha256:processProbe?.route==='native:process'?crypto.createHash('sha256').update(JSON.stringify(processProbe.messages)).digest('hex'):null, formalGuideReady:formalProbe?.route==='native:home', nativeDocumentsReady:documentsProbe?.route==='native:documents:choose', nativeDocumentsRetired:!require('../lib/native-guide-config').isNativeDocumentEnabled(account.key), nativeGuideContentSha256:formalProbe?crypto.createHash('sha256').update(JSON.stringify(formalProbe.messages)).digest('hex'):null, documentReceiptTrusted:false, persistentCaseRecords:false, account: account.account, routerReady: ready, welcomeReady: welcomeProbe?.route === 'welcome', welcomeContentRevision: welcomeContentRevision(), welcomeMenuSha256: welcomeProbe?.route === 'welcome' ? crypto.createHash('sha256').update(JSON.stringify(welcomeProbe.messages[1])).digest('hex') : null, officialServiceContentSha256: servicesProbe?.route === 'native:services' ? crypto.createHash('sha256').update(JSON.stringify(servicesProbe.messages)).digest('hex') : null, welcomeTextSha256: welcomeProbe?.route === 'welcome' ? crypto.createHash('sha256').update(welcomeProbe.messages[0].text).digest('hex') : null, flows: ['buy', 'sell', 'loan', 'inherit', 'land', 'owner'], ...(account.legacy ? {} : { configReady }) });
  }
  if (!account.legacy) {
    const ready = isAccountEnabled(account.key) && isAccountConfigReady(account.key);
    return res.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'unavailable', account: account.account });
  }
  if (req.query.deep !== '1') {
    return res.status(200).send('LINE Bot is running.');
  }

  const startedAt = Date.now();

  try {
    const { error } = await supabase
      .from('real_estate_transactions')
      .select('id')
      .limit(1)
      .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS));

    if (error) throw error;

    return res.status(200).json({
      status: 'ok',
      database: 'ok',
      elapsedMs: Date.now() - startedAt,
      region: process.env.VERCEL_REGION || 'local'
    });
  } catch (error) {
    console.error('Deep health check failed:', formatError(error));
    return res.status(503).json({
      status: 'degraded',
      database: 'unavailable',
      elapsedMs: Date.now() - startedAt,
      region: process.env.VERCEL_REGION || 'local'
    });
  }
});

function registerWebhook(path, label) {
  app.post(path, selectAccount, (req, res, next) => {
    const account = req.serviceAccount;
    if (account.legacy) return line.middleware(config)(req, res, next);
    if (!isAccountConfigReady(account.key)) return res.status(503).json({ error: 'Account configuration unavailable' });
    if (!isAccountEnabled(account.key)) return res.status(503).json({ error: 'Account service unavailable' });
    // Select the matching signature verifier before any JSON/body parser runs.
    const middleware = line.middleware({ channelSecret: process.env[account.secretEnv] });
    return middleware(req, res, error => {
      if (error) return res.status(error.statusCode === 400 ? 400 : 401).json({ error: 'Invalid LINE webhook' });
      return next();
    });
  }, async (req, res) => {
    const account = req.serviceAccount;
    if (!account.legacy && req.body?.destination !== account.destination) {
      return res.status(403).json({ error: 'Account destination mismatch' });
    }
    if (!account.legacy && !Array.isArray(req.body?.events)) {
      return res.status(400).json({ error: 'Invalid LINE webhook' });
    }
    const events = req.body.events || [];
    const inquiries = [];
    const otherEvents = [];
    for (const event of events) {
      const inquiry = readMapInquiry(event, req.body.destination, account.key);
      if (inquiry) inquiries.push(inquiry);
      else otherEvents.push(event);
    }
    if (inquiries.length) {
      try {
        // Acknowledge only after intake commits. A redelivery uses the same request ID.
        await Promise.all(inquiries.map(inquiry => persistMapInquiry(inquiry)));
      } catch {
        return res.status(503).json({ error: 'Map inquiry storage unavailable' });
      }
    }
    const work = Promise.allSettled(otherEvents.map(event => account.legacy
      ? handleEvent(event, req.body.destination)
      : handleServiceEvent(event, req.body.destination, account))).then(results => {
      results.forEach((result, index) => {
        if (result.status === 'rejected') {
          console.error(`${label} event ${index} failed:`, formatError(result.reason));
        }
      });
    });

    try {
      waitUntil(work);
    } catch (error) {
      console.error(`${label} waitUntil registration failed:`, formatError(error));
      work.catch(workError => {
        console.error(`${label} fallback work failed:`, formatError(workError));
      });
    }

    return res.status(200).send('OK');
  });
}

registerWebhook('/api', 'Webhook');
registerWebhook('/', 'Webhook root');

async function handleServiceEvent(event, destination, account) {
  const pilotReply = await getPilotReply(event, destination, { account: account.key });
  if (!pilotReply) {
    if (event?.source?.type==='user') await require('../lib/faq-insights').track(event,destination,null);
    return null;
  }
  if (!await preparePrivateReply(event,destination,pilotReply)) return null;
  if (!serviceClients.has(account.key)) {
    serviceClients.set(account.key, createStatelessLineClient({
      channelId: account.channelId,
      channelSecret: process.env[account.secretEnv],
    }));
  }
  const result = await serviceClients.get(account.key).replyMessage(event.replyToken, pilotReply.messages);
  await trackUnanswered(event,destination,pilotReply);
  console.info(JSON.stringify({ type: 'service_pilot_render', version: PILOT_VERSION, account: account.account,
    sourceType: event.source.type, flow: pilotReply.state?.flow || 'unavailable', step: pilotReply.state?.step || 'unavailable' }));
  return result;
}

function toFullWidth(str) {
  return String(str || '').replace(/[0-9]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xFEE0));
}

function normalizeKeyword(text) {
  return String(text || '')
    .replace(/[，,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function safeKeywordForOr(keyword) {
  return String(keyword || '')
    .replace(/[,%()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatError(error) {
  if (!error) return { message: 'Unknown error' };

  return {
    name: error.name,
    code: error.code,
    message: error.message,
    details: error.details,
    hint: error.hint,
    status: error.status
  };
}

function keywordFingerprint(keyword) {
  return crypto
    .createHash('sha256')
    .update(String(keyword || ''))
    .digest('hex')
    .slice(0, 12);
}

function getCached(cacheKey) {
  const entry = queryCache.get(cacheKey);

  if (!entry) return null;

  if (entry.expiresAt <= Date.now()) {
    queryCache.delete(cacheKey);
    return null;
  }

  return entry.promise;
}

function setCached(cacheKey, promise, ttlMs) {
  if (queryCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = queryCache.keys().next().value;
    if (oldestKey) queryCache.delete(oldestKey);
  }

  queryCache.set(cacheKey, {
    promise,
    expiresAt: Date.now() + ttlMs
  });

  promise.catch(() => queryCache.delete(cacheKey));
  return promise;
}

function withCache(cacheKey, loader, ttlMs = QUERY_CACHE_TTL_MS) {
  const cached = getCached(cacheKey);
  if (cached) return cached;

  return setCached(cacheKey, Promise.resolve().then(loader), ttlMs);
}

function toNumber(value) {
  if (value === null || value === undefined) return 0;
  const n = Number(String(value).replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

function parseRocYear(transactionDate) {
  const text = String(transactionDate || '').trim();

  if (!text || text.length < 3) return null;

  const rocYear = Number(text.substring(0, 3));

  if (!Number.isFinite(rocYear) || rocYear <= 0) return null;

  return rocYear;
}

function isLandType(item) {
  const buildingType = String(item.building_type || '');
  const transactionType = String(item.transaction_type || '');
  const notes = String(item.notes || '');

  return buildingType.includes('土地') ||
    transactionType.includes('土地') ||
    notes.includes('僅土地') ||
    notes.includes('土地交易');
}

function getAgeGroup(item) {
  if (item.transaction_type === '預售屋') {
    return '🚀 預售屋（未來指標）';
  }

  const rocYear = parseRocYear(item.transaction_date);

  if (isLandType(item)) {
    return rocYear ? `${rocYear}年土地交易` : '土地交易';
  }

  const age = item.building_age;

  if (age !== null && age !== undefined && age !== '') {
    const numAge = Number(age);

    if (Number.isFinite(numAge)) {
      if (numAge <= 5) return '0-5年（新成屋）';
      if (numAge <= 10) return '5-10年（新古屋）';
      if (numAge <= 20) return '10-20年（中古屋）';
      return '20年以上（老屋）';
    }
  }

  return rocYear ? `${rocYear}年交易` : '交易年度未載';
}

function getDisplayBuildingType(item) {
  const buildingType = String(item.building_type || '').trim();
  const transactionType = String(item.transaction_type || '').trim();

  if (buildingType) return buildingType;
  if (transactionType) return transactionType;

  return '類型不詳';
}

function isBadSample(item) {
  const notes = String(item.notes || '');

  return notes.includes('親友') ||
    notes.includes('特殊') ||
    notes.includes('急買急賣') ||
    notes.includes('關係人');
}

function buildKeywordVariants(keyword) {
  const clean = normalizeKeyword(keyword);
  const variants = new Set();

  if (clean) variants.add(clean);

  const withoutCity = clean
    .replace(/^台南市/, '')
    .replace(/^臺南市/, '')
    .trim();

  if (withoutCity) variants.add(withoutCity);

  variants.add(toFullWidth(clean));
  variants.add(toFullWidth(withoutCity));

  return Array.from(variants).filter(Boolean);
}

function buildIlikeOrFilter(keyword, columns) {
  const variants = buildKeywordVariants(keyword)
    .map(safeKeywordForOr)
    .filter(Boolean);

  return variants
    .flatMap(variant => columns.map(column => `${column}.ilike.%${variant}%`))
    .join(',');
}

async function resolveDictionaryKeyword(keyword) {
  const cleanKeyword = normalizeKeyword(keyword);

  if (!cleanKeyword) return '';

  const cacheKey = `dictionary:${cleanKeyword}`;

  return withCache(cacheKey, async () => {
    try {
      const { data, error } = await supabase
        .from('community_dictionary')
        .select('address_keyword')
        .ilike('community_name', `%${safeKeywordForOr(cleanKeyword)}%`)
        .limit(1)
        .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS));

      if (error) throw error;

      if (data && data.length > 0 && data[0].address_keyword) {
        return normalizeKeyword(data[0].address_keyword);
      }
    } catch (error) {
      console.warn('Dictionary lookup skipped:', formatError(error));
    }

    return cleanKeyword;
  }, DICTIONARY_CACHE_TTL_MS);
}

// Keep only delivery IDs in a bounded cache. LINE also enforces one use per
// reply token across cold starts. Never suppress a new question with a new ID.
const seenHelperEvents = new Map();
function claimHelperEvent(event,destination) {
  const delivery=event.webhookEventId;
  if(typeof delivery!=='string'||!delivery||delivery.length>128)return true;
  const id=destination+':'+delivery;
  const now=Date.now();
  if((seenHelperEvents.get(id)||0)>now)return false;
  for (const [key,until] of seenHelperEvents) {
    if(until>now&&seenHelperEvents.size<2048)break;
    seenHelperEvents.delete(key);
  }
  seenHelperEvents.set(id,now+20*60*1000);
  return true;
}
async function preparePrivateReply(event,destination,reply) {
  if(!['helper','selected-reply'].includes(reply.state?.flow)&&reply.route!=='welcome:cards')return true;
  if(!claimHelperEvent(event,destination))return false;
  if(reply.route==='helper:feedback'){
    const saved=await require('../lib/faq-insights').track(event,destination,reply);
    if(saved!==true)reply.messages=[require('../lib/helper-engine').feedbackAck(saved===false)];
  }
  return true;
}
async function trackUnanswered(event,destination,reply){
  if(reply.route==='helper:clarify'||reply.route==='helper:unknown')
    await require('../lib/faq-insights').track(event,destination,reply);
}
async function handleEvent(event, destination) {
  if (event?.source?.type==='user' && event.type==='message' && event.message?.type==='text' &&
      typeof event.message.text==='string' && require('../lib/oa604-routing').nativeKeyword(event.message.text)) {
    // Includes 估價 and 估價文件. Only 估價 + a search term belongs to the lookup handler.
    return null;
  }
  const pilotReply = await getPilotReply(event, destination);
  if (pilotReply) {
    if(!await preparePrivateReply(event,destination,pilotReply))return null;
    // Reply only to the initiating chat; shared chats receive public guide only.
    // Never push, broadcast or write case records.
    const result = await client.replyMessage(event.replyToken, pilotReply.messages);
    await trackUnanswered(event,destination,pilotReply);
    // Fixed UI categories only. Event counts are NOT distinct people, leads or revenue.
    console.info(JSON.stringify({ type: 'service_pilot_render', version: PILOT_VERSION,
      account: '@604gpqef', sourceType: event.source.type,
      flow: pilotReply.state?.flow || 'unavailable', step: pilotReply.state?.step || 'unavailable' }));
    return result;
  }
  if (event.type !== 'message' || event.message.type !== 'text') {
    return Promise.resolve(null);
  }

  const rawText = normalizeKeyword(event.message.text);

  if (rawText.length < 2) {
    return Promise.resolve(null);
  }

  try {
    if (rawText.startsWith('估價')) {
      return await handleEstimate(event, rawText);
    }

    if (rawText.startsWith('租屋') || rawText.startsWith('租金') || rawText.startsWith('查租')) {
      return await handleRent(event, rawText);
    }

    if (rawText.startsWith('💰試算')) {
      return await handleLoanDetail(event, rawText);
    }

    if(event.source?.type==='user')await require('../lib/faq-insights').track(event,destination,null);
    return Promise.resolve(null);

  } catch (error) {
    console.error('handleEvent error:', formatError(error));
    return client.replyMessage(event.replyToken, {
      type: 'text',
      text: '系統查詢暫時忙碌，請稍後再試一次。'
    });
  }
}

async function searchRealEstateRows(keyword) {
  const filter = buildIlikeOrFilter(keyword, ['address', 'notes']);
  if (!filter) return [];

  const cacheKey = `sale:${normalizeKeyword(keyword)}`;

  return withCache(cacheKey, async () => {
    const startedAt = Date.now();
    const { data, error } = await supabase
      .from('real_estate_transactions')
      .select('city,transaction_type,address,building_type,building_age,transaction_date,unit_price_sqm,unit_price_ping,notes')
      .or(filter)
      .limit(1000)
      .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS));

    if (error) {
      console.error('Sale query failed:', {
        keyword: keywordFingerprint(keyword),
        elapsedMs: Date.now() - startedAt,
        error: formatError(error)
      });
      throw error;
    }

    console.info('Sale query completed:', {
      keyword: keywordFingerprint(keyword),
      elapsedMs: Date.now() - startedAt,
      rows: (data || []).length
    });

    const seen = new Set();

    return (data || []).filter(row => {
      const key = `${row.address || ''}|${row.transaction_date || ''}|${row.unit_price_sqm || ''}|${row.building_type || ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  });
}

async function searchRentalRows(keyword) {
  const filter = buildIlikeOrFilter(keyword, ['address', 'notes', 'building_type', 'floor_info']);
  if (!filter) return [];

  const cacheKey = `rent:${normalizeKeyword(keyword)}`;

  return withCache(cacheKey, async () => {
    const startedAt = Date.now();
    const { data, error } = await supabase
      .from('rental_transactions')
      .select('city,transaction_type,address,building_type,total_rent,unit_rent_ping,total_area_sqm,floor_info,notes,transaction_date')
      .or(filter)
      .limit(1000)
      .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS));

    if (error) {
      console.error('Rental query failed:', {
        keyword: keywordFingerprint(keyword),
        elapsedMs: Date.now() - startedAt,
        error: formatError(error)
      });
      throw error;
    }

    console.info('Rental query completed:', {
      keyword: keywordFingerprint(keyword),
      elapsedMs: Date.now() - startedAt,
      rows: (data || []).length
    });

    const seen = new Set();

    return (data || []).filter(row => {
      const key = `${row.address || ''}|${row.transaction_date || ''}|${row.total_rent || ''}|${row.floor_info || ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  });
}

async function getCitywideRentalRows() {
  return withCache('rent:citywide:tainan', async () => {
    const { data, error } = await supabase
      .from('rental_transactions')
      .select('city,transaction_type,address,building_type,total_rent,unit_rent_ping,total_area_sqm,floor_info,notes,transaction_date')
      .eq('city', '台南市')
      .limit(2000)
      .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS));

    if (error) throw error;

    return data || [];
  });
}

async function handleEstimate(event, rawText) {
  const keyword = normalizeKeyword(rawText.replace(/^估價/, ''));

  if (!keyword) {
    return client.replyMessage(event.replyToken, {
      type: 'text',
      text: '請輸入：估價 路名或社區名\n例如：估價 北門路'
    });
  }

  const searchKeyword = await resolveDictionaryKeyword(keyword);

  const rows = (await searchRealEstateRows(searchKeyword))
    .filter(item => !isBadSample(item))
    .filter(item => toNumber(item.unit_price_sqm) > 0);

  if (rows.length === 0) {
    return client.replyMessage(event.replyToken, {
      type: 'text',
      text: `查無「${keyword}」附近足夠買賣行情資料。\n\n你可以改用：\n估價 北門路\n估價 府前路\n估價 中華東路`
    });
  }

  const groupMap = new Map();

  rows.forEach(item => {
    const buildingType = getDisplayBuildingType(item);
    const ageGroup = getAgeGroup(item);
    const key = `${buildingType}__${ageGroup}`;

    const unitPricePing = item.unit_price_ping
      ? toNumber(item.unit_price_ping)
      : toNumber(item.unit_price_sqm) * 3.30579;

    if (!Number.isFinite(unitPricePing) || unitPricePing <= 0) return;

    if (!groupMap.has(key)) {
      groupMap.set(key, {
        buildingType,
        ageGroup,
        count: 0,
        totalUnitPricePing: 0
      });
    }

    const group = groupMap.get(key);
    group.count += 1;
    group.totalUnitPricePing += unitPricePing;
  });

  const groups = Array.from(groupMap.values())
    .filter(group => group.count >= 2)
    .map(group => ({
      ...group,
      avgUnitPricePing: group.totalUnitPricePing / group.count
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  if (groups.length === 0) {
    return client.replyMessage(event.replyToken, {
      type: 'text',
      text: `「${keyword}」有資料，但有效樣本不足，暫不建議直接作為估價依據。`
    });
  }

  const bubbles = groups.map(group => createEstimateBubble(keyword, group));

  return client.replyMessage(event.replyToken, {
    type: 'flex',
    altText: `${keyword} 買賣行情`,
    contents: {
      type: 'carousel',
      contents: bubbles
    }
  });
}

function createEstimateBubble(keyword, group) {
  const avgWanPerPing = group.avgUnitPricePing / 10000;
  const avgText = avgWanPerPing.toFixed(1);

  const isPresale = group.ageGroup.includes('預售屋');
  const isLand = group.buildingType.includes('土地') || group.ageGroup.includes('土地');
  const color = isPresale ? '#e74c3c' : isLand ? '#8e44ad' : '#536DFE';

  return {
    type: 'bubble',
    size: 'kilo',
    body: {
      type: 'box',
      layout: 'vertical',
      contents: [
        {
          type: 'text',
          text: keyword,
          weight: 'bold',
          size: 'xl',
          wrap: true
        },
        {
          type: 'text',
          text: `${group.buildingType}｜${group.ageGroup}`,
          size: 'sm',
          color,
          weight: 'bold',
          margin: 'sm',
          wrap: true
        },
        {
          type: 'separator',
          margin: 'lg'
        },
        {
          type: 'box',
          layout: 'horizontal',
          margin: 'lg',
          contents: [
            {
              type: 'text',
              text: '有效樣本',
              size: 'sm',
              color: '#555555'
            },
            {
              type: 'text',
              text: `${group.count} 筆`,
              size: 'sm',
              weight: 'bold',
              align: 'end'
            }
          ]
        },
        {
          type: 'box',
          layout: 'horizontal',
          margin: 'md',
          contents: [
            {
              type: 'text',
              text: '平均單價',
              size: 'sm',
              color: '#555555'
            },
            {
              type: 'text',
              text: `約 ${avgText} 萬/坪`,
              size: 'sm',
              color: '#00B900',
              weight: 'bold',
              align: 'end'
            }
          ]
        }
      ]
    },
    footer: {
      type: 'box',
      layout: 'vertical',
      contents: [
        {
          type: 'button',
          style: 'primary',
          color,
          action: {
            type: 'message',
            label: isLand ? '土地資金試算' : '詳細核貸試算',
            text: `💰試算 ${keyword}_${group.buildingType}_${group.ageGroup}`
          }
        }
      ]
    }
  };
}

async function handleLoanDetail(event, rawText) {
  try {
    const content = rawText.replace(/^💰試算\s*/, '').trim();
    const parts = content.split('_');

    const keyword = parts[0];
    const targetType = parts[1];
    const targetAgeGroup = parts.slice(2).join('_');

    if (!keyword || !targetType || !targetAgeGroup) {
      return client.replyMessage(event.replyToken, {
        type: 'text',
        text: '試算格式錯誤，請重新從估價卡片點選試算。'
      });
    }

    const searchKeyword = await resolveDictionaryKeyword(keyword);

    const rows = (await searchRealEstateRows(searchKeyword))
      .filter(item => !isBadSample(item))
      .filter(item => toNumber(item.unit_price_sqm) > 0);

    let count = 0;
    let totalUnitPricePing = 0;

    rows.forEach(item => {
      const ageGroup = getAgeGroup(item);
      const buildingType = getDisplayBuildingType(item);

      const unitPricePing = item.unit_price_ping
        ? toNumber(item.unit_price_ping)
        : toNumber(item.unit_price_sqm) * 3.30579;

      if (buildingType === targetType && ageGroup === targetAgeGroup && unitPricePing > 0) {
        count += 1;
        totalUnitPricePing += unitPricePing;
      }
    });

    if (count === 0) {
      return client.replyMessage(event.replyToken, {
        type: 'text',
        text: '⚠️ 查無試算資料'
      });
    }

    const avgPricePingWan = totalUnitPricePing / count / 10000;
    const avgPricePingText = avgPricePingWan.toFixed(1);

    const totalEstimated = Math.round(avgPricePingWan * 35);
    const loan = Math.round(totalEstimated * 0.8);
    const downPayment = totalEstimated - loan;
    const monthlyIncome = (loan / 158).toFixed(1);

    const isPresale = targetAgeGroup.includes('預售屋');
    const isLand = targetType.includes('土地') || targetAgeGroup.includes('土地');
    const accentColor = isPresale ? '#e74c3c' : isLand ? '#8e44ad' : '#536DFE';

    const detailFlex = {
      type: 'flex',
      altText: `${keyword} 詳細試算`,
      contents: {
        type: 'bubble',
        header: {
          type: 'box',
          layout: 'vertical',
          backgroundColor: '#1c2833',
          contents: [
            {
              type: 'text',
              text: '宏國地政｜易丞地政',
              color: '#ffffff',
              weight: 'bold',
              size: 'md'
            },
            {
              type: 'text',
              text: isLand ? '土地成交前資金評估' : '不動產成交前評估系統',
              color: '#f1c40f',
              size: 'xs',
              margin: 'sm'
            }
          ]
        },
        body: {
          type: 'box',
          layout: 'vertical',
          contents: [
            {
              type: 'text',
              text: `📍 查詢標的（${targetType}）`,
              size: 'xs',
              color: '#888888'
            },
            {
              type: 'text',
              text: keyword,
              size: 'xxl',
              weight: 'bold',
              margin: 'sm',
              wrap: true
            },
            {
              type: 'text',
              text: targetAgeGroup,
              size: 'sm',
              color: accentColor,
              margin: 'xs',
              weight: 'bold',
              wrap: true
            },
            {
              type: 'separator',
              margin: 'lg'
            },
            {
              type: 'box',
              layout: 'horizontal',
              margin: 'lg',
              contents: [
                {
                  type: 'text',
                  text: '數據可信度',
                  size: 'sm',
                  color: '#555555'
                },
                {
                  type: 'text',
                  text: count >= 20 ? 'A級（高度可信）' : count >= 8 ? 'B級（可參考）' : 'C級（樣本偏少）',
                  size: 'sm',
                  color: count >= 20 ? '#00B900' : '#e67e22',
                  weight: 'bold',
                  align: 'end'
                }
              ]
            },
            {
              type: 'box',
              layout: 'horizontal',
              margin: 'md',
              contents: [
                {
                  type: 'text',
                  text: '均價（排除特例）',
                  size: 'sm',
                  color: '#555555'
                },
                {
                  type: 'text',
                  text: `約 ${avgPricePingText} 萬/坪`,
                  size: 'sm',
                  color: '#00B900',
                  weight: 'bold',
                  align: 'end'
                }
              ]
            },
            {
              type: 'separator',
              margin: 'lg'
            },
            {
              type: 'text',
              text: isLand ? '🏦 土地資金試算（以標準35坪計）' : '🏦 銀行核貸試算（以標準35坪計）',
              size: 'sm',
              weight: 'bold',
              margin: 'lg'
            },
            {
              type: 'box',
              layout: 'horizontal',
              margin: 'md',
              contents: [
                {
                  type: 'text',
                  text: '預估標的總價',
                  size: 'sm',
                  color: '#555555'
                },
                {
                  type: 'text',
                  text: `${totalEstimated} 萬`,
                  size: 'sm',
                  weight: 'bold',
                  align: 'end'
                }
              ]
            },
            {
              type: 'box',
              layout: 'horizontal',
              margin: 'md',
              contents: [
                {
                  type: 'text',
                  text: isLand ? '可貸估算（需個案）' : '銀行可貸（估8成）',
                  size: 'sm',
                  color: '#555555'
                },
                {
                  type: 'text',
                  text: `${loan} 萬`,
                  size: 'sm',
                  color: '#3498db',
                  weight: 'bold',
                  align: 'end'
                }
              ]
            },
            {
              type: 'box',
              layout: 'horizontal',
              margin: 'md',
              contents: [
                {
                  type: 'text',
                  text: '需準備自備款',
                  size: 'sm',
                  color: '#555555'
                },
                {
                  type: 'text',
                  text: `${downPayment} 萬`,
                  size: 'sm',
                  color: '#e67e22',
                  weight: 'bold',
                  align: 'end'
                }
              ]
            },
            {
              type: 'box',
              layout: 'horizontal',
              margin: 'lg',
              backgroundColor: '#f4f6f7',
              cornerRadius: 'md',
              paddingAll: 'md',
              contents: [
                {
                  type: 'text',
                  text: isLand ? '💡 土地貸款需看分區、臨路、使用現況' : '💡 建議月收入達',
                  size: 'sm',
                  color: '#555555',
                  wrap: true
                },
                {
                  type: 'text',
                  text: isLand ? '需專案評估' : `${monthlyIncome} 萬以上`,
                  size: 'sm',
                  color: '#e74c3c',
                  weight: 'bold',
                  align: 'end',
                  wrap: true
                }
              ]
            }
          ]
        },
        footer: {
          type: 'box',
          layout: 'vertical',
          contents: [
            {
              type: 'button',
              style: 'primary',
              color: accentColor,
              action: {
                type: 'message',
                label: isLand ? '洽詢土地資金與開發評估' : '條件符合？洽詢專屬方案',
                text: isLand ? '我想諮詢土地資金與開發評估' : '我想洽詢房貸專案'
              }
            }
          ]
        }
      }
    };

    return client.replyMessage(event.replyToken, detailFlex);

  } catch (error) {
    console.error('loan detail error:', error);
    return client.replyMessage(event.replyToken, {
      type: 'text',
      text: '試算發生錯誤，請稍後再試。'
    });
  }
}

function createRentFlex(keyword, rows, options = {}) {
  const isFallback = options.isFallback || false;

  let totalRent = 0;
  let minRent = Infinity;
  let maxRent = 0;

  let totalRentPing = 0;
  let rentPingCount = 0;

  const typeMap = new Map();

  rows.forEach(item => {
    const rent = toNumber(item.total_rent);

    if (rent <= 0) return;

    totalRent += rent;
    minRent = Math.min(minRent, rent);
    maxRent = Math.max(maxRent, rent);

    const rentPing = toNumber(item.unit_rent_ping);

    if (rentPing > 0 && rentPing < 10000) {
      totalRentPing += rentPing;
      rentPingCount += 1;
    }

    const type = item.building_type || '類型不詳';
    typeMap.set(type, (typeMap.get(type) || 0) + 1);
  });

  const avgRent = Math.round(totalRent / rows.length);
  const avgRentPing = rentPingCount > 0 ? Math.round(totalRentPing / rentPingCount) : 0;

  const topTypes = Array.from(typeMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([type, count]) => `${type} ${count}筆`)
    .join('、');

  const title = isFallback ? '台南市整體租金參考' : keyword;
  const subtitle = isFallback
    ? `查無「${keyword}」精準樣本，先提供本期台南市整體租賃行情`
    : '內政部實價登錄租賃資料';

  return {
    type: 'flex',
    altText: `${keyword} 租屋行情`,
    contents: {
      type: 'bubble',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#1c2833',
        contents: [
          {
            type: 'text',
            text: '宏國地政｜易丞地政',
            color: '#ffffff',
            weight: 'bold',
            size: 'md'
          },
          {
            type: 'text',
            text: '租屋租金行情查詢',
            color: '#f1c40f',
            size: 'xs',
            margin: 'sm'
          }
        ]
      },
      body: {
        type: 'box',
        layout: 'vertical',
        contents: [
          {
            type: 'text',
            text: '📍 查詢區域 / 路段',
            size: 'xs',
            color: '#888888'
          },
          {
            type: 'text',
            text: title,
            size: 'xxl',
            weight: 'bold',
            margin: 'sm',
            wrap: true
          },
          {
            type: 'text',
            text: subtitle,
            size: 'xs',
            color: isFallback ? '#e67e22' : '#536DFE',
            margin: 'sm',
            wrap: true
          },
          {
            type: 'separator',
            margin: 'lg'
          },
          {
            type: 'box',
            layout: 'horizontal',
            margin: 'lg',
            contents: [
              {
                type: 'text',
                text: '有效樣本',
                size: 'sm',
                color: '#555555'
              },
              {
                type: 'text',
                text: `${rows.length} 筆`,
                size: 'sm',
                weight: 'bold',
                align: 'end'
              }
            ]
          },
          {
            type: 'box',
            layout: 'horizontal',
            margin: 'md',
            contents: [
              {
                type: 'text',
                text: '平均租金',
                size: 'sm',
                color: '#555555'
              },
              {
                type: 'text',
                text: `約 ${avgRent.toLocaleString()} 元/月`,
                size: 'sm',
                color: '#00B900',
                weight: 'bold',
                align: 'end'
              }
            ]
          },
          {
            type: 'box',
            layout: 'horizontal',
            margin: 'md',
            contents: [
              {
                type: 'text',
                text: '每坪租金',
                size: 'sm',
                color: '#555555'
              },
              {
                type: 'text',
                text: avgRentPing > 0 ? `約 ${avgRentPing.toLocaleString()} 元/坪` : '資料不足',
                size: 'sm',
                color: '#00B900',
                weight: 'bold',
                align: 'end'
              }
            ]
          },
          {
            type: 'box',
            layout: 'horizontal',
            margin: 'md',
            contents: [
              {
                type: 'text',
                text: '租金範圍',
                size: 'sm',
                color: '#555555'
              },
              {
                type: 'text',
                text: `${minRent.toLocaleString()}～${maxRent.toLocaleString()} 元`,
                size: 'sm',
                weight: 'bold',
                align: 'end',
                wrap: true
              }
            ]
          },
          {
            type: 'text',
            text: topTypes ? `常見類型：${topTypes}` : '常見類型：資料不足',
            size: 'xs',
            color: '#888888',
            wrap: true,
            margin: 'lg'
          },
          {
            type: 'box',
            layout: 'vertical',
            margin: 'lg',
            backgroundColor: '#f4f6f7',
            cornerRadius: 'md',
            paddingAll: 'md',
            contents: [
              {
                type: 'text',
                text: isFallback
                  ? '提醒：這是台南市整體租賃參考，不代表該路段精準行情。若要精準判斷，建議改用路名或社區名稱。'
                  : '提醒：租金行情會受屋況、家具家電、管理費、車位、樓層與裝潢影響，建議作為初步參考。',
                size: 'xs',
                color: '#555555',
                wrap: true
              }
            ]
          }
        ]
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        contents: [
          {
            type: 'button',
            style: 'primary',
            color: '#00B900',
            action: {
              type: 'message',
              label: '我想諮詢租賃或買賣規劃',
              text: '我想諮詢租賃或買賣規劃'
            }
          }
        ]
      }
    }
  };
}

async function handleRent(event, rawText) {
  const keyword = normalizeKeyword(rawText.replace(/^(租屋|租金|查租)/, ''));

  if (!keyword) {
    return client.replyMessage(event.replyToken, {
      type: 'text',
      text: '請輸入：租屋 路名或行政區\n例如：租屋 北門路\n也可以輸入：租金 安南區'
    });
  }

  const searchKeyword = await resolveDictionaryKeyword(keyword);

  let rows = (await searchRentalRows(searchKeyword))
    .filter(item => !isBadSample(item))
    .filter(item => toNumber(item.total_rent) > 0)
    .filter(item => toNumber(item.total_rent) < 500000);

  if (rows.length === 0) {
    const citywideRows = (await getCitywideRentalRows())
      .filter(item => !isBadSample(item))
      .filter(item => toNumber(item.total_rent) > 0)
      .filter(item => toNumber(item.total_rent) < 500000);

    if (citywideRows.length > 0) {
      return client.replyMessage(event.replyToken, createRentFlex(keyword, citywideRows, {
        isFallback: true
      }));
    }

    return client.replyMessage(event.replyToken, {
      type: 'text',
      text: `查無「${keyword}」附近足夠租屋行情資料。\n\n你可以改用：\n租屋 東區\n租金 安南區\n租屋 北門路`
    });
  }

  return client.replyMessage(event.replyToken, createRentFlex(keyword, rows));
}

module.exports = app;
module.exports.__test = {
  buildKeywordVariants,
  buildIlikeOrFilter,
  normalizeKeyword,
  safeKeywordForOr
};
