/**
 * In-process pub/sub for log / stats / run topics.
 */

function createEventBus() {
  /** @type {Map<string, Set<Function>>} */
  const topics = new Map();

  function subscribe(topic, handler) {
    if (typeof handler !== 'function') {
      throw new TypeError('handler must be a function');
    }
    let set = topics.get(topic);
    if (!set) {
      set = new Set();
      topics.set(topic, set);
    }
    set.add(handler);
    return () => {
      set.delete(handler);
      if (set.size === 0) topics.delete(topic);
    };
  }

  function emit(topic, payload) {
    const set = topics.get(topic);
    if (!set || set.size === 0) return;
    for (const handler of [...set]) {
      try {
        handler(payload);
      } catch {
        // Subscriber must not break emitters (bot loop / logger).
      }
    }
  }

  return { subscribe, emit };
}

const shared = createEventBus();

module.exports = {
  createEventBus,
  subscribe: shared.subscribe,
  emit: shared.emit,
};
