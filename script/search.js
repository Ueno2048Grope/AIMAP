document.addEventListener('DOMContentLoaded', async () => {
  const SPREADSHEET_API_URL = "https://script.google.com/macros/s/AKfycby4NkvWgaRJ4PsI9drI16RxOZhFFuTZotSUnptbiA6Nf1T96zPw7n1KYRdNmU5CMPKp/exec";

  // 1. ハンバーガーメニュー開閉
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

  // DOM要素
  const searchInput = document.getElementById('js-search-input');
  const clearBtn = document.getElementById('js-clear-btn');
  const categorySelect = document.getElementById('js-category-select');
  const sortSelect = document.getElementById('js-sort-select');
  const resultCount = document.getElementById('js-result-count');
  const locationStatus = document.getElementById('js-location-status');
  const resultsContainer = document.getElementById('js-search-results');

  let allSpots = [];
  let userLocation = null;

  // 2. 現在地を取得（取得できれば各スポットまでの直線距離を表示・ソートに利用）
  if ('geolocation' in navigator) {
    locationStatus.textContent = '現在地を取得中...';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        userLocation = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude
        };
        locationStatus.textContent = '📍 現在地からの距離を表示中';
        filterAndRender();
      },
      () => {
        locationStatus.textContent = '※位置情報がオフのため距離表示は非表示です';
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }

  // 3. スプレッドシートからスポット一覧を取得
  try {
    const res = await fetch(SPREADSHEET_API_URL);
    allSpots = await res.json();

    if (!allSpots || allSpots.length === 0) {
      resultCount.textContent = '0件';
      resultsContainer.innerHTML = '<p class="loading-text">登録されているスポットがまだありません。</p>';
      return;
    }

    // カテゴリプルダウンを自動生成
    const categories = [...new Set(allSpots.map(s => s.category).filter(Boolean))];
    categories.forEach(cat => {
      const option = document.createElement('option');
      option.value = cat;
      option.textContent = cat;
      categorySelect.appendChild(option);
    });

    // イベントリスナー登録
    searchInput.addEventListener('input', () => {
      clearBtn.hidden = searchInput.value.length === 0;
      filterAndRender();
    });

    clearBtn.addEventListener('click', () => {
      searchInput.value = '';
      clearBtn.hidden = true;
      searchInput.focus();
      filterAndRender();
    });

    categorySelect.addEventListener('change', filterAndRender);
    sortSelect.addEventListener('change', () => {
      if (sortSelect.value === 'distance' && !userLocation) {
        alert('現在地が取得できていないため、距離順の並び替えができません。ブラウザの位置情報許可を確認してください。');
        sortSelect.value = 'default';
        return;
      }
      filterAndRender();
    });

    // 初回描画
    filterAndRender();
  } catch (err) {
    console.error('検索データ読み込みエラー:', err);
    resultCount.textContent = 'エラー';
    resultsContainer.innerHTML = '<p class="loading-text">データの読み込みに失敗しました。</p>';
  }

  // 絞り込み・並び替え・描画のメイン処理
  function filterAndRender() {
    const keyword = searchInput.value.trim().toLowerCase();
    const selectedCategory = categorySelect.value;
    const sortMode = sortSelect.value;

    // 距離を計算して付与
    let processed = allSpots.map(spot => {
      let distanceKm = null;
      if (userLocation && typeof spot.lat === 'number' && typeof spot.lng === 'number' && !isNaN(spot.lat) && !isNaN(spot.lng)) {
        distanceKm = calcDistanceKm(userLocation.lat, userLocation.lng, spot.lat, spot.lng);
      }
      return { ...spot, distanceKm };
    });

    // カテゴリ絞り込み
    if (selectedCategory !== 'all') {
      processed = processed.filter(s => s.category === selectedCategory);
    }

    // キーワード絞り込み（スポット名・見どころ・住所・カテゴリを対象）
    if (keyword) {
      processed = processed.filter(s => {
        const targetText = `${s.name || ''} ${s.highlight || ''} ${s.address || ''} ${s.category || ''}`.toLowerCase();
        return targetText.includes(keyword);
      });
    }

    // 並び替え
    if (sortMode === 'distance' && userLocation) {
      processed.sort((a, b) => {
        if (a.distanceKm === null) return 1;
        if (b.distanceKm === null) return -1;
        return a.distanceKm - b.distanceKm;
      });
    }

    resultCount.textContent = `${processed.length}件のスポットが見つかりました`;

    if (processed.length === 0) {
      resultsContainer.innerHTML = '<p class="loading-text">条件に一致するスポットが見つかりませんでした。別のキーワードでお試しください。</p>';
      return;
    }

    resultsContainer.innerHTML = processed.map(spot => {
      const mapParams = new URLSearchParams({
        name: spot.name || '',
        lat: spot.lat || '',
        lng: spot.lng || '',
        comment: spot.highlight || ''
      });
      const igaMapUrl = `index.html?${mapParams.toString()}`;
      const spotDetailUrl = `spot.html?name=${encodeURIComponent(spot.name || '')}`;

      const distanceBadge = spot.distanceKm !== null
        ? `<span class="spot-distance">現在地から 約${spot.distanceKm.toFixed(1)}km</span>`
        : '';

      return `
        <article class="spot-card">
          <div>
            <div class="card-top-row">
              <span class="spot-category">${escapeHtml(spot.category || 'SPOT')}</span>
              ${distanceBadge}
            </div>
            <h2 class="spot-name">
              <a href="${spotDetailUrl}">${escapeHtml(spot.name)}</a>
            </h2>
            <p class="spot-highlight">${escapeHtml(spot.highlight || '')}</p>
          </div>
          <div class="spot-footer">
            <p class="spot-address">${escapeHtml(spot.address || '')}</p>
            <div class="card-actions">
              <a href="${spotDetailUrl}" class="spot-detail-link">詳細・口コミ</a>
              <a href="${igaMapUrl}" class="spot-map-link">マップで見る</a>
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  // 2点間の緯度経度から直線距離（km）を計算する関数（ヒュベニ・ハーバーサイン公式）
  function calcDistanceKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
});