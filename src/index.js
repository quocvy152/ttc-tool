const bus = require('./events/eventBus');
const log = require('./utils/logger');
const { createSessionStats } = require('./stats/sessionStats');
const { createRunController } = require('./run/runController');
const { createBotSession, enabledTaskTypes } = require('./run/botSession');
const { createUiServer } = require('./ui/server');
const { isBackgroundMode } = require('./browser');

async function main() {
  if (enabledTaskTypes().length === 0) {
    log.err('Không có facebookTaskTypes nào enabled trong config.js');
    process.exit(1);
  }

  const stats = createSessionStats(bus);
  let session;

  const controller = createRunController({
    bus,
    async startSession() {
      await session.startSession();
    },
    async continueSession() {
      await session.continueSession();
    },
  });

  session = createBotSession({ controller, stats });

  process.on('SIGINT', () => {
    void session.shutdown();
  });
  process.on('SIGTERM', () => {
    void session.shutdown();
  });

  if (isBackgroundMode()) {
    log.banner('TTC Facebook Bot  ·  background (headless)');
    log.info('start:bg — tự Start phiên (không host UI)');
    try {
      await controller.start();
    } catch (err) {
      log.err(err.message || String(err));
      process.exit(1);
    }
    return;
  }

  const ui = createUiServer({
    bus,
    controller,
    stats,
    getNicks: () => session.getNickSnapshot(),
    refreshNicks: () => session.refreshNicks(),
    selectNick: (id) => session.selectNick(id),
  });
  const { url } = await ui.listen();

  log.banner('TTC Ops UI');
  log.boot(`UI local: ${url}`);
  log.info('Mở URL trên trình duyệt → bấm Start để chạy bot');
  log.info('Pause = xong job hiện tại rồi dừng · Continue = chạy tiếp');
  log.info('List nick đọc từ /cauhinh/facebook.php sau khi Start + login');
  bus.emit('run', { state: controller.getState(), ts: Date.now() });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
