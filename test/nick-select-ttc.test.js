const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { findNickSelectActionInHtml } = require('../src/services/nickSelectTtc');

describe('findNickSelectActionInHtml', () => {
  it('finds button in the same table row as the uid', () => {
    const html = `
      <table>
        <tr>
          <td>123456789012345</td>
          <td>My Page</td>
          <td><button type="button">Chọn</button></td>
        </tr>
        <tr>
          <td>999999999999999</td>
          <td>Other</td>
          <td><button type="button">Chọn</button></td>
        </tr>
      </table>
    `;
    const hit = findNickSelectActionInHtml(html, '123456789012345');
    assert.ok(hit);
    assert.equal(hit.kind, 'button');
    assert.match(hit.text, /chọn/i);
  });

  it('returns null when uid missing', () => {
    const html = `<table><tr><td>111</td><td><button>Chọn</button></td></tr></table>`;
    assert.equal(findNickSelectActionInHtml(html, '123456789012345'), null);
  });
});
