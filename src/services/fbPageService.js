const config = require('../config');
const log = require('../utils/logger');

/**
 * Cookie `i_user` = Page đang “acting as” (khác `c_user` = user account).
 * @param {import('puppeteer').Page} page
 * @returns {Promise<string|null>}
 */
async function getActingPageId(page) {
  try {
    const cookies = await page.cookies(
      'https://www.facebook.com',
      'https://facebook.com',
      'https://www.facebook.com/'
    );
    const iUser = cookies.find((c) => c.name === 'i_user');
    if (iUser?.value) return String(iUser.value);
  } catch {
    // ignore
  }
  try {
    const client = await page.createCDPSession();
    const { cookies } = await client.send('Network.getAllCookies');
    const iUser = (cookies || []).find(
      (c) =>
        c.name === 'i_user' &&
        /facebook\.com$/i.test(String(c.domain || '').replace(/^\./, ''))
    );
    return iUser?.value ? String(iUser.value) : null;
  } catch {
    return null;
  }
}

/**
 * @param {import('puppeteer').Page} page
 * @param {string} pageId
 * @param {string} [pageName]
 */
async function tryClickPageInSwitcher(page, pageId, pageName) {
  return page.evaluate(
    (id, name) => {
      const normalize = (s) => (s || '').replace(/\s+/g, ' ').trim();
      const wantName = normalize(name);
      const nodes = Array.from(
        document.querySelectorAll(
          '[role="dialog"] [role="listitem"], [role="dialog"] [role="option"], [role="dialog"] [role="button"], [role="listbox"] [role="option"], [role="menu"] [role="menuitem"], div[role="listitem"]'
        )
      );
      const scored = [];
      for (const el of nodes) {
        const t = normalize(el.innerText || el.textContent);
        const aria = normalize(el.getAttribute('aria-label'));
        const blob = `${t} ${aria}`;
        let score = 0;
        if (blob.includes(id)) score += 5;
        if (wantName && blob.toLowerCase().includes(wantName.toLowerCase())) {
          score += 3;
        }
        if (score > 0) scored.push({ el, score, t });
      }
      scored.sort((a, b) => b.score - a.score);
      if (!scored.length) return { clicked: false };
      scored[0].el.click();
      return { clicked: true, text: scored[0].t.slice(0, 80) };
    },
    pageId,
    pageName || ''
  );
}

/**
 * Mở profile / account switcher (UI FB đa dạng).
 * @param {import('puppeteer').Page} page
 */
async function openProfileSwitcher(page) {
  const selectors = [
    '[aria-label="Your profile"]',
    '[aria-label="Trang cá nhân của bạn"]',
    '[aria-label="Account"]',
    '[aria-label="Tài khoản"]',
    '[aria-label="Controls and Settings"]',
    'div[role="banner"] [role="button"][aria-label*="profile" i]',
    'div[role="banner"] [role="button"][aria-label*="cá nhân" i]',
  ];
  for (const sel of selectors) {
    const el = await page.$(sel);
    if (!el) continue;
    try {
      await el.click();
      await new Promise((r) => setTimeout(r, 600));
      return true;
    } catch {
      // try next
    }
  }

  // Fallback: click last circular image-ish button in banner
  const clicked = await page.evaluate(() => {
    const banner = document.querySelector('div[role="banner"]');
    if (!banner) return false;
    const buttons = Array.from(banner.querySelectorAll('[role="button"]'));
    const last = buttons[buttons.length - 1];
    if (!last) return false;
    last.click();
    return true;
  });
  if (clicked) await new Promise((r) => setTimeout(r, 600));
  return clicked;
}

/**
 * @param {import('puppeteer').Page} page
 */
async function clickSeeAllProfiles(page) {
  const labels = [
    'See all profiles',
    'Xem tất cả trang cá nhân',
    'See all Pages',
    'Xem tất cả Trang',
    'Switch profile',
    'Chuyển trang cá nhân',
  ];
  return page.evaluate((ls) => {
    const normalize = (s) => (s || '').replace(/\s+/g, ' ').trim();
    const els = document.querySelectorAll(
      '[role="button"], a, span, div[role="menuitem"]'
    );
    for (const el of els) {
      const t = normalize(el.innerText || el.textContent || el.getAttribute('aria-label'));
      if (!t) continue;
      if (ls.some((l) => t === l || t.includes(l))) {
        el.click();
        return true;
      }
    }
    return false;
  }, labels);
}

/**
 * Chuyển sang Trang FB (cùng user account). Verify bằng cookie `i_user`.
 * @param {import('puppeteer').Browser} browser
 * @param {string} pageId
 * @param {{ name?: string, sessionPage?: import('puppeteer').Page }} [opts]
 */
