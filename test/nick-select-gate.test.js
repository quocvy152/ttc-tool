const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { validateNickSelectRequest } = require('../src/services/nickSelectGate');

describe('validateNickSelectRequest', () => {
  it('rejects empty id with 400', () => {
    const r = validateNickSelectRequest({
      runState: 'paused',
      hasBrowser: true,
      switching: false,
      id: '  ',
    });
    assert.equal(r.ok, false);
    assert.equal(r.status, 400);
  });

  it('rejects when not paused with 409', () => {
    for (const runState of ['idle', 'running', 'pausing', 'starting', 'error']) {
      const r = validateNickSelectRequest({
        runState,
        hasBrowser: true,
        switching: false,
        id: '10001',
      });
      assert.equal(r.ok, false, runState);
      assert.equal(r.status, 409, runState);
    }
  });

  it('rejects when browser missing with 409', () => {
    const r = validateNickSelectRequest({
      runState: 'paused',
      hasBrowser: false,
      switching: false,
      id: '10001',
    });
    assert.equal(r.ok, false);
    assert.equal(r.status, 409);
  });

  it('rejects when already switching with 409', () => {
    const r = validateNickSelectRequest({
      runState: 'paused',
      hasBrowser: true,
      switching: true,
      id: '10001',
    });
    assert.equal(r.ok, false);
    assert.equal(r.status, 409);
  });

  it('allows paused + browser + id', () => {
    const r = validateNickSelectRequest({
      runState: 'paused',
      hasBrowser: true,
      switching: false,
      id: '10001',
    });
    assert.equal(r.ok, true);
    assert.equal(r.id, '10001');
  });
});
