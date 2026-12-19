'use strict';

// This module deliberately keeps a small, closed vocabulary.  It is used for
// aggregate FAQ discovery only; it must never become a transcript or a place
// to retain a customer's identifying details.
const oa = require('./oa604-routing');

const DOMAIN_TERMS = Object.freeze([
  '不動產', '房屋', '房子', '房產', '建物', '土地', '農地', '建地', '共有土地', '共有物', '共有',
  '買房', '買屋', '購屋', '購房', '賣房', '賣屋', '售屋', '買賣', '交易',
  '租賃', '租屋', '租約', '租金', '房租', '出租', '承租', '出租人', '承租人', '租賃契約',
  '信託', '信託登記', '塗銷信託', '分割', '土地分割', '共有物分割', '合併', '土地合併',
  '繼承', '遺產', '遺產分割', '贈與', '贈予', '夫妻贈與', '繼承房屋', '繼承土地',
  '過戶', '移轉登記', '登記', '保存登記', '預告登記', '地籍', '產權', '權狀', '印鑑',
  '抵押權', '塗銷', '房貸', '貸款', '銀行貸款', '首購', '對保', '鑑價', '估價', '利率', '利息',
  '自備款', '頭期款', '履約保證', '履保', '簽約', '交屋', '點交', '稅務', '稅', '地價稅',
  '房屋稅', '契稅', '贈與稅', '遺產稅', '房地合一', '房地合一稅', '財產交易所得',
  '建案', '預售屋', '建設公司', '管委會', '地政', '地政士', '代書', '公證', '租賃公證',
  '公證人', '買方', '賣方', '買受人', '出賣人', '應有部分', '持分', '共有權', '所有權',
  '所有人', '使用權', '地上權', '役權', '供役地', '需役地', '不動產役權', '地役權',
  '稅籍', '地籍異動', '房貸壽險', '代償', '增加擔保物', '擔保物', '追加設定', '抵押權設定',
  '申報', '報稅', '契約', '合約', '合同', '費用', '服務費', '代書費', '公證費', '稅費',
  '文件', '資料', '證件', '應備文件', '準備文件', '銀行'
]);

const QUESTION_TERMS = Object.freeze([
  '請問', '詢問', '如何', '怎麼', '怎樣', '怎麼辦', '怎麼做', '什麼', '哪些', '哪一些', '哪種',
  '哪一種', '哪裡', '哪邊', '多少', '是否', '能否', '能不能', '可否', '可不可以', '可以', '嗎', '呢',
  '有沒有', '有什麼', '有哪些', '要不要', '需不需要', '需要', '要', '準備', '帶', '辦', '辦理',
  '手續', '流程', '程序', '方式', '方法', '條件', '資格', '規定', '限制', '注意', '注意事項', '原因',
  '申請', '申辦', '如何辦理', '怎麼辦理', '可以嗎', '要帶', '要準備', '要辦', '要辦理', '需要什麼',
  '需要哪些', '辦什麼', '辦哪些', '計算', '估算', '試算', '收費', '幾成', '多少錢',
  '要多久','多久','多長時間','時間','幾天','幾週','幾個月','工作天','天數','最快','大概','通常','一般',
  '可不可以','是不是','怎辦','要付','負擔','證明','委託','代理','代辦','委託書','公同共有','分別共有',
  '預售','換約','解約','融資','增貸','轉貸','轉增貸','重劃','共有物','分管協議','農舍','地目','界址',
  '鑑界','申請鑑界','謄本','補發','遺失','變更','申請書','分算','費率','要繳','怎麼算','規費','需要嗎',
  '蓋','蓋房','興建','申設','建築','增建','改建','改成','改為','住宅','自用住宅','自用','工業用地','農業區',
  '農用證明','農舍','查封','假扣押','解除','撤銷','分戶','合建','危老','都更','停車位','車位','公設',
  '公寓','大樓','透天','老屋','違建','漏水','瑕疵','屋況','保固','修繕','共有部分','專有部分','社區',
  '管理費','水電','瓦斯','土地增值稅','土地使用分區','分區','容積率','建蔽率','重購退稅','退稅','免稅',
  '誰','負責','出','繳','繳納','收取','支付','算','算嗎','有','是','什麼意思','怎麼看','差別','差在哪裡',
  '委任','人在國外','海外','國外','本人','到場','親自','代簽','委託辦理','調閱','調查','處理','先','後'
]);

const SAFE_TERMS = Object.freeze([...new Set([...DOMAIN_TERMS, ...QUESTION_TERMS])]);
const CORE_TERMS = new Set([
  '不動產', '房屋', '房子', '房產', '建物', '土地', '農地', '建地', '共有土地', '共有物', '共有',
  '買房', '買屋', '購屋', '購房', '賣房', '賣屋', '售屋', '買賣', '交易', '租賃', '租屋', '租約',
  '租金', '房租', '出租', '承租', '租賃契約', '信託', '分割', '土地分割', '共有物分割', '合併',
  '土地合併', '繼承', '遺產', '遺產分割', '贈與', '贈予', '過戶', '登記', '地籍', '產權', '權狀',
  '抵押權', '塗銷', '房貸', '貸款', '銀行貸款', '首購', '對保', '鑑價', '估價', '自備款',
  '頭期款', '履約保證', '履保', '簽約', '交屋', '點交', '稅務', '稅', '地價稅', '房屋稅', '契稅',
  '贈與稅', '遺產稅', '房地合一', '房地合一稅', '建案', '預售屋', '建設公司', '管委會', '地政',
  '地政士', '代書', '公證', '租賃公證', '公證人', '應有部分', '持分', '共有權', '所有權', '地上權',
  '役權', '供役地', '需役地', '地役權', '房貸壽險', '擔保物', '抵押權設定', '代書費', '公證費',
  '繼承房屋', '繼承土地', '信託登記',
  '塗銷信託', '土地分割', '共有物分割', '租賃公證', '銀行貸款', '預告登記', '保存登記',
  '房地合一', '房地合一稅', '財產交易所得', '房貸壽險', '抵押權設定',
  '鑑界','謄本','農舍','增貸','轉貸','重劃','夫妻贈與','地籍異動','分管協議','地目','合建','農用證明',
  '建築','建蔽率','容積率','重購退稅','土地增值稅','公設','土地使用分區','違建','農業區','都更','危老',
  '老屋','漏水','車位','停車位','出租人','承租人','抵押權設定','公同共有','分別共有','預售屋'
]);

const TOKEN_LIST = [...SAFE_TERMS].sort((a, b) => b.length - a.length);
const PREFIXES = Object.freeze([
  ['地政小幫手', 'none'], ['小幫手', 'none'], ['不好意思', 'none'], ['您好', 'none'], ['你好', 'none'],
  ['哈囉', 'none'], ['嗨', 'none'], ['請問一下', 'question'], ['請問', 'question'], ['想請教', 'question'],
  ['請教', 'question'], ['我想詢問', 'question'], ['我想請問', 'question'], ['我想問一下', 'question'],
  ['我想問', 'question'], ['想詢問', 'question'], ['想請問', 'question'], ['想問一下', 'question'],
  ['想問', 'question'], ['我想了解', 'question'], ['想了解', 'question'], ['我想知道', 'question'],
  ['想知道', 'question'], ['我要詢問', 'question'], ['我要請問', 'question'], ['我要問', 'question'],
  ['我要了解', 'question'], ['我要知道', 'question'], ['我想要', 'intent'], ['我想', 'intent'], ['我要', 'intent']
]);

const UNSAFE = /(?:進度|案件|案號|查詢碼|辦到哪|辦好了嗎|收到|回覆|回電|打給|電話|手機|地址|門牌|身分證|身份證|帳號|賬號|信用卡|密碼|驗證碼|個人資料|個資|姓名|名字|聯絡|群組|群聊|摘要|對話|聊天|紀錄|記錄|附件|照片|影片|檔案|預約|約定|約在|碰面|見面|到場|方便|有空|改期|取消|明天|今天|後天|星期|週|幾點|何時|上次|昨天|前天|剛剛|剛才|我的案件|我的貸款|我的房貸|我的過戶|我的房子|我的土地|這件|那件|已經|目前|現在|我有|我已|我在|我住|我家|我們|以上|另外|順便|大家|統計)/u;
const QUESTION_SIGNAL = /(?:如何|怎麼|怎樣|什麼|哪些|哪一些|哪種|哪一種|哪裡|哪邊|多少|是否|能否|能不能|可否|可不可以|可以嗎|有沒有|要不要|需不需要|要帶|要準備|要辦|要辦理|需要|嗎|呢)/u;
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;
const INPUT_ALLOWED = /^[\p{Script=Han}\s?？,，、。！!：:；;~～]*$/u;
const OUTPUT_ALLOWED = /^[\p{Script=Han}？、]+$/u;

function compact(value) {
  return value.normalize('NFKC').replace(/[\s?？,，、。！!：:；;~～]/gu, '').toLowerCase();
}

function isOriginalKeyword(value, config, account) {
  const key = compact(value);
  if (!key) return false;
  try {
    const rules = Array.isArray(config?.reserved) ? config : undefined;
    if (oa.nativeKeyword(value, rules, account) || oa.nativeKeyword(key, rules, account)) return true;
  } catch (_) {
    // A malformed optional config must not make this safety filter throw.
  }
  const originals = [];
  if (Array.isArray(config?.reserved)) originals.push(...config.reserved.filter(s => typeof s === 'string'));
  if (Array.isArray(config?.items)) {
    for (const item of config.items) if (typeof item?.keyword === 'string' && item.keyword) originals.push(item.keyword);
  }
  return originals.some(item => compact(item) === key);
}

