const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { createEventBus } = require('../src/events/eventBus');

describe('eventBus', () => {
  let bus;

  beforeEach(() => {
    bus = createEventBus();
  });

  it('delivers payload to subscribers of the same topic', () => {
    const received = [];
    bus.subscribe('log', (payload) => received.push(payload));

    bus.emit('log', { level: 'warn', message: 'x', ts: 1 });

    assert.equal(received.length, 1);
    assert.deepEqual(received[0], { level: 'warn', message: 'x', ts: 1 });
  });

  it('notifies every subscriber', () => {
    let a = 0;
    let b = 0;
    bus.subscribe('log', () => {
      a += 1;
    });
    bus.subscribe('log', () => {
      b += 1;
    });

    bus.emit('log', { level: 'info', message: 'hi', ts: 2 });

    assert.equal(a, 1);
    assert.equal(b, 1);
  });

  it('does not deliver to other topics', () => {
    const received = [];
    bus.subscribe('stats', (payload) => received.push(payload));

    bus.emit('log', { level: 'info', message: 'nope', ts: 3 });

    assert.equal(received.length, 0);
  });

  it('unsubscribe stops further delivery', () => {
    const received = [];
    const unsub = bus.subscribe('log', (payload) => received.push(payload));
    unsub();

    bus.emit('log', { level: 'ok', message: 'gone', ts: 4 });

    assert.equal(received.length, 0);
  });

  it('swallows subscriber errors so emit does not throw', () => {
    bus.subscribe('log', () => {
      throw new Error('boom');
    });
    const received = [];
    bus.subscribe('log', (payload) => received.push(payload));

    assert.doesNotThrow(() => {
      bus.emit('log', { level: 'err', message: 'still', ts: 5 });
    });
    assert.equal(received.length, 1);
  });
});

describe('logger emits on bus', () => {
  it('log.warn emits structured log event', () => {
    // Fresh require path: logger uses shared bus singleton
    const bus = require('../src/events/eventBus');
    const log = require('../src/utils/logger');
    const received = [];
    const unsub = bus.subscribe('log', (payload) => received.push(payload));

    log.warn('humanClick lỗi — dùng click DOM');

    unsub();
    assert.equal(received.length, 1);
    assert.equal(received[0].level, 'warn');
    assert.equal(received[0].message, 'humanClick lỗi — dùng click DOM');
    assert.equal(typeof received[0].ts, 'number');
  });
});
