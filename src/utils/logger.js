/**
 * Logger terminal — timestamp + icon theo mức độ.
 * Mỗi dòng log cũng emit qua event-bus topic `log`.
 */

const bus = require('../events/eventBus');

const ICONS = {
  info: 'ℹ️',
  ok: '✅',
  warn: '🚨',
  err: '❌',
  boot: '🚀',
  wait: '⏳',
  task: '📋',
  coin: '💰',
  skip: '⏭️',
  round: '🔄',
  exit: '🛑',
  link: '🔗',
  search: '🔍',
};

function stamp() {
  return new Date().toLocaleTimeString('vi-VN', { hour12: false });
}

function emitLog(level, message) {
  bus.emit('log', {
    ts: Date.now(),
    level,
    message: String(message),
  });
}

function line(level, icon, message) {
  console.log(`  ${stamp()}  ${icon}  ${message}`);
  emitLog(level, message);
}

function banner(title) {
  const bar = '─'.repeat(44);
  console.log('');
  console.log(`  ┌${bar}┐`);
  console.log(`  │  ${title.padEnd(42)}│`);
  console.log(`  └${bar}┘`);
  console.log('');
}

function divider(label = '') {
  if (label) {
    console.log(`  ── ${label} ${'─'.repeat(Math.max(8, 36 - label.length))}`);
  } else {
    console.log(`  ${'─'.repeat(46)}`);
  }
}

function info(msg) {
  line('info', ICONS.info, msg);
}

function ok(msg) {
  line('ok', ICONS.ok, msg);
}

function warn(msg) {
  line('warn', ICONS.warn, msg);
}

function err(msg) {
  line('err', ICONS.err, msg);
}

function boot(msg) {
  line('boot', ICONS.boot, msg);
}

function wait(msg) {
  line('wait', ICONS.wait, msg);
}

function task(msg) {
  line('task', ICONS.task, msg);
}

function coin(msg) {
  line('coin', ICONS.coin, msg);
}

function skip(msg) {
  line('skip', ICONS.skip, msg);
}

function round(msg) {
  line('round', ICONS.round, msg);
}

function exit(msg) {
  line('exit', ICONS.exit, msg);
}

function search(msg) {
  line('search', ICONS.search, msg);
}

module.exports = {
  ICONS,
  banner,
  divider,
  info,
  ok,
  warn,
  err,
  boot,
  wait,
  task,
  coin,
  skip,
  round,
  exit,
  search,
};