async function switchFacebookPage(browser, pageId, opts = {}) {
  const id = String(pageId || '').trim();
  const name = opts.name ? String(opts.name).trim() : '';
  if (!/^\d{8,20}$/.test(id)) {
    return { ok: false, error: `Page id không hợp lệ: ${pageId}` };
  }

  log.wait(`FB: đang chuyển sang Trang ${id}${name ? ` (${name})` : ''}…`);

  let page = opts.sessionPage || null;
  let openedExtra = false;
  if (!page) {
    try {
      page = await browser.newPage();
      openedExtra = true;
    } catch {
      const pages = await browser.pages();
      page = pages[0] || null;
    }
  }
  if (!page) {
    return { ok: false, error: 'Không có page Facebook để chuyển Trang' };
  }

  try {
    const already = await getActingPageId(page);
    if (already && already === id) {
      log.ok(`FB: đã đang ở Trang ${id}`);
      return { ok: true, id, via: 'already' };
    }

    // Strategy 1: profile switcher UI
    await page.goto('https://www.facebook.com/', {
      waitUntil: 'domcontentloaded',
      timeout: config.timeouts.navigation,
    });
    await new Promise((r) => setTimeout(r, 800));

    await openProfileSwitcher(page);
    await clickSeeAllProfiles(page);
    await new Promise((r) => setTimeout(r, 700));

    let hit = await tryClickPageInSwitcher(page, id, name);
    if (hit.clicked) {
      await new Promise((r) => setTimeout(r, 1500));
      const acting = await getActingPageId(page);
      if (acting === id) {
        log.ok(`FB: đã chuyển Trang ${id} (switcher)`);
        return { ok: true, id, via: 'switcher' };
      }
      // Some UIs delay cookie; soft-accept if click happened and name matched
      if (hit.text && name && hit.text.toLowerCase().includes(name.toLowerCase())) {
        log.ok(`FB: đã bấm Trang “${hit.text.slice(0, 40)}” — kiểm tra i_user…`);
        await new Promise((r) => setTimeout(r, 1200));
        const again = await getActingPageId(page);
        if (again === id) {
          return { ok: true, id, via: 'switcher' };
        }
      }
    }

    // Strategy 2: open Page URL and look for Switch / Chuyển
    await page.goto(`https://www.facebook.com/${id}`, {
      waitUntil: 'domcontentloaded',
      timeout: config.timeouts.navigation,
    });
    await new Promise((r) => setTimeout(r, 1000));

    const switched = await page.evaluate(() => {
      const normalize = (s) => (s || '').replace(/\s+/g, ' ').trim();
      const labels = [
        'Switch',
        'Switch Now',
        'Chuyển',
        'Chuyển ngay',
        'Manage',
        'Quản lý',
        'Use as',
        'Dùng với tư cách',
      ];
      const els = document.querySelectorAll(
        '[role="button"], button, a[role="link"]'
      );
      for (const el of els) {
        const t = normalize(
          el.getAttribute('aria-label') || el.innerText || el.textContent
        );
        if (!t || t.length > 60) continue;
        if (labels.some((l) => t === l || t.startsWith(l))) {
          el.click();
          return { clicked: true, text: t };
        }
      }
      return { clicked: false };
    });

    if (switched.clicked) {
      await new Promise((r) => setTimeout(r, 1500));
    }

    const acting = await getActingPageId(page);
    if (acting === id) {
      log.ok(`FB: đã chuyển Trang ${id} (page url)`);
      return { ok: true, id, via: 'page-url' };
    }

    // Strategy 3: Your Pages list
    await page.goto('https://www.facebook.com/pages/?category=your_pages', {
      waitUntil: 'domcontentloaded',
      timeout: config.timeouts.navigation,
    });
    await new Promise((r) => setTimeout(r, 1000));
    hit = await page.evaluate(
      (pid, pname) => {
        const normalize = (s) => (s || '').replace(/\s+/g, ' ').trim();
        const anchors = Array.from(
          document.querySelectorAll(`a[href*="${pid}"], a[href*="profile.php"]`)
        );
        for (const a of anchors) {
          const href = a.getAttribute('href') || '';
          const t = normalize(a.innerText || a.textContent);
          if (href.includes(pid) || (pname && t.toLowerCase().includes(pname.toLowerCase()))) {
            a.click();
            return { clicked: true, text: t.slice(0, 80) };
          }
        }
        return { clicked: false };
      },
      id,
      name
    );
    if (hit.clicked) {
      await new Promise((r) => setTimeout(r, 1500));
      const again = await getActingPageId(page);
      if (again === id) {
        log.ok(`FB: đã chuyển Trang ${id} (pages list)`);
        return { ok: true, id, via: 'pages-list' };
      }
    }

    const finalActing = await getActingPageId(page);
    return {
      ok: false,
      error:
        finalActing && finalActing !== id
          ? `Không chuyển được sang Trang ${id} (đang i_user=${finalActing})`
          : `Không chuyển được sang Trang ${id} (không thấy i_user khớp)`,
    };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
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
  getActingPageId,
  switchFacebookPage,
};
