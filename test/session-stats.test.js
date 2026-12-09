const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { createEventBus } = require('../src/events/eventBus');
const { createSessionStats } = require('../src/stats/sessionStats');

describe('sessionStats', () => {
  let bus;
  let stats;

  beforeEach(() => {
    bus = createEventBus();
    stats = createSessionStats(bus);
  });

  it('counts warn/err/skip from log events', () => {
    bus.emit('log', { ts: 1, level: 'warn', message: 'w' });
    bus.emit('log', { ts: 2, level: 'err', message: 'e' });
    bus.emit('log', { ts: 3, level: 'skip', message: 's' });
    bus.emit('log', { ts: 4, level: 'info', message: 'i' });

    const snap = stats.snapshot();
    assert.equal(snap.warnings, 1);
    assert.equal(snap.errors, 1);
    assert.equal(snap.jobsSkipped, 1);
    assert.equal(snap.jobsStarted, 0);
  });

  it('records action success separately from xu claim', () => {
    stats.recordJobStarted();
    stats.recordJobSucceeded();
    stats.recordXuEarned(1);
    stats.recordJobStarted();
    stats.recordJobFailed();

    const snap = stats.snapshot();
    assert.equal(snap.jobsStarted, 2);
    assert.equal(snap.jobsSucceeded, 1);
    assert.equal(snap.jobsFailed, 1);
    assert.equal(snap.xuEarned, 1);
  });

  it('emits stats topic on updates', () => {
    const received = [];
    bus.subscribe('stats', (payload) => received.push(payload));

    stats.recordJobStarted();

    assert.equal(received.length, 1);
    assert.equal(received[0].jobsStarted, 1);
  });

  it('reset clears counters', () => {
    stats.recordJobStarted();
    stats.recordJobSucceeded();
    stats.recordJobFailed();
    stats.recordXuEarned(2);
    bus.emit('log', { ts: 1, level: 'warn', message: 'w' });

    stats.reset();
    const snap = stats.snapshot();

    assert.equal(snap.jobsStarted, 0);
    assert.equal(snap.jobsSucceeded, 0);
    assert.equal(snap.jobsFailed, 0);
    assert.equal(snap.xuEarned, 0);
    assert.equal(snap.warnings, 0);
    assert.ok(snap.startedAt === null || typeof snap.startedAt === 'number');
  });
});
