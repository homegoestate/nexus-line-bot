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
  if (!original.some(action => action.uri === 'https://homegoestate.github.io/anxin-city/')) {
    original = [expectedPanel.contents[2].action, ...original];
  }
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

// Normalize only exact approved account greetings for historical content hashes.
export const revisedGreetings = {
  "@528scwxf": [
    "您好！我是楊翊晟地政士 👋\n歡迎加入【宏國地政|易丞地政】的個人諮詢帳號。\n\n最近在看房、準備簽約，還是想安排家裡的房產？您可以直接留言「我想諮詢」，告訴我目前走到哪一步、最擔心什麼。我和團隊會陪您一起釐清。\n\n想先自己看看？下方第一張卡片可開啟「地政小幫手」，也可以直接打字問「買房有哪些費用？」。點「逛安心城」試做選擇，或用「台南房產地圖」看社區成交行情。\n\n點「開啟服務導覽」選擇需求，完成後按「請代書協助下一步」，就能把摘要送到這個聊天室。\n\n📞 急件請於上班時間撥打 06-258-2589。個案由我與團隊確認後接續協助。請先勿傳送身分證、帳戶或完整契約等敏感資料。",
    "您好！我是楊翊晟地政士 👋\n歡迎加入【宏國地政|易丞地政】的個人諮詢帳號。\n\n🧭【服務導覽】\n點選下方第一張卡片「開啟服務導覽」，查看交易流程、貸款收入證明與官方六項服務；左右滑動也可選其他需求。完成導覽後，點選「請代書協助下一步」送出需求摘要。\n\n地政與稅務不只是辦手續，更關係到交易安全與資產安排。您可以先告訴我，目前最想解決哪一件事。\n\n💬 也可以直接留言「我想諮詢」，再簡單描述問題；不必先傳貼圖或完成任何開通任務。個案由我與團隊確認後接續協助。\n\n📞【急件聯絡】\n若有急需處理的事項，請於上班時間撥打 06-258-2589。聊天室不是即時通話管道；請先勿傳送身分證、帳戶或完整契約等敏感資料。"
  ],
  "@375umdzq": [
    "您好，歡迎加入【宏國地政|易丞地政｜建案服務中心】🏠\n\n準備辦理交屋嗎？請將下方卡片往左滑到第 3 張，點「新屋主如何登錄」建立承購戶資料。已登錄者請勿重複送出。\n\n📋 要準備貸款對保或過戶交屋，可以直接問「去銀行對保要帶什麼？」或「交屋要帶什麼？」。第 1 張卡片有地政小幫手、安心城與台南房產地圖，第 2 張可查「貸款收入證明」。\n\n建商或地主可在第 3 張選「土地建案要先確認什麼」。也可點「開啟服務導覽」，完成後按「請代書協助下一步」送出需求摘要。\n\n個案資料須完成身分核對後，由服務團隊確認。急件請撥 06-258-2589。請先勿傳送身分證、帳戶或完整契約等敏感資料。",
    "您好，歡迎加入【宏國地政|易丞地政｜建案服務中心】🏠\n\n🧭【服務導覽】\n點選下方第一張卡片「開啟服務導覽」，查看交易流程、貸款收入證明與官方六項服務。\n\n準備辦理新屋主登錄、貸款對保或過戶交屋嗎？我們先協助您整理需求與準備事項，再由服務團隊接續確認。\n\n👇【承購戶／新屋主】\n請左右滑動下方卡片，點選「新屋主如何登錄」。三個官方帳號共用同一個正式登錄入口；已登錄者請勿重複送出。\n\n🏗️【建商／地主】\n可點選「土地建案要先確認什麼」，整理專案需求。貸款或交屋相關問題，也可直接在這個聊天室留言。\n\n💬 完成導覽後，點選「請代書協助下一步」即可送出需求摘要。急件請撥 06-258-2589。個案資料須完成身分核對後，由服務團隊人工確認；請先勿傳送身分證、帳戶或完整契約等敏感資料。"
  ]
};
