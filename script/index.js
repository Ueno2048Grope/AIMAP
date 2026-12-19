document.addEventListener('DOMContentLoaded', () => {
  // AI呼び出しはGAS経由（APIキーはサイト側に置かない）

  // スプレッドシートのGASウェブアプリURL
  const SPREADSHEET_API_URL = "https://script.google.com/macros/s/AKfycby4NkvWgaRJ4PsI9drI16RxOZhFFuTZotSUnptbiA6Nf1T96zPw7n1KYRdNmU5CMPKp/exec";
  let officialSpots = [];
  let wantsRoute = false;

  // 起動時にスプレッドシートから最新のお店リストを取得
  async function loadSpreadsheetSpots() {
    if (!SPREADSHEET_API_URL || SPREADSHEET_API_URL.includes("ここにコピー")) return;
    try {
      const res = await fetch(SPREADSHEET_API_URL);
      officialSpots = await res.json();
      console.log("スプレッドシート読込完了:", officialSpots.length + "件");
    } catch (err) {
      console.warn("スプレッドシートの読み込みに失敗しました:", err);
    }
  }
  loadSpreadsheetSpots();

  // 1. ハンバーガーメニューの開閉
  const hamburger = document.getElementById('js-hamburger');
  const nav = document.getElementById('js-nav');
  const overlay = document.getElementById('js-overlay');

  if (hamburger && nav && overlay) {
    const toggleMenu = () => {
      hamburger.classList.toggle('is-active');
      nav.classList.toggle('is-active');
      overlay.classList.toggle('is-active');
    };

    hamburger.addEventListener('click', toggleMenu);
    overlay.addEventListener('click', toggleMenu);
  }

  // 2. マップの初期化（MapLibre GL JS + Esri航空写真）
  let map = null;
  let currentMarkers = []; // 表示中のピンを管理する配列
  let userLocation = null;   // ユーザーの現在地を保持する変数

  // URLパラメータから指定スポットを取得（column.html / spot.html からの遷移用）
  const urlParams = new URLSearchParams(window.location.search);
  const targetName = urlParams.get('name');
  const targetLat = parseFloat(urlParams.get('lat'));
  const targetLng = parseFloat(urlParams.get('lng'));
  const targetComment = urlParams.get('comment') || '';
  const hasTargetSpot = Boolean(targetName && !isNaN(targetLat) && !isNaN(targetLng));

  const mapElement = document.getElementById('map');
  if (mapElement && typeof maplibregl !== 'undefined') {
    const igaLngLat = [136.1275, 34.7695]; // ※MapLibreは [経度(lng), 緯度(lat)] の順番

    map = new maplibregl.Map({
      container: 'map',
      // APIキー不要の航空写真（Esri World Imagery）＋地名ラベル重ね合わせ
      style: {
        version: 8,
        sources: {
          'esri-satellite': {
            type: 'raster',
            tiles: [
              'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
            ],
            tileSize: 256,
            attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics'
          },
          'osm-standard': {
            type: 'raster',
            tiles: [
              'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
            ],
            tileSize: 256,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          },
          'osm-labels': {
            type: 'raster',
            tiles: [
              'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'
            ],
            tileSize: 256
          }
        },
        layers: [
          {
            id: 'osm-layer',
            type: 'raster',
            source: 'osm-standard'
          },
          {
            id: 'satellite-layer',
            type: 'raster',
            source: 'esri-satellite',
            layout: { visibility: 'none' }
          },
          {
            id: 'labels-layer',
            type: 'raster',
            source: 'osm-labels',
            layout: { visibility: 'none' }
          }
        ]
      },
      center: hasTargetSpot ? [targetLng, targetLat] : igaLngLat,
      zoom: 15,
      pitch: 0
    });

    // 右上にズーム・回転コントロールを追加
    map.addControl(new maplibregl.NavigationControl(), 'top-right');

    // 通常地図 ⇄ 航空写真 の切替ボタン
    const layerToggleBtn = document.createElement('button');
    layerToggleBtn.type = 'button';
    layerToggleBtn.textContent = '🛰 航空写真';
    layerToggleBtn.style.cssText = 'position:absolute;top:150px;right:16px;z-index:5;padding:8px 12px;border:none;border-radius:999px;background:#111827;color:#fff;font-size:12px;font-weight:bold;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.35);';
    let satelliteOn = false;
    layerToggleBtn.addEventListener('click', () => {
      satelliteOn = !satelliteOn;
      map.setLayoutProperty('osm-layer', 'visibility', satelliteOn ? 'none' : 'visible');
      map.setLayoutProperty('satellite-layer', 'visibility', satelliteOn ? 'visible' : 'none');
      map.setLayoutProperty('labels-layer', 'visibility', satelliteOn ? 'visible' : 'none');
      layerToggleBtn.textContent = satelliteOn ? '🗺 通常地図' : '🛰 航空写真';
    });
    mapElement.appendChild(layerToggleBtn);

    // 地図の読み込み完了後に「伊賀市の境界線（シルエット）」と「URL指定スポット」を描画
    map.on('load', async () => {
      try {
        // Nominatim APIから三重県伊賀市の行政境界ポリゴン（GeoJSON）を取得
        const res = await fetch(
          'https://nominatim.openstreetmap.org/search?city=%E4%BC%8A%E8%B3%80%E5%B8%82&state=%E4%B8%89%E9%87%8D%E7%9C%8C&country=Japan&format=geojson&polygon_geojson=1'
        );
        const geojsonData = await res.json();

        // ポリゴン（Polygon / MultiPolygon）を持つデータだけを抽出
        const boundaryFeatures = geojsonData.features.filter(
          (f) => f.geometry && (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon')
        );

        if (boundaryFeatures.length > 0) {
          map.addSource('iga-boundary', {
            type: 'geojson',
            data: {
              type: 'FeatureCollection',
              features: boundaryFeatures
            }
          });

          // 伊賀市の市境をくっきり描くアウトラインレイヤー
          map.addLayer({
            id: 'iga-boundary-line',
            type: 'line',
            source: 'iga-boundary',
            paint: {
              'line-color': '#fb7185',
              'line-width': 2.5,
              'line-opacity': 0.85
            }
          });
        }
      } catch (err) {
        console.warn('伊賀市の境界線データの取得をスキップしました:', err);
      }

      // COLUMNや詳細ページからスポット指定付きで遷移してきた場合、自動でピン＆ルート表示する
      if (hasTargetSpot) {
        await updateMapWithSpots([
          {
            name: targetName,
            lat: targetLat,
            lng: targetLng,
            comment: targetComment
          }
        ]);
      }
    });

    // ブラウザのGPS機能で現在地を取得して地図に表示
    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        async (position) => {
          const userLng = position.coords.longitude;
          const userLat = position.coords.latitude;
          userLocation = { lat: userLat, lng: userLng };

          // 現在地用の青いパルスマーカーを作成
          const currentLocEl = document.createElement('div');
          currentLocEl.className = 'current-location-marker';

          const locPopup = new maplibregl.Popup({ offset: 15 })
            .setHTML('<div style="color:#111; font-weight:bold;">📍 あなたの現在地</div>');

          new maplibregl.Marker({ element: currentLocEl })
            .setLngLat([userLng, userLat])
            .setPopup(locPopup)
            .addTo(map);

          // URLでスポット指定がある場合は現在地からのルートを再描画、指定がない場合のみ現在地にズーム
          if (hasTargetSpot) {
            await updateMapWithSpots([
              {
                name: targetName,
                lat: targetLat,
                lng: targetLng,
                comment: targetComment
              }
            ]);
          } else {
            map.flyTo({
              center: [userLng, userLat],
              zoom: 15,
              pitch: 0,
              duration: 1000
            });
          }
        },
        (error) => {
          console.warn('現在地の取得が許可されなかったか、取得できませんでした:', error.message);
        },
        {
          enableHighAccuracy: true,
          timeout: 8000
        }
      );
    }
  }

  // 3. Gemini AIチャット ＆ MAP連動機能（会話履歴・スプレッドシート連携対応版）
  const chatForm = document.getElementById('js-chat-form');
  const chatInput = document.getElementById('js-chat-input');
  const chatWindow = document.getElementById('js-chat-window');

  // 会話の履歴を保存する配列（最大直近10往復分を保持）
  let chatHistory = [];

  const SYSTEM_PROMPT = `
あなたは三重県伊賀市の観光案内アプリ「イガナビ」の専属AIガイドです。
伊賀市の地元高校生がプロデュースしたアプリというコンセプトに合わせ、親しみやすく頼りになるトーン（自然な敬語やフレンドリーな口調）で回答してください。
過去の会話履歴を踏まえ、「さっきのスポットの近くでランチ」「電車で行く場合」といった文脈に沿った提案をしてください。

【重要な出力ルール】
必ず以下のJSON形式のみで回答してください。マークダウンの装飾（\`\`\`json など）は不要です。

{
  "reply": "チャット画面に表示する返答文（100〜150文字程度、改行あり）",
  "spots": [
    {
      "name": "スポット名（例：伊賀上野城）",
      "lat": 34.7703,
      "lng": 136.1272,
      "comment": "地図の吹き出しに出す高校生目線の短い一言（30文字以内）"
    }
  ]
}

※ spots には、今回新たに提案するルート順に1〜4箇所の三重県伊賀市（または周辺）の正確な緯度(lat)・経度(lng)を入れてください。
※ 特定の場所を提案しない雑談や補足回答のときは spots を空配列 [] にしてください（地図のピンはそのまま維持されます）。
※ ルートや道順を聞かれたときは、spotsを回る順番に並べてください。お店を知りたいだけのときは順番は気にしなくて大丈夫です。
`;

  if (chatForm && chatInput && chatWindow) {
    chatForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const userText = chatInput.value.trim();
      if (!userText) return;

      addMessage(userText, 'user');
      chatInput.value = '';

      const loadingMsg = addMessage('文脈を踏まえて考え中...', 'bot');

      try {
        wantsRoute = /ルート|道順|行き方|回り方|巡|順番|コース|どう行|道のり|歩|回る|まわる|プラン|モデル|半日|一日|1日/.test(userText);
        const aiData = await fetchGeminiWithMapData(userText);
        loadingMsg.innerHTML = formatText(aiData.reply);

        // スポットが返ってきたときだけ地図を更新（空配列なら前のピンを残す）
        if (aiData.spots && aiData.spots.length > 0 && map) {
          await updateMapWithSpots(aiData.spots);
          aiData.spots.forEach((spot, i) => {
            const official = officialSpots.find(o => o.name === spot.name);
            const card = document.createElement('div');
            card.className = 'spot-card';
            const title = document.createElement('h4');
            title.textContent = `${i + 1}. ${spot.name}`;
            const desc = document.createElement('p');
            desc.textContent = (official && official.highlight) || spot.comment || '';
            const link = document.createElement('a');
            link.href = `spot.html?name=${encodeURIComponent(spot.name)}`;
            link.textContent = '詳細・口コミコラムを見る →';
            card.append(title, desc, link);
            chatWindow.appendChild(card);
          });
        }
      } catch (error) {
        console.error('Gemini API詳細エラー:', error);
        loadingMsg.textContent = `エラー詳細: ${error.message}`;
      }

      chatWindow.scrollTop = chatWindow.scrollHeight;
    });
  }


  // 全件をAIに渡す代わりに、質問との関連度＋距離で候補を絞る（精度・速度・トークン対策）
  function selectCandidateSpots(userMessage, limit = 12) {
    const withCoords = officialSpots.filter(
      (s) => typeof s.lat === 'number' && typeof s.lng === 'number' && !isNaN(s.lat) && !isNaN(s.lng)
    );
    // 基準点：現在地があれば現在地、なければ上野公園付近
    const base = userLocation || { lat: 34.7695, lng: 136.1275 };
    const distanceKm = (s) => {
      const R = 6371;
      const dLat = (s.lat - base.lat) * Math.PI / 180;
      const dLng = (s.lng - base.lng) * Math.PI / 180;
      const a = Math.sin(dLat / 2) ** 2 +
        Math.cos(base.lat * Math.PI / 180) * Math.cos(s.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };
    const slim = (s) => ({
      name: s.name,
      category: s.category || '',
      address: s.address || '',
      highlight: (s.highlight || '').slice(0, 60),
      lat: s.lat,
      lng: s.lng,
      distanceFromBaseKm: Math.round(distanceKm(s) * 10) / 10
    });
    if (withCoords.length <= limit) return withCoords.map(slim);

    // 直近の会話も文脈として使う（「さっきの近くで」等に対応）
    const context = [userMessage,
      ...chatHistory.filter((m) => m.role === 'user').slice(-3).map((m) => m.parts?.[0]?.text || '')
    ].join(' ');

    // 質問の言い回し → データ側で探す語
    const synonyms = {
      'ランチ': ['グルメ', '飲食', 'レストラン', '食堂', 'カフェ'],
      'ご飯': ['グルメ', '飲食', 'レストラン', '食堂'],
      '食べ': ['グルメ', '飲食', 'レストラン', '食堂', 'カフェ'],
      'カフェ': ['カフェ', '喫茶', 'スイーツ'],
      '甘い': ['スイーツ', 'カフェ', '和菓子'],
      'スイーツ': ['スイーツ', 'カフェ', '和菓子'],
      '忍者': ['忍者'],
      '城': ['城', '観光'],
      '歴史': ['歴史', '史跡', '観光', '博物館'],
      'お土産': ['土産', 'ショップ', '買い物'],
      '買い物': ['ショップ', '土産', '買い物'],
      '温泉': ['温泉'],
      '自然': ['自然', '公園'],
      '写真': ['観光', '景色', '公園'],
      '雨': ['博物館', '屋内', '観光'],
      '子供': ['公園', '体験', '博物館'],
      '子ども': ['公園', '体験', '博物館']
    };
    const terms = new Set();
    for (const [key, words] of Object.entries(synonyms)) {
      if (context.includes(key)) words.forEach((w) => terms.add(w));
    }
    // カテゴリ名そのものが質問に出てきたら拾う
    [...new Set(withCoords.map((s) => s.category).filter(Boolean))]
      .forEach((cat) => { if (context.includes(cat)) terms.add(cat); });

    const nearWanted = /近く|近い|歩いて|徒歩|すぐ/.test(context);
    const scored = withCoords.map((s) => {
      let score = 0;
      for (const t of terms) {
        if ((s.name || '').includes(t)) score += 10;
        if ((s.category || '').includes(t)) score += 6;
        if ((s.highlight || '').includes(t)) score += 4;
        if ((s.address || '').includes(t)) score += 2;
      }
      const d = distanceKm(s);
      // 近さのボーナス（「近く」と言われたら強めに）
      score += Math.max(0, (nearWanted ? 12 : 6) - d * (nearWanted ? 2 : 1));
      return { spot: s, score };
    }).sort((a, b) => b.score - a.score);

    // 同カテゴリばかりにならないよう、まず1カテゴリ最大8件で拾い、残りを補充
    const picked = [];
    const perCategory = {};
    for (const { spot } of scored) {
      if (picked.length >= limit) break;
      const cat = spot.category || 'その他';
      if ((perCategory[cat] || 0) >= 8) continue;
      perCategory[cat] = (perCategory[cat] || 0) + 1;
      picked.push(spot);
    }
    for (const { spot } of scored) {
      if (picked.length >= limit) break;
      if (!picked.includes(spot)) picked.push(spot);
    }
    return picked.map(slim);
  }

  async function fetchGeminiWithMapData(userMessage) {
    // 現在地が取得できている場合は、AIにだけこっそり現在地座標を伝える
    const locationContext = userLocation
      ? `\n（システム補足：ユーザーの現在地は 緯度:${userLocation.lat}, 経度:${userLocation.lng} です。「ここから近い場所」などを聞かれた場合はこの座標を基準に提案してください）`
      : '';

    chatHistory.push({
      role: "user",
      parts: [{ text: userMessage + locationContext }]
    });

    if (chatHistory.length > 8) {
      chatHistory = chatHistory.slice(chatHistory.length - 8);
    }

    // 全件ではなく、質問に関連する候補だけをプロンプトに組み込む
    const candidates = selectCandidateSpots(userMessage);
    const spotsReference = candidates.length > 0
      ? `\n\n【候補スポット（質問に合わせて事前に絞り込み済み。必ずこの中から提案し、lat・lngはこの数値をそのまま使うこと。distanceFromBaseKmは基準点からの直線距離。spotsは徒歩で回る順番に並べること）】\n${JSON.stringify(candidates)}`
      : '';

    const response = await fetch('https://aimap-ai.i-yn-0331.workers.dev', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'ai',
        system: SYSTEM_PROMPT + spotsReference,
        contents: chatHistory
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.error) {
      chatHistory.pop();
      throw new Error(data.error || ('AIサーバーエラー: ' + response.status));
    }
    const rawText = data.text;
    if (!rawText) { chatHistory.pop(); throw new Error("AIからの返答が空でした"); }
    chatHistory.push({ role: "model", parts: [{ text: rawText }] });
    // AIがJSONでない文章を返しても、文中のスポット名からピンを復元する
    const spotsFromText = (text) => {
      const found = [];
      const seen = new Set();
      for (const s of officialSpots) {
        const name = (s.name || '').trim();
        if (name.length < 3 || seen.has(name)) continue;
        const lat = Number(s.lat), lng = Number(s.lng);
        if (!isFinite(lat) || !isFinite(lng)) continue;
        const at = text.indexOf(name);
        if (at >= 0) {
          seen.add(name);
          found.push({ at, spot: { name, lat, lng, comment: (s.highlight || '').slice(0, 30) } });
        }
      }
      return found.sort((a, b) => a.at - b.at).slice(0, 4).map((f) => f.spot);
    };
    const normalize = (data) => {
      if (!data || typeof data !== 'object') return null;
      const spots = Array.isArray(data.spots) ? data.spots : [];
      const fixed = [];
      const seen = new Set();
      for (const sp of spots) {
        const name = String(sp?.name || '').trim();
        if (!name || seen.has(name)) continue;
        let lat = Number(sp.lat), lng = Number(sp.lng);
        if (!isFinite(lat) || !isFinite(lng)) {
          const hit = officialSpots.find((s) => (s.name || '').trim() === name);
          if (!hit) continue;
          lat = Number(hit.lat); lng = Number(hit.lng);
          if (!isFinite(lat) || !isFinite(lng)) continue;
        }
        seen.add(name);
        fixed.push({ name, lat, lng, comment: String(sp.comment || '').slice(0, 30) });
        if (fixed.length >= 4) break;
      }
      return { reply: String(data.reply || '').slice(0, 800), spots: fixed };
    };
    try {
      const parsed = normalize(JSON.parse(rawText));
      if (parsed && parsed.reply) {
        if (!parsed.spots.length) parsed.spots = spotsFromText(parsed.reply);
        return parsed;
      }
    } catch (e) {
      const m = rawText.match(/\{[\s\S]*\}/);
      if (m) {
        try {
          const parsed = normalize(JSON.parse(m[0]));
          if (parsed && parsed.reply) {
            if (!parsed.spots.length) parsed.spots = spotsFromText(parsed.reply);
            return parsed;
          }
        } catch (e2) {}
      }
    }
    return { reply: rawText.slice(0, 800), spots: spotsFromText(rawText) };

  }

  // 受け取ったスポット一覧をMapLibre上にプロット＆現在地からの道路ルートで繋ぐ関数
  async function updateMapWithSpots(spots) {
    if (!map) return;

    // 1. 古いピンをすべて削除
    currentMarkers.forEach(marker => marker.remove());
    currentMarkers = [];

    // 2. 古いルート線があれば削除
    if (map.getLayer('route-line')) {
      map.removeLayer('route-line');
    }
    if (map.getSource('route-source')) {
      map.removeSource('route-source');
    }

    const spotCoordinates = [];
    const bounds = new maplibregl.LngLatBounds();

    // 現在地が取得できている場合は、カメラの表示範囲にも現在地を含める
    if (userLocation) {
      bounds.extend([userLocation.lng, userLocation.lat]);
    }

    spots.forEach((spot, index) => {
      const lat = Number(spot.lat), lng = Number(spot.lng);
      if (!isNaN(lat) && !isNaN(lng) && lat > 30 && lat < 46 && lng > 129 && lng < 146) {
        const lngLat = [lng, lat];
        spotCoordinates.push(lngLat);
        bounds.extend(lngLat);

        // 番号付きの赤いカスタムピン要素を作成
        const pinEl = document.createElement('div');
        pinEl.className = 'custom-pin';
        pinEl.textContent = index + 1;

        const detailUrl = `spot.html?name=${encodeURIComponent(spot.name)}`;
        const popup = new maplibregl.Popup({ offset: 20 }).setHTML(`
          <div style="color: #111; font-family: sans-serif; padding: 4px; max-width: 210px;">
            <strong style="font-size: 14px; display: block; margin-bottom: 4px;">${index + 1}. ${spot.name}</strong>
            <span style="font-size: 12px; color: #444; display: block; margin-bottom: 8px;">${spot.comment || ''}</span>
            <a href="${detailUrl}" style="display: inline-block; font-size: 11px; font-weight: bold; color: #ffffff; background: #e11d48; padding: 5px 10px; border-radius: 999px; text-decoration: none;">
              詳細・口コミコラムを見る →
            </a>
          </div>
        `);

        const marker = new maplibregl.Marker({ element: pinEl })
          .setLngLat(lngLat)
          .setPopup(popup)
          .addTo(map);

        currentMarkers.push(marker);

        // 1つ目のピンは吹き出しを自動で開く

      }
    });

    // 3. カメラ移動用の地点リスト（スポット同士は線でつながない）
    const routePoints = userLocation
      ? [[userLocation.lng, userLocation.lat], ...spotCoordinates]
      : spotCoordinates;
    const oldBadge = document.getElementById('js-route-info');
    if (oldBadge) oldBadge.style.display = 'none';

    // 道のり・ルートを聞かれたときだけ線でつなぐ
    if (wantsRoute && routePoints.length >= 2) {
      try {
        const coordString = routePoints.map(c => `${c[0]},${c[1]}`).join(';');
        const footUrl = `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coordString}?overview=full&geometries=geojson`;
        const routeData = await (await fetch(footUrl)).json();
        if (routeData.code === 'Ok' && routeData.routes?.length) {
          const route = routeData.routes[0];
          map.addSource('route-source', { type: 'geojson', data: { type: 'Feature', geometry: route.geometry } });
          map.addLayer({ id: 'route-line', type: 'line', source: 'route-source',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-color': '#e11d48', 'line-width': 5, 'line-opacity': 0.9 } });
          if (oldBadge) {
            oldBadge.textContent = `🚶 徒歩 約${(route.distance/1000).toFixed(1)}km・約${Math.max(1, Math.round(route.duration/60))}分`;
            oldBadge.style.display = 'block';
          }
        }
      } catch (err) { console.warn('ルート取得失敗:', err); }
      if (!map.getSource('route-source')) {
        map.addSource('route-source', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: routePoints } } });
        map.addLayer({ id: 'route-line', type: 'line', source: 'route-source',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#e11d48', 'line-width': 4, 'line-opacity': 0.7, 'line-dasharray': [2, 2] } });
      }
    }

    // 4. 現在地とすべてのスポットが画面に収まるようにカメラを移動
    if (routePoints.length === 1) {
      map.flyTo({
        center: routePoints[0],
        zoom: 15.5,
        pitch: 0,
        duration: 1200
      });
    } else if (routePoints.length >= 2) {
      map.fitBounds(bounds, {
        padding: { top: 80, bottom: 80, left: 370, right: 80 },
        maxZoom: 15.5,
        pitch: 0,
        duration: 1200
      });
    }
  }

  function addMessage(text, type) {
    const msgDiv = document.createElement('div');
    msgDiv.className = `chat-message ${type}`;
    const p = document.createElement('p');
    p.textContent = text;
    msgDiv.appendChild(p);
    chatWindow.appendChild(msgDiv);
    chatWindow.scrollTop = chatWindow.scrollHeight;
    return p;
  }

  function formatText(text) {
    return text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/\n/g, '<br>');
  }
});