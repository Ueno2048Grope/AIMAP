document.addEventListener('DOMContentLoaded', async () => {
  const SPREADSHEET_API_URL = "https://script.google.com/macros/s/AKfycby4NkvWgaRJ4PsI9drI16RxOZhFFuTZotSUnptbiA6Nf1T96zPw7n1KYRdNmU5CMPKp/exec";

  // 1. ハンバーガーメニュー開閉（index.js と完全共通）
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

  // 2. スプレッドシートデータの読み込みと描画
  const listContainer = document.getElementById('js-column-list');
  const filterBar = document.getElementById('js-filter-bar');
  let allSpots = [];

  try {
    const res = await fetch(SPREADSHEET_API_URL);
    allSpots = await res.json();

    if (!allSpots || allSpots.length === 0) {
      listContainer.innerHTML = '<p class="loading-text">登録されているスポットがまだありません。</p>';
      return;
    }

    // カテゴリ一覧を自動生成
    const categories = [...new Set(allSpots.map(s => s.category).filter(Boolean))];
    categories.forEach(cat => {
      const btn = document.createElement('button');
      btn.className = 'filter-btn';
      btn.dataset.category = cat;
      btn.textContent = cat;
      filterBar.appendChild(btn);
    });

    filterBar.addEventListener('click', (e) => {
      if (!e.target.classList.contains('filter-btn')) return;

      document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('is-active'));
      e.target.classList.add('is-active');

      const selected = e.target.dataset.category;
      const filtered = selected === 'all'
        ? allSpots
        : allSpots.filter(s => s.category === selected);

      renderCards(filtered);
    });

    renderCards(allSpots);
  } catch (err) {
    console.error('データ取得エラー:', err);
    listContainer.innerHTML = '<p class="loading-text">データの読み込みに失敗しました。</p>';
  }

  function renderCards(spots) {
    listContainer.innerHTML = spots.map(spot => {
      // イガナビのトップページ（index.html）のマップに直接スポット情報を渡すURLを生成
      const params = new URLSearchParams({
        name: spot.name || '',
        lat: spot.lat || '',
        lng: spot.lng || '',
        comment: spot.highlight || ''
      });
      const igaMapUrl = `index.html?${params.toString()}`;
      const spotDetailUrl = `spot.html?name=${encodeURIComponent(spot.name || '')}`;

      return `
        <article class="spot-card">
          <div>
            <span class="spot-category">${escapeHtml(spot.category || 'SPOT')}</span>
            <h3 class="spot-name">
              <a href="${spotDetailUrl}" style="color: inherit; text-decoration: none;">${escapeHtml(spot.name)}</a>
            </h3>
            <p class="spot-highlight">${escapeHtml(spot.highlight || '')}</p>
          </div>
          <div class="spot-footer">
            <p class="spot-address">${escapeHtml(spot.address || '')}</p>
            <div style="display: flex; gap: 8px;">
              <a href="${spotDetailUrl}" class="spot-map-link" style="background: rgba(255,255,255,0.08); color: #f4f4f5; border: 1px solid rgba(255,255,255,0.15);">
                詳細・口コミ
              </a>
              <a href="${igaMapUrl}" class="spot-map-link">
                マップで見る
              </a>
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
});