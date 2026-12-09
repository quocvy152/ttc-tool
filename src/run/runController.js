/**
 * Run lifecycle: idle → starting → running ↔ pausing → paused → running
 */

/**
 * @typedef {'idle' | 'starting' | 'running' | 'pausing' | 'paused' | 'stopping' | 'error'} RunState
 */

/**
 * @param {object} opts
 * @param {{ emit: Function }} opts.bus
 * @param {() => Promise<void>} opts.startSession
 * @param {() => Promise<void>} [opts.continueSession]
 */
function createRunController(opts) {
  const { bus, startSession, continueSession } = opts;
  /** @type {RunState} */
  let state = 'idle';

  function emitState() {
    bus.emit('run', { state, ts: Date.now() });
  }

  function setState(next) {
    if (state === next) return;
    state = next;
    emitState();
  }

  function getState() {
    return state;
  }

  function shouldPauseAfterJob() {
    return state === 'pausing';
  }

  function notifyRunning() {
    if (state === 'starting' || state === 'pausing' || state === 'paused') {
      setState('running');
    } else if (state !== 'running') {
      setState('running');
    }
  }

  function notifyPaused() {
    if (state === 'pausing' || state === 'running') {
      setState('paused');
    }
  }

  function notifyIdle() {
    setState('idle');
  }

  function notifyError() {
    setState('error');
  }

  async function start() {
    if (state !== 'idle' && state !== 'error') {
      return false;
    }
    setState('starting');
    try {
      await startSession();
      if (state === 'starting') setState('running');
      return true;
    } catch (err) {
      setState('error');
      throw err;
    }
  }

  function pause() {
    if (state !== 'running') return false;
    setState('pausing');
    return true;
  }

  async function resume() {
    if (state !== 'paused') return false;
    setState('starting');
    try {
      if (typeof continueSession === 'function') {
        await continueSession();
      } else {
        await startSession();
      }
      if (state === 'starting') setState('running');
      return true;
    } catch (err) {
      setState('error');
      throw err;
    }
  }

  return {
    getState,
    start,
    pause,
    resume,
    shouldPauseAfterJob,
    notifyRunning,
    notifyPaused,
    notifyIdle,
    notifyError,
  };
}

module.exports = { createRunController };
