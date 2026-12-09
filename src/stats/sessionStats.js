/**
 * Session counters for the current bot run.
 */

function emptyStats() {
  return {
    jobsStarted: 0,
    jobsSucceeded: 0,
    jobsFailed: 0,
    jobsSkipped: 0,
    errors: 0,
    warnings: 0,
    xuEarned: 0,
    startedAt: null,
    updatedAt: null,
  };
}

/**
 * @param {{ subscribe: Function, emit: Function }} bus
 */
function createSessionStats(bus) {
  let stats = emptyStats();
  let unsub = null;

  function publish() {
    stats.updatedAt = Date.now();
    bus.emit('stats', snapshot());
  }

  function snapshot() {
    return { ...stats };
  }

  function reset() {
    stats = emptyStats();
    stats.startedAt = Date.now();
    stats.updatedAt = stats.startedAt;
    bus.emit('stats', snapshot());
  }

  function touch() {
    if (!stats.startedAt) stats.startedAt = Date.now();
  }

  /** Một lần đã mở link FB và chạy xong perform (hoặc thất bại khi mở tab). */
  function recordJobStarted() {
    touch();
    stats.jobsStarted += 1;
    publish();
  }

  /** Action trên FB thành công (follow/like/…) — không gắn với claim xu. */
  function recordJobSucceeded() {
    touch();
    stats.jobsSucceeded += 1;
    publish();
  }

  /** Mở được / không mở được tab nhưng không hoàn thành action. */
  function recordJobFailed() {
    touch();
    stats.jobsFailed += 1;
    publish();
  }

  /** Tăng khi claim xu thành công. */
  function recordXuEarned(n = 1) {
    touch();
    stats.xuEarned += Number(n) || 0;
    publish();
  }

  function onLog(payload) {
    if (!payload || !payload.level) return;
    if (payload.level === 'warn') {
      stats.warnings += 1;
      publish();
    } else if (payload.level === 'err') {
      stats.errors += 1;
      publish();
    } else if (payload.level === 'skip') {
      stats.jobsSkipped += 1;
      publish();
    }
  }

  unsub = bus.subscribe('log', onLog);

  function dispose() {
    if (unsub) {
      unsub();
      unsub = null;
    }
  }

  return {
    snapshot,
    reset,
    recordJobStarted,
    recordJobSucceeded,
    recordJobFailed,
    recordXuEarned,
    dispose,
  };
}

module.exports = { createSessionStats };
