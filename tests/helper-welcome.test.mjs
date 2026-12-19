import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { buildWelcomeReply, routeEvent } from '../lib/flow-router.mjs';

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

function cards(reply) {
  const flex = reply.messages.find(message => message.type === 'flex');
  assert.ok(flex);
  return flex.contents.type === 'carousel' ? flex.contents.contents : [flex.contents];
}

test('official welcome adds one in-card helper entry without replacing existing actions', () => {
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
  assert.ok(firstCard.body.contents.some(item => item.contents?.some?.(child => child?.text === '地政小幫手')));
  assert.match(JSON.stringify(firstCard), /選主題或直接打字/);
  assert.ok(Buffer.byteLength(JSON.stringify(flex)) <= 50 * 1024);
  for (const card of cards(reply)) assert.ok(Buffer.byteLength(JSON.stringify(card)) <= 30 * 1024);

  const original = routeEvent({
    type: 'message', source: { type: 'user' }, message: { type: 'text', text: '宏國服務體驗' },
  }, { account: '@604gpqef' });
  assert.equal(postbacks(original.messages[0]).some(action => action.data === 'hghelp:v1:home'), false);
});

test('helper welcome entry is scoped to the official OA and hides when disabled', () => {
  const enabled = buildWelcomeReply({ account: '@604gpqef' });
  const enabledGreeting = enabled.messages[0];
  for (const account of ['@528scwxf', '@375umdzq']) {
    const other = buildWelcomeReply({ account });
    assert.equal(postbacks(other.messages[1]).some(action => action.data === 'hghelp:v1:home'), false, account);
  }

  const wasEnabled = helperConfig.enabled;
  helperConfig.enabled = false;
  try {
    const disabled = buildWelcomeReply({ account: '@604gpqef' });
    assert.deepEqual(disabled.messages[0], enabledGreeting);
    assert.equal(postbacks(disabled.messages[1]).some(action => action.data === 'hghelp:v1:home'), false);
  } finally {
    helperConfig.enabled = wasEnabled;
  }
});
