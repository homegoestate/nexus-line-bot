import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { buildWelcomeReply, routeEvent } from '../lib/flow-router.mjs';
import { expectedWelcomeActions } from './helpers/anxin-discovery.mjs';

const require = createRequire(import.meta.url);
const helperConfig = require('../lib/helper-604.json');

function walk(value, visit) {
  if (!value || typeof value !== 'object') return;
  visit(value);
  Object.values(value).forEach(child => walk(child, visit));
}

function postbacks(value) {
  const found = [];
  walk(value, node => {
    if (node.type === 'postback' && node.data) found.push(node);
  });
  return found;
}

function interactiveActions(value) {
  const found = [];
  walk(value, node => {
    if (!['postback', 'uri', 'message'].includes(node.type) || !node.label) return;
    const action = { type: node.type, label: node.label };
    for (const key of ['data', 'uri', 'text', 'displayText']) if (node[key] !== undefined) action[key] = node[key];
    found.push(action);
  });
  return found;
}

function cards(reply) {
  const flex = reply.messages.find(message => message.type === 'flex');
  assert.ok(flex);
  return flex.contents.type === 'carousel' ? flex.contents.contents : [flex.contents];
}

test('official welcome leads with a compact helper button and retains home actions', () => {
  assert.equal(helperConfig.enabled, true, 'fixture must exercise the enabled helper');
  const reply = buildWelcomeReply({ account: '@604gpqef' });
  assert.equal(reply.messages.length, 2);
  assert.equal(reply.messages[0].type, 'text');
  assert.match(reply.messages[0].text, /下方.*卡片/);

  const flex = reply.messages[1];
  const helper = postbacks(flex).filter(action => action.data === 'hghelp:v1:home');
  assert.equal(helper.length, 1);
  assert.deepEqual(helper[0], {
    type: 'postback',
    label: '開啟地政小幫手',
    data: 'hghelp:v1:home',
  });
  const firstCard = cards(reply)[0];
  assert.equal(firstCard.body.contents.some(item => item.type === 'box'), false, 'welcome body has no stacked panels');
  assert.match(JSON.stringify(firstCard), /選主題或直接打字/);
  assert.deepEqual(firstCard.footer.contents[0].contents[0].action, helper[0]);
  assert.ok(firstCard.footer.contents.length >= 2);
  assert.ok(firstCard.footer.contents.slice(1).every(row => row.layout === 'horizontal'));
  const fallback = cards(reply).length === 2;
  assert.deepEqual(firstCard.footer.contents.map(row => row.contents.length), fallback ? [1,2,3] : [1,2,2]);
  if (fallback) assert.deepEqual(firstCard.footer.contents[2].contents.map(button => button.action.label), ['買房','賣房','房貸']);
  for (const row of firstCard.footer.contents.slice(1)) {
    for (const button of row.contents) assert.equal(button.flex, 1);
  }
  for (const card of cards(reply)) {
    assert.equal(card.body.contents.length, 2, 'each compact card has one short subtitle');
    assert.equal(card.footer.contents.length, 3, 'each compact card has three button rows');
  }
  const original = routeEvent({
    type: 'message', source: { type: 'user' }, message: { type: 'text', text: '宏國服務體驗' },
  }, { account: '@604gpqef' });
  assert.deepEqual(
    interactiveActions(flex),
    expectedWelcomeActions(interactiveActions(original.messages[0])),
  );
  assert.ok(Buffer.byteLength(JSON.stringify(flex)) <= 50 * 1024);
  for (const card of cards(reply)) assert.ok(Buffer.byteLength(JSON.stringify(card)) <= 30 * 1024);
  assert.equal(postbacks(original.messages[0]).some(action => action.data === 'hghelp:v1:home'), false);
});

test('helper welcome entry is scoped to the official OA and hides when disabled', () => {
  const enabled = buildWelcomeReply({ account: '@604gpqef' });
  const enabledGreeting = enabled.messages[0];
  for (const account of ['@528scwxf', '@375umdzq']) {
    const other = buildWelcomeReply({ account });
    assert.equal(postbacks(other.messages[1]).some(action => action.data === 'hghelp:v1:home'), false, account);
    assert.deepEqual(
      interactiveActions(other.messages[1]),
      interactiveActions(routeEvent({ type: 'message', message: { type: 'text', text: '宏國服務體驗' } }, { account }).messages[0]),
      account,
    );
  }

  const wasEnabled = helperConfig.enabled;
  helperConfig.enabled = false;
  try {
    const disabled = buildWelcomeReply({ account: '@604gpqef' });
    assert.deepEqual(disabled.messages[0], enabledGreeting);
    assert.equal(postbacks(disabled.messages[1]).some(action => action.data === 'hghelp:v1:home'), false);
    assert.match(JSON.stringify(disabled.messages[1]), /逛安心城/);
    assert.match(JSON.stringify(disabled.messages[1]), /台南房產地圖/);
  } finally {
    helperConfig.enabled = wasEnabled;
  }
});

test('official active rollout keeps three cards aligned without narrow long labels', () => {
  const keys = ['HG_NATIVE_PUBLIC_604GPQEF_ENABLED', 'HG_NATIVE_TEST_604GPQEF_ENABLED'];
  const previous = keys.map(key => process.env[key]);
  keys.forEach(key => { process.env[key] = 'true'; });
  try {
    const reply = buildWelcomeReply({ account: '@604gpqef' });
    const rendered = cards(reply);
    assert.equal(rendered.length, 3);
    assert.deepEqual(rendered.map(card => card.body.contents[0].text), ['服務導覽', '買賣與房貸', '傳承、土地與交屋']);
    assert.deepEqual(rendered.map(card => card.body.contents.length), [2, 2, 2]);
    assert.deepEqual(rendered.map(card => card.footer.contents.length), [3, 3, 3]);
    assert.deepEqual(rendered[0].footer.contents.map(row => row.contents.length), [1, 2, 2]);
    assert.deepEqual(rendered.slice(1).map(card => card.footer.contents.map(row => row.contents.length)), [[1, 1, 2], [1, 1, 1]]);
    assert.deepEqual(rendered[1].footer.contents[2].contents.map(button => button.action), [
      { type: 'postback', label: '房貸準備', data: 'hgpilot:v1:loan' },
      { type: 'postback', label: '貸款收入證明', data: 'hgchat:v2:finance' },
    ]);
    assert.deepEqual(interactiveActions(rendered[0]), [
      { type: 'postback', label: '開啟地政小幫手', data: 'hghelp:v1:home' },
      { type: 'uri', label: '逛安心城', uri: 'https://homegoestate.github.io/anxin-city/' },
      { type: 'uri', label: '台南房產地圖', uri: 'https://homegoestate.github.io/tainan-map/' },
      { type: 'postback', label: '開啟服務導覽', data: 'hgchat:v2:home' },
      { type: 'postback', label: '交易流程', data: 'hgchat:v2:process' },
    ]);
  } finally {
    keys.forEach((key, index) => {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    });
  }
});
