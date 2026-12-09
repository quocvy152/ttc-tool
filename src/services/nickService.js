const config = require('../config');
const log = require('../utils/logger');
const { getActingPageId } = require('./fbPageService');

const FB_CONFIG_URL = 'https://tuongtaccheo.com/cauhinh/facebook.php';

/**
 * UID Facebook đang login trong profile (cookie c_user).
 * @param {import('puppeteer').Page} page
 * @returns {Promise<string|null>}
 */
async function getActiveFacebookId(page) {
  try {
    const cookies = await page.cookies(
      'https://www.facebook.com',
      'https://facebook.com',
      'https://m.facebook.com',
      'https://www.facebook.com/'
    );
    const cUser = cookies.find((c) => c.name === 'c_user');
    if (cUser?.value) return String(cUser.value);
  } catch {
    // ignore
  }

  try {
    const client = await page.createCDPSession();
    const { cookies } = await client.send('Network.getAllCookies');
    const cUser = (cookies || []).find(
      (c) =>
        c.name === 'c_user' &&
        /facebook\.com$/i.test(String(c.domain || '').replace(/^\./, ''))
    );
    return cUser?.value ? String(cUser.value) : null;
  } catch {
    return null;
  }
}

/**
 * Parse list nick từ DOM trang cấu hình TTC.
 * Heuristic: bảng / list chứa UID số dài + tên gần đó.
 */
async function parseNickListFromPage(page) {
  return page.evaluate(() => {
    const normalize = (s) => (s || '').replace(/\s+/g, ' ').trim();
    const isUid = (s) => /^\d{8,20}$/.test(String(s || '').trim());
    /** @type {Map<string, { id: string, name: string, note: string }>} */
    const map = new Map();

    function add(id, name, note) {
      const uid = String(id || '').trim();
      if (!isUid(uid)) return;
      const prev = map.get(uid);
      const cleanName = normalize(name);
      const cleanNote = normalize(note);
      if (!prev) {
        map.set(uid, {
          id: uid,
          name: cleanName || uid,
          note: cleanNote,
        });
        return;
      }
      if (cleanName && (prev.name === prev.id || cleanName.length > prev.name.length)) {
        prev.name = cleanName;
      }
      if (cleanNote && !prev.note) prev.note = cleanNote;
    }

    // 1) Rows in tables
    document.querySelectorAll('table tr').forEach((tr) => {
      const cells = Array.from(tr.querySelectorAll('td, th')).map((c) =>
        normalize(c.innerText || c.textContent)
      );
      if (cells.length < 2) return;
      if (/^(stt|id|#)$/i.test(cells[0]) && /facebook|tên|name|uid/i.test(cells.join(' '))) {
        return; // header
      }
      let uid = cells.find((c) => isUid(c));
      if (!uid) {
        const joined = cells.join(' ');
        const m = joined.match(/\b(\d{8,20})\b/);
        if (m) uid = m[1];
      }
      if (!uid) return;
      const name =
        cells.find((c) => c && c !== uid && !/^\d+$/.test(c) && c.length < 80) || '';
      add(uid, name, cells.filter((c) => c && c !== uid && c !== name).slice(0, 2).join(' · '));
    });

    // 2) Cards / list items with data attributes
    document.querySelectorAll('[data-id], [data-uid], [data-fb], [data-facebook]').forEach((el) => {
      const uid =
        el.getAttribute('data-id') ||
        el.getAttribute('data-uid') ||
        el.getAttribute('data-fb') ||
        el.getAttribute('data-facebook');
      const name = normalize(
        el.getAttribute('data-name') ||
          el.querySelector('.name, .ten, strong, b, h3, h4')?.textContent ||
          ''
      );
      add(uid, name, '');
    });

    // 3) Inputs hidden / selects holding UIDs
    document.querySelectorAll('input, option, select').forEach((el) => {
      const val = el.value || el.getAttribute('value') || '';
      if (isUid(val)) {
        const label = normalize(el.textContent || el.getAttribute('data-name') || '');
        add(val, label && label !== val ? label : '', '');
      }
    });

    // 4) Links to facebook profiles
    document.querySelectorAll('a[href*="facebook.com"]').forEach((a) => {
      const href = a.getAttribute('href') || '';
      const m =
        href.match(/facebook\.com\/profile\.php\?id=(\d{8,20})/i) ||
        href.match(/facebook\.com\/(\d{8,20})(?:\/|$|\?)/i);
      if (m) add(m[1], normalize(a.innerText || a.textContent), '');
    });

    // 5) Any element text that is pure UID next to a name sibling
    document.querySelectorAll('span, div, p, li').forEach((el) => {
      const t = normalize(el.textContent);
      if (!isUid(t)) return;
      if (t.length > 20) return;
      const parent = el.parentElement;
      if (!parent) return;
      const siblingText = normalize(parent.innerText || '').replace(t, '').trim();
      const name = siblingText.split('\n')[0].slice(0, 80);
      add(t, name, '');
    });

    return Array.from(map.values());
  });
}

/**
 * Đọc list nick từ trang cấu hình FB.
 * Ưu tiên tab phụ để không phá trang nhiệm vụ đang chạy.
 * @param {import('puppeteer').Browser} browser
 * @param {import('puppeteer').Page} [sessionPage] trang đã có cookie TTC (fallback)
 */
async function loadConfiguredNicks(browser, sessionPage) {
  log.wait('Đang đọc danh sách nick từ /cauhinh/facebook.php…');

  let page = null;
  let openedExtra = false;
  try {
    page = await browser.newPage();
    openedExtra = true;
  } catch {
    page = sessionPage;
  }

  if (!page) {
    throw new Error('Không có page để đọc cấu hình nick');
  }

  try {
    await page.goto(FB_CONFIG_URL, {
      waitUntil: 'domcontentloaded',
      timeout: config.timeouts.navigation,
    });
    await new Promise((r) => setTimeout(r, 600));

    const nicks = await parseNickListFromPage(page);
    const probePage = sessionPage || page;
    const pageId = await getActingPageId(probePage);
    const userId = await getActiveFacebookId(probePage);
    // Prefer Page identity (i_user) when acting as a Page; else personal c_user.
    const activeId = pageId || userId;

    log.info(
      nicks.length
        ? `Có ${nicks.length} nick trên TTC` +
            (pageId
              ? ` · đang chạy (Page i_user): ${pageId}`
              : userId
                ? ` · đang chạy (c_user): ${userId}`
                : ' · chưa thấy i_user/c_user')
        : 'Không parse được nick nào trên trang cấu hình — kiểm tra layout TTC'
    );

    return {
      nicks,
      activeId,
      fetchedAt: Date.now(),
      source: FB_CONFIG_URL,
    };
  } finally {
    if (openedExtra && page) {
      try {
        await page.close({ runBeforeUnload: false });
      } catch {
        // ignore
      }
    }
  }
}

module.exports = {
  FB_CONFIG_URL,
  getActiveFacebookId,
  parseNickListFromPage,
  loadConfiguredNicks,
};
