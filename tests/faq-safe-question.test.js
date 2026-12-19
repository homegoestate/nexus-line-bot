'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { safeQuestion } = require('../lib/faq-safe-question');

test('keeps concise, domain-specific unanswered questions and removes polite prefixes', () => {
  const cases = [
    ['共有土地如何分割？', '共有土地如何分割？'],
    ['請問土地可以分割嗎？', '土地可以分割嗎？'],
    ['房屋可以信託嗎？', '房屋可以信託嗎？'],
    ['農地如何分割？', '農地如何分割？'],
    ['房屋租賃公證要帶什麼？', '房屋租賃公證要帶什麼？'],
    ['我想買房和賣房', '買房、賣房'],
    ['想問土地分割要準備什麼文件', '土地分割要準備什麼文件？'],
    ['請問繼承房屋要辦哪些手續？', '繼承房屋要辦哪些手續？'],
    ['小幫手：請問土地可以分割嗎？', '土地可以分割嗎？'],
    ['您好，房子可以辦理信託嗎？謝謝', '房屋可以辦理信託嗎？']
  ];
  for (const [input, expected] of cases) assert.equal(safeQuestion(input), expected, input);
});

test('returns only a short Han-question vocabulary result', () => {
  const result = safeQuestion('請問農業用地和共有土地要準備哪些資料？');
  assert.equal(result, '農地、共有土地要準備哪些文件？');
  assert.match(result, /^[\p{Script=Han}？、]+$/u);
  assert.ok(Array.from(result).length >= 4 && Array.from(result).length <= 60);
});

test('drops identity, address, progress, appointment, transcript and chat content', () => {
  const blocked = [
    '王小明共有土地如何分割？',
    '請問台南市中西區土地可以分割嗎？',
    '請問土地分割案件進度到哪裡？',
    '我的房屋可以信託嗎？',
    '請問土地分割要打給我嗎？',
    '明天方便約在事務所嗎？',
    '這是群組摘要：大家想問土地分割、房屋信託',
    '你好，謝謝你',
    '請問土地分割帳號123456怎麼辦？',
    '請問土地分割 A123456789 怎麼辦？',
    '交屋',
    '小幫手 交屋'
  ];
  for (const input of blocked) assert.equal(safeQuestion(input), null, input);
});

test('does not retain reserved or original keywords', () => {
  const config = {
    reserved: ['自訂原關鍵字'],
    items: [{ keyword: '土地分割' }]
  };
  assert.equal(safeQuestion('自訂原關鍵字', config), null);
  assert.equal(safeQuestion('土地分割？', config), null);
  assert.equal(safeQuestion('小幫手 土地分割？', config), null);
  assert.equal(safeQuestion('請問土地分割要準備什麼文件？', config), '土地分割要準備什麼文件？');
});

test('rejects malformed, generic, overlong or incompletely segmented input', () => {
  assert.equal(safeQuestion(null), null);
  assert.equal(safeQuestion('請問土地分割\n房屋信託？'), null);
  assert.equal(safeQuestion('請問火星土地可以分割嗎？'), null);
  assert.equal(safeQuestion('請問土地可以分割嗎？abc'), null);
  assert.equal(safeQuestion('請問土地可以分割嗎？'.repeat(20)), null);
  assert.equal(safeQuestion('請問土地？'), null);
  assert.equal(safeQuestion('請問一下'), null);
});
