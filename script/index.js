document.addEventListener('DOMContentLoaded', () => {
  // ==========================================
  // 🔑 ここにGoogle AI StudioのAPIキーを貼る
  // ==========================================
  const GEMINI_API_KEY = "";

  // スプレッドシートのGASウェブアプリURL
  const SPREADSHEET_API_URL = "https://script.google.com/macros/s/AKfycby4NkvWgaRJ4PsI9drI16RxOZhFFuTZotSUnptbiA6Nf1T96zPw7n1KYRdNmU5CMPKp/exec";
  let officialSpots = [];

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
            id: 'satellite-layer',
            type: 'raster',
            source: 'esri-satellite'
          },
          {
            id: 'labels-layer',
            type: 'raster',
            source: 'osm-labels'
          }
        ]
      },
      center: hasTargetSpot ? [targetLng, targetLat] : igaLngLat,
      zoom: 15,
      pitch: 0
    });

    // 右上にズーム・回転コントロールを追加
    map.addControl(new maplibregl.NavigationControl(), 'top-right');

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
  "reply": "チャット画面に表示する返答文（150〜220文字程度、改行あり）",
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
        const aiData = await fetchGeminiWithMapData(userText);
        loadingMsg.innerHTML = formatText(aiData.reply);

        // スポットが返ってきたときだけ地図を更新（空配列なら前のピンを残す）
        if (aiData.spots && aiData.spots.length > 0 && map) {
          await updateMapWithSpots(aiData.spots);
        }
      } catch (error) {
        console.error('Gemini API詳細エラー:', error);
        loadingMsg.textContent = `エラー詳細: ${error.message}`;
      }

      chatWindow.scrollTop = chatWindow.scrollHeight;
    });
  }

  async function fetchGeminiWithMapData(userMessage) {
    if (!GEMINI_API_KEY || GEMINI_API_KEY === "ここにAPIキーを貼る") {
      return {
        reply: "APIキーがまだ設定されていないみたい！script/index.js の GEMINI_API_KEY にキーを入れてね。",
        spots: []
      };
    }

    // 現在地が取得できている場合は、AIにだけこっそり現在地座標を伝える
    const locationContext = userLocation
      ? `\n（システム補足：ユーザーの現在地は 緯度:${userLocation.lat}, 経度:${userLocation.lng} です。「ここから近い場所」などを聞かれた場合はこの座標を基準に提案してください）`
      : '';

    chatHistory.push({
      role: "user",
      parts: [{ text: userMessage + locationContext }]
    });

    if (chatHistory.length > 20) {
      chatHistory = chatHistory.slice(chatHistory.length - 20);
    }

    // スプレッドシートのお店データがあればプロンプトに組み込む
    const spotsReference = officialSpots.length > 0
      ? `\n\n【公式スポットデータベース（最優先でここから提案し、lat・lngは必ずこの数値をそのまま使うこと）】\n${JSON.stringify(officialSpots)}`
      : '';

    // 優先順にモデルを並べる（503混雑時は自動で次のモデルへ切り替える）
    const candidateModels = [
      "gemini-3.5-flash-lite",
      "gemini-3.5-flash",
      "gemini-flash-latest"
    ];

    let lastError = null;

    for (const model of candidateModels) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_API_KEY}`;

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          system_instruction: {
            parts: [{ text: SYSTEM_PROMPT + spotsReference }]
          },
          contents: chatHistory,
          generationConfig: {
            responseMimeType: "application/json"
          }
        })
      });

      if (response.ok) {
        const data = await response.json();
        const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;

        if (!rawText) {
          chatHistory.pop();
          throw new Error("AIからの返答が空でした");
        }

        chatHistory.push({
          role: "model",
          parts: [{ text: rawText }]
        });

        return JSON.parse(rawText);
      }

      // 503（サーバー混雑）のときは次の予備モデルで再試行する
      const errData = await response.json().catch(() => ({}));
      const detail = errData.error?.message || response.statusText;
      lastError = new Error(`${response.status} (${detail})`);

      if (response.status !== 503) {
        break; // 503以外のエラー（キー間違い等）なら即終了
      }
      console.warn(`${model} が混雑中のため、次のモデルに切り替えます...`);
    }

    // すべてのモデルで失敗した場合のみ履歴を取り消してエラー表示
    chatHistory.pop();
    throw lastError;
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
      if (typeof spot.lat === 'number' && typeof spot.lng === 'number') {
        const lngLat = [spot.lng, spot.lat];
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
        if (index === 0) {
          setTimeout(() => marker.togglePopup(), 700);
        }
      }
    });

    // 3. ルートの出発点リストを作成（現在地があれば先頭に現在地を入れる）
    const routePoints = userLocation
      ? [[userLocation.lng, userLocation.lat], ...spotCoordinates]
      : spotCoordinates;

    // 2地点以上（現在地＋スポット1件、またはスポット2件以上）あれば道路ルートを描画
    if (routePoints.length >= 2) {
      let routeGeometry = {
        type: 'LineString',
        coordinates: routePoints
      };

      try {
        const coordString = routePoints.map(c => `${c[0]},${c[1]}`).join(';');
        const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${coordString}?overview=full&geometries=geojson`;
        const res = await fetch(osrmUrl);
        const routeData = await res.json();

        if (routeData.code === 'Ok' && routeData.routes && routeData.routes.length > 0) {
          routeGeometry = routeData.routes[0].geometry;
        }
      } catch (err) {
        console.warn('道路ルートの取得に失敗したため直線で表示します:', err);
      }

      map.addSource('route-source', {
        type: 'geojson',
        data: {
          type: 'Feature',
          geometry: routeGeometry
        }
      });

      map.addLayer({
        id: 'route-line',
        type: 'line',
        source: 'route-source',
        layout: {
          'line-join': 'round',
          'line-cap': 'round'
        },
        paint: {
          'line-color': '#e11d48',
          'line-width': 5,
          'line-opacity': 0.9
        }
      });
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