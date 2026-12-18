// ==========================================
// AI中継（Gemini APIキーを隠すためのコード）
// 使い方:
// 1. スプレッドシートの Apps Script を開く
// 2. このファイルの中身を全部コピーして、既存コードの末尾に貼る
// 3. 既存の doPost の最初に次の一行を足す:
//      const data = JSON.parse(e.postData.contents);
//      if (data.type === 'ai') return handleAi_(data);
//    ※既に data を作っている場合は if の行だけ足す
// 4. 左の歯車（プロジェクトの設定）→ スクリプト プロパティ →
//    プロパティ名 GEMINI_API_KEY、値に新しいAPIキーを入れて保存
// 5. デプロイ → デプロイを管理 → 編集 → 新バージョン → デプロイ
// ==========================================

function handleAi_(data) {
  const key = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  if (!key) return json_({ error: 'APIキーが未設定です' });

  const models = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-latest'];
  let lastError = '';

  for (const model of models) {
    const res = UrlFetchApp.fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + key,
      {
        method: 'post',
        contentType: 'application/json',
        muteHttpExceptions: true,
        payload: JSON.stringify({
          system_instruction: { parts: [{ text: data.system || '' }] },
          contents: data.contents || [],
          generationConfig: { responseMimeType: 'application/json' }
        })
      }
    );
    const code = res.getResponseCode();
    const body = JSON.parse(res.getContentText() || '{}');
    if (code === 200) {
      const text = body.candidates && body.candidates[0] &&
        body.candidates[0].content && body.candidates[0].content.parts &&
        body.candidates[0].content.parts[0] && body.candidates[0].content.parts[0].text;
      if (text) return json_({ text: text });
      lastError = 'AIからの返答が空でした';
    } else {
      lastError = code + ' ' + ((body.error && body.error.message) || '');
      if (code !== 503) break; // 混雑以外は即終了
    }
  }
  return json_({ error: lastError });
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
