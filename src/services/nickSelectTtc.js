const config = require('../config');
const log = require('../utils/logger');

const FB_CONFIG_URL = 'https://tuongtaccheo.com/cauhinh/facebook.php';

const SELECT_LABEL =
  /^(chọn|chọn nick|dùng|sử dụng|cấu hình|set|active|ok|✓|✔)$/i;
const SELECT_LABEL_SOFT =
  /chọn|dùng nick|sử dụng|cấu hình|đặt.*chạy|set as|activate/i;

/**
 * Heuristic (no DOM): locate a plausible select control near a UID in HTML.
 * Used by unit tests; runtime uses page.evaluate with live DOM.
 * @param {string} html
 * @param {string} nickId
 * @returns {{ kind: string, text: string } | null}
 */
function findNickSelectActionInHtml(html, nickId) {
  const uid = String(nickId || '').trim();
  if (!uid || !html) return null;

  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let row;
  while ((row = rowRe.exec(html))) {
    const chunk = row[1];
    if (!chunk.includes(uid)) continue;

    const btnRe =
      /<(button|a|input)([^>]*)>([\s\S]*?)<\/\1>|<input([^>]*type=["']?(?:button|submit|radio|checkbox)["']?[^>]*)\/?>/gi;
    let m;
    while ((m = btnRe.exec(chunk))) {
      const tag = (m[1] || 'input').toLowerCase();
      const attrs = m[2] || m[4] || '';
      const inner = (m[3] || '').replace(/<[^>]+>/g, '').trim();
      const value = /value=["']([^"']*)["']/i.exec(attrs);
      const text = inner || (value && value[1]) || '';
      if (SELECT_LABEL.test(text) || SELECT_LABEL_SOFT.test(text) || !text) {
        if (tag === 'input' && /radio|checkbox/i.test(attrs)) {
          return { kind: 'input', text: text || 'input' };
        }
        return { kind: tag === 'a' ? 'link' : 'button', text: text || tag };
      }
    }
  }
  return null;
}

/**
 * Click “đặt nick chạy” for `nickId` on TTC facebook config page.
 * @param {import('puppeteer').Browser} browser
 * @param {string} nickId
 * @param {import('puppeteer').Page} [sessionPage]
 * @returns {Promise<{ ok: true, id: string } | { ok: false, error: string }>}
 */
async function selectNickOnTtc(browser, nickId, sessionPage) {
  const id = String(nickId || '').trim();
  if (!/^\d{8,20}$/.test(id)) {
    return { ok: false, error: `Id nick không hợp lệ: ${nickId}` };
  }

  log.wait(`TTC: đang chọn nick ${id} trên /cauhinh/facebook.php…`);

  let page = null;
  let openedExtra = false;
  try {
    page = await browser.newPage();
    openedExtra = true;
  } catch {
    page = sessionPage;
  }
  if (!page) {
    return { ok: false, error: 'Không có page để chọn nick trên TTC' };
  }

  try {
    await page.goto(FB_CONFIG_URL, {
      waitUntil: 'domcontentloaded',
      timeout: config.timeouts.navigation,
    });
    await new Promise((r) => setTimeout(r, 700));

    const result = await page.evaluate(
      (targetId, labelReSource, softReSource) => {
        const labelRe = new RegExp(labelReSource, 'i');
        const softRe = new RegExp(softReSource, 'i');
        const normalize = (s) => (s || '').replace(/\s+/g, ' ').trim();
        const isVisible = (el) => {
          if (!el || !(el instanceof Element)) return false;
          const st = window.getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden') return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };

        /** @type {Element[]} */
        const candidates = [];

        document.querySelectorAll('tr').forEach((tr) => {
          const text = normalize(tr.innerText || tr.textContent);
          if (!text.includes(targetId)) return;
          candidates.push(tr);
        });
        document.querySelectorAll('li, .card, .item, .row, div').forEach((el) => {
          const t = normalize(el.innerText || el.textContent);
          if (!t.includes(targetId)) return;
          if (t.length > 400) return;
          candidates.push(el);
        });

        function scoreControl(el) {
          const tag = el.tagName.toLowerCase();
          const text = normalize(
            el.getAttribute('aria-label') ||
              el.getAttribute('title') ||
              el.getAttribute('value') ||
              el.innerText ||
              el.textContent ||
              ''
          );
          let score = 0;
          if (labelRe.test(text)) score += 5;
          else if (softRe.test(text)) score += 3;
          if (tag === 'button' || el.getAttribute('role') === 'button') score += 2;
          if (tag === 'a') score += 1;
          if (tag === 'input') {
            const type = (el.getAttribute('type') || '').toLowerCase();
            if (type === 'radio' || type === 'checkbox' || type === 'submit') {
              score += 2;
            }
          }
          if (/disabled|secondary|xóa|xoá|delete|remove|sửa|edit/i.test(text)) {
            score -= 4;
          }
          return { score, text };
        }

        function pickIn(root) {
          const controls = root.querySelectorAll(
            'button, a, input[type="button"], input[type="submit"], input[type="radio"], input[type="checkbox"], [role="button"]'
          );
          let best = null;
          let bestScore = 0;
          for (const el of controls) {
            if (!isVisible(el)) continue;
            const { score, text } = scoreControl(el);
            if (score > bestScore) {
              bestScore = score;
              best = { el, text, score };
            }
          }
          return bestScore >= 2 ? best : null;
        }

        for (const root of candidates) {
          const hit = pickIn(root);
          if (hit) {
            hit.el.click();
            return { clicked: true, text: hit.text, via: 'row' };
          }
        }

        // Fallback: any visible control whose nearby text contains the uid
        const all = document.querySelectorAll(
          'button, a, input[type="button"], input[type="submit"], [role="button"]'
        );
        for (const el of all) {
          if (!isVisible(el)) continue;
          const { score, text } = scoreControl(el);
          if (score < 3) continue;
          const parent = el.closest('tr, li, .card, .item, form, div');
          const ctx = normalize(parent?.innerText || '');
          if (ctx.includes(targetId)) {
            el.click();
            return { clicked: true, text, via: 'fallback' };
          }
        }

        const hasUid = (document.body?.innerText || '').includes(targetId);
        return {
          clicked: false,
          error: hasUid
            ? 'Thấy nick trên trang nhưng không tìm thấy nút chọn'
            : 'Không thấy nick trên trang cấu hình TTC',
        };
      },
      id,
      SELECT_LABEL.source,
      SELECT_LABEL_SOFT.source
    );

    if (!result.clicked) {
      return { ok: false, error: result.error || 'Không chọn được nick trên TTC' };
    }

    await new Promise((r) => setTimeout(r, 900));
    log.ok(`TTC: đã bấm “${result.text || 'chọn'}” cho nick ${id}`);
    return { ok: true, id };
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
  findNickSelectActionInHtml,
  selectNickOnTtc,
  SELECT_LABEL,
  SELECT_LABEL_SOFT,
};