function stripPrefix(value) {
  let body = value;
  let question = false;
  let intent = false;
  for (let count = 0; count < 8; count += 1) {
    body = body.replace(/^[\s，,、：:？?!！]+/u, '');
    const found = PREFIXES.find(([prefix]) => body.startsWith(prefix));
    if (!found) break;
    body = body.slice(found[0].length);
    question ||= found[1] === 'question';
    intent ||= found[1] === 'intent';
  }
  return { body, question, intent };
}

function normalizeBody(value) {
  let body = value
    .replace(/[?？]/gu, '')
    .replace(/[，,]/gu, '、')
    .replace(/(?:以及|跟|和|(?<!贈)與|及)/gu, '、')
    .replace(/購買房屋|購買房子|買房子|買屋|購屋|購房/gu, '買房')
    .replace(/出售房屋|賣房子|賣屋|售屋/gu, '賣房')
    .replace(/房屋子|房子/gu, '房屋')
    .replace(/農業用地|耕地/gu, '農地')
    .replace(/交房|點交/gu, '交屋')
    .replace(/移轉登記/gu, '過戶')
    .replace(/應備資料|應備證件|備件|證件|資料|文書/gu, '文件')
    .replace(/哪一些/gu, '哪些')
    .replace(/怎麼樣|怎樣/gu, '怎麼')
    .replace(/有什麼/gu, '什麼')
    .replace(/有哪些/gu, '哪些')
    .replace(/有沒有/gu, '是否')
    .replace(/的/gu, '')
    .replace(/\s+/gu, '')
    .replace(/[、]+/gu, '、')
    .replace(/^、|、$/gu, '')
    .replace(/[，,、\s]*(?:謝謝(?:您)?|感謝(?:您)?)$/u, '')
    .replace(/[、]+/gu, '、')
    .replace(/^、|、$/gu, '');
  return body;
}

function tokenize(part) {
  const chars = Array.from(part);
  const memo = new Array(chars.length + 1);
  memo[chars.length] = [];
  for (let i = chars.length - 1; i >= 0; i -= 1) {
    for (const token of TOKEN_LIST) {
      const tokenChars = Array.from(token);
      if (i + tokenChars.length > chars.length) continue;
      let matches = true;
      for (let j = 0; j < tokenChars.length; j += 1) {
        if (chars[i + j] !== tokenChars[j]) {
          matches = false;
          break;
        }
      }
      if (matches && memo[i + tokenChars.length] !== undefined) {
        memo[i] = [token, ...memo[i + tokenChars.length]];
        break;
      }
    }
  }
  return memo[0];
}

function safeQuestion(text, config, account) {
  if (typeof text !== 'string' || text.length === 0 || text.length > 240) return null;
  const source = text.normalize('NFKC').trim();
  if (!source || source.length > 240 || CONTROL.test(source) || !INPUT_ALLOWED.test(source) || /[A-Za-z0-9]/u.test(source)) return null;
  if (UNSAFE.test(source)) return null;
  const hadQuestionMark = /[?？]/u.test(source);
  const stripped = stripPrefix(source);
  let body = stripped.body.trim();
  if (!body || /[。！!：:；;~～]/u.test(body)) return null;
  if (isOriginalKeyword(source, config, account) || isOriginalKeyword(body, config, account)) return null;
  try {
    const oaConfig = Array.isArray(config?.reserved) ? config : undefined;
    if (!oa.directEligible(body, oaConfig, account)) return null;
  } catch (_) {
    return null;
  }
  if (UNSAFE.test(body)) return null;

  const canonical = normalizeBody(body);
  if (!canonical || canonical.length > 120 || !/^[\p{Script=Han}、]+$/u.test(canonical)) return null;
  const parts = canonical.split('、').filter(Boolean);
  if (!parts.length || parts.length > 3) return null;
  const tokens = [];
  for (const part of parts) {
    const segmented = tokenize(part);
    if (!segmented) return null;
    tokens.push(...segmented);
  }
  const domainHits = tokens.filter(token => CORE_TERMS.has(token));
  if (!domainHits.length) return null;

  const queryLike = hadQuestionMark || stripped.question || QUESTION_SIGNAL.test(canonical) || /多久|幾天|幾週|幾個月/.test(canonical) ||
    (stripped.intent && parts.length > 1 && domainHits.length > 1);
  if (!queryLike) return null;

  let result = parts.join('、');
  if (hadQuestionMark || stripped.question || QUESTION_SIGNAL.test(canonical) || /多久|幾天|幾週|幾個月/.test(canonical)) result += '？';
  const size = Array.from(result).length;
  if (size < 4 || size > 60 || !OUTPUT_ALLOWED.test(result)) return null;
  return result;
}

module.exports = { safeQuestion };
