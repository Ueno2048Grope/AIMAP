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

  // 2. URLからスポット名を取得
  const params = new URLSearchParams(window.location.search);
  const spotName = params.get('name');
  const detailContainer = document.getElementById('js-spot-detail');

  if (!spotName) {
    detailContainer.innerHTML = '<p>スポットが指定されていません。<a href="column.html" style="color:#e11d48;">一覧へ戻る</a></p>';
    return;
  }

  document.title = `${spotName} - イガナビ`;

  // 3. スプレッドシートから対象店舗データを取得
  try {
    const res = await fetch(SPREADSHEET_API_URL);
    const spots = await res.json();
    const spot = spots.find(s => s.name === spotName);

    if (!spot) {
      detailContainer.innerHTML = `<h1 class="detail-title">${escapeHtml(spotName)}</h1><p>詳細データが見つかりませんでした。</p>`;
    } else {
      const mapParams = new URLSearchParams({
        name: spot.name,
        lat: spot.lat || '',
        lng: spot.lng || '',
        comment: spot.highlight || ''
      });

      detailContainer.innerHTML = `
        <span class="detail-category">${escapeHtml(spot.category || 'SPOT')}</span>
        <h1 class="detail-title">${escapeHtml(spot.name)}</h1>
        <p class="detail-highlight">${escapeHtml(spot.highlight || '地元高校生おすすめの注目スポットです。')}</p>
        <div class="detail-meta">
          <span>📍 住所：${escapeHtml(spot.address || '三重県伊賀市')}</span>
        </div>
        <a href="index.html?${mapParams.toString()}" class="detail-map-btn">
          イガナビのマップでルートを見る →
        </a>
      `;
    }
  } catch (err) {
    console.error(err);
    detailContainer.innerHTML = '<p>店舗情報の読み込みに失敗しました。</p>';
  }

  // 4. スプレッドシート「reviews」シートから全員の口コミを読み込み・投稿
  const reviewForm = document.getElementById('js-review-form');
  const reviewList = document.getElementById('js-review-list');

  async function loadReviews() {
    reviewList.innerHTML = '<p style="color:#71717a; font-size:0.85rem;">口コミを読み込み中...</p>';
    try {
      const url = `${SPREADSHEET_API_URL}?type=reviews&spot=${encodeURIComponent(spotName)}`;
      const res = await fetch(url);
      const reviews = await res.json();

      if (!reviews || reviews.length === 0) {
        reviewList.innerHTML = `
          <div class="review-item">
            <p class="review-body" style="color:#a1a1aa;">まだ口コミが投稿されていません。最初のレビューを書いてみよう！</p>
          </div>
        `;
        return;
      }

      reviewList.innerHTML = reviews.map(r => {
        const rating = Math.min(5, Math.max(1, Number(r.rating) || 5));
        return `
          <div class="review-item">
            <div class="review-item-head">
              <span class="review-author">${escapeHtml(r.author)}</span>
              <span class="review-stars">${'★'.repeat(rating)}${'☆'.repeat(5 - rating)}</span>
            </div>
            <p class="review-body">${escapeHtml(r.text)}</p>
            ${r.date ? `<p style="margin:8px 0 0; font-size:0.72rem; color:#71717a;">${escapeHtml(r.date)}</p>` : ''}
          </div>
        `;
      }).join('');
    } catch (err) {
      console.error('口コミ読み込みエラー:', err);
      reviewList.innerHTML = '<p style="color:#e11d48; font-size:0.85rem;">口コミの読み込みに失敗しました。</p>';
    }
  }

  if (reviewForm) {
    reviewForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const author = document.getElementById('js-reviewer-name').value.trim();
      const rating = Number(document.getElementById('js-review-rating').value);
      const text = document.getElementById('js-review-text').value.trim();
      const submitBtn = reviewForm.querySelector('.submit-review-btn');

      if (!author || !text) return;

      // 二重送信防止
      submitBtn.disabled = true;
      submitBtn.textContent = '送信中...';

      try {
        // GASのCORS制限を回避するため text/plain でJSON文字列を送信
        await fetch(SPREADSHEET_API_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'text/plain;charset=utf-8'
          },
          body: JSON.stringify({
            spot: spotName,
            author: author,
            rating: rating,
            text: text
          })
        });

        reviewForm.reset();
        // 書き込み反映を少し待ってから最新一覧を再取得
        await new Promise(resolve => setTimeout(resolve, 600));
        await loadReviews();
      } catch (err) {
        console.error('口コミ送信エラー:', err);
        alert('口コミの送信に失敗しました。ネットワーク環境を確認してください。');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = '口コミを投稿する';
      }
    });
  }

  // 初回読み込み
  loadReviews();

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
});