// Cloudflare Workers用 AI中継
// 使い方: Workersのエディタに全部貼ってデプロイ。
// Settings > Variables and Secrets で GEMINI_API_KEY を Secret として追加。
export default {
  async fetch(request, env) {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Content-Type': 'application/json'
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (request.method !== 'POST') return new Response(JSON.stringify({ error: 'POST only' }), { status: 405, headers: cors });

    const data = await request.json().catch(() => ({}));
    const models = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-latest'];
    let lastError = '';

    for (const model of models) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            system_instruction: { parts: [{ text: data.system || '' }] },
            contents: data.contents || [],
            generationConfig: { responseMimeType: 'application/json', thinkingConfig: { thinkingBudget: 0 }, maxOutputTokens: 600 }
          })
        }
      );
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        const text = body.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) return new Response(JSON.stringify({ text }), { headers: cors });
        lastError = 'AIからの返答が空でした';
      } else {
        lastError = `${res.status} ${body.error?.message || ''}`;
        if (res.status !== 503) break;
      }
    }
    return new Response(JSON.stringify({ error: lastError }), { status: 502, headers: cors });
  }
};
