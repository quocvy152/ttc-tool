const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = (() => {
  try {
    return { JSDOM: null };
  } catch {
    return { JSDOM: null };
  }
})();

/**
 * Mirror of core UID extraction heuristics used in nickService page.evaluate
 * — unit-testable without Puppeteer.
 */
function parseNicksFromHtml(html) {
  // Minimal DOM via regex/table fallback for CI without jsdom dependency
  const map = new Map();
  const isUid = (s) => /^\d{8,20}$/.test(String(s || '').trim());
  const normalize = (s) => (s || '').replace(/\s+/g, ' ').trim();

  function add(id, name) {
    const uid = String(id || '').trim();
    if (!isUid(uid)) return;
    if (!map.has(uid)) map.set(uid, { id: uid, name: normalize(name) || uid });
  }

  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let row;
  while ((row = rowRe.exec(html))) {
    const cells = [...row[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) =>
      normalize(m[1].replace(/<[^>]+>/g, ''))
    );
    const uid = cells.find((c) => isUid(c));
    if (!uid) continue;
    const name = cells.find((c) => c && c !== uid && !/^\d+$/.test(c)) || '';
    add(uid, name);
  }

  const profileRe = /facebook\.com\/profile\.php\?id=(\d{8,20})/gi;
  let m;
  while ((m = profileRe.exec(html))) add(m[1], '');

  return Array.from(map.values());
}

describe('nick list parse heuristics', () => {
  it('extracts uid + name from table rows', () => {
    const html = `
      <table>
        <tr><th>STT</th><th>ID</th><th>Tên</th></tr>
        <tr><td>1</td><td>100012345678901</td><td>Nick Alpha</td></tr>
        <tr><td>2</td><td>100098765432109</td><td>Nick Beta</td></tr>
      </table>
    `;
    const nicks = parseNicksFromHtml(html);
    assert.equal(nicks.length, 2);
    assert.equal(nicks[0].id, '100012345678901');
    assert.equal(nicks[0].name, 'Nick Alpha');
  });

  it('extracts uid from facebook profile links', () => {
    const html = `<a href="https://facebook.com/profile.php?id=100011122233344">Xem</a>`;
    const nicks = parseNicksFromHtml(html);
    assert.equal(nicks.length, 1);
    assert.equal(nicks[0].id, '100011122233344');
  });
});

void JSDOM;
