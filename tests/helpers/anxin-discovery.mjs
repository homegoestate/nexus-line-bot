// Fixed review fixture, independent of the production builder. Historical tests
// remove only this exact approved addition; any changed/foreign URI remains.
export const expectedPanel = {
  type: 'box', layout: 'vertical', spacing: 'sm', margin: 'md',
  paddingAll: '12px', backgroundColor: '#F0F9FB', cornerRadius: '8px',
  contents: [
    { type: 'text', text: '安心城｜從你的選擇開始', size: 'sm', weight: 'bold', color: '#124F7A', wrap: true },
    { type: 'text', text: '首購、換屋、賣屋、傳承，先做選擇，再看差別', size: 'sm', color: '#203C51', wrap: true },
    { type: 'button', style: 'primary', color: '#087F78', height: 'sm',
      action: { type: 'uri', label: '房產選擇先試試', uri: 'https://homegoestate.github.io/anxin-city/' } },
  ],
};
export const priorWelcomeParagraph = '🧭【服務導覽】\n點選下方第一張卡片「開啟服務導覽」，查看交易流程、貸款收入證明與官方六項服務；左右滑動仍可選買賣、傳承、土地與新屋主登錄。';
export const expectedWelcomeParagraph = '🏡 下方第一張卡片，有兩個工具可以先試試。\n「逛安心城」跟著小安體驗買房、換屋、賣屋與傳承。\n「台南房產地圖」輸入社區或地址，看看附近的成交行情。\n🧭 點「開啟服務導覽」看更多服務，往左滑可找房貸準備、貸款收入證明與新屋主登錄。';

export function stripAnxinDiscovery(value) {
  const copy = structuredClone(value);
  if (!['home', 'native:home', 'welcome'].includes(copy?.route)) return copy;
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node.contents)) node.contents = node.contents.filter(child => JSON.stringify(child) !== JSON.stringify(expectedPanel));
    Object.values(node).forEach(visit);
  }
  visit(copy);
  if (copy.route === 'welcome') copy.messages[0].text = copy.messages[0].text.replace(expectedWelcomeParagraph, priorWelcomeParagraph);
  return copy;
}

// Explicit expected layout. Preserve every original action field and exact
// destination, allowing only the welcome-specific short captions and order.
export function expectedWelcomeActions(original) {
  const hasGuide = original.some(a => a.data === 'hgchat:v2:home');
  const captions = hasGuide ? { loan: '房貸準備' } : { buy: '買房', sell: '賣房', loan: '房貸' };
  const finance = original.find(a => a.data === 'hgchat:v2:finance');
  const expected = [{ type: 'postback', label: '開啟地政小幫手', data: 'hghelp:v1:home' }];
  for (const action of original) {
    if (action.uri === 'https://homegoestate.github.io/anxin-city/') {
      expected.push({ ...action, label: '逛安心城' },
        { type: 'uri', label: '台南房產地圖', uri: 'https://homegoestate.github.io/tainan-map/' });
    } else if (action !== finance) {
      const caption = action.data?.startsWith('hgpilot:v1:') && captions[action.data.slice('hgpilot:v1:'.length)];
      expected.push(caption ? { ...action, label: caption } : action);
      if (action.data === 'hgpilot:v1:loan' && finance) expected.push(finance);
    }
  }
  return expected;
}
