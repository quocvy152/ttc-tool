const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { createEventBus } = require('../src/events/eventBus');
const { createRunController } = require('../src/run/runController');

describe('runController', () => {
  let bus;
  let states;
  let controller;
  let sessionCalls;

  beforeEach(() => {
    bus = createEventBus();
    states = [];
    bus.subscribe('run', (payload) => states.push(payload.state));
    sessionCalls = { start: 0, continue: 0 };

    controller = createRunController({
      bus,
      async startSession() {
        sessionCalls.start += 1;
        controller.notifyRunning();
      },
      async continueSession() {
        sessionCalls.continue += 1;
        controller.notifyRunning();
      },
    });
  });

  it('idle → starting → running on start', async () => {
    assert.equal(controller.getState(), 'idle');
    await controller.start();
    assert.deepEqual(states, ['starting', 'running']);
    assert.equal(controller.getState(), 'running');
    assert.equal(sessionCalls.start, 1);
  });

  it('running → pausing → paused via notifyPaused', async () => {
    await controller.start();
    states.length = 0;

    const ok = controller.pause();
    assert.equal(ok, true);
    assert.equal(controller.getState(), 'pausing');
    assert.equal(controller.shouldPauseAfterJob(), true);

    controller.notifyPaused();
    assert.equal(controller.getState(), 'paused');
    assert.deepEqual(states, ['pausing', 'paused']);
  });

  it('paused → running on continue', async () => {
    await controller.start();
    controller.pause();
    controller.notifyPaused();
    states.length = 0;

    await controller.resume();
    assert.equal(controller.getState(), 'running');
    assert.equal(sessionCalls.continue, 1);
    assert.deepEqual(states, ['starting', 'running']);
  });

  it('pause while idle is no-op', () => {
    const ok = controller.pause();
    assert.equal(ok, false);
    assert.equal(controller.getState(), 'idle');
    assert.equal(states.length, 0);
  });

  it('start while running is no-op', async () => {
    await controller.start();
    await controller.start();
    assert.equal(sessionCalls.start, 1);
  });

  it('notifyIdle after session ends', async () => {
    await controller.start();
    controller.notifyIdle();
    assert.equal(controller.getState(), 'idle');
  });
});
