/**
 * Logger terminal — timestamp + icon theo mức độ.
 */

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

function line(icon, message) {
  console.log(`  ${stamp()}  ${icon}  ${message}`);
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
  line(ICONS.info, msg);
}

function ok(msg) {
  line(ICONS.ok, msg);
}

function warn(msg) {
  line(ICONS.warn, msg);
}

function err(msg) {
  line(ICONS.err, msg);
}

function boot(msg) {
  line(ICONS.boot, msg);
}

function wait(msg) {
  line(ICONS.wait, msg);
}

function task(msg) {
  line(ICONS.task, msg);
}

function coin(msg) {
  line(ICONS.coin, msg);
}

function skip(msg) {
  line(ICONS.skip, msg);
}

function round(msg) {
  line(ICONS.round, msg);
}

function exit(msg) {
  line(ICONS.exit, msg);
}

function search(msg) {
  line(ICONS.search, msg);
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
