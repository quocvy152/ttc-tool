const config = require('../config');
const {
  launchBrowser,
  resolveWorkingPage,
  isPageAlive,
  isBackgroundMode,
} = require('../browser');
const { randomDelay } = require('../utils/humanizer');
const log = require('../utils/logger');
const bus = require('../events/eventBus');
const ttc = require('../services/ttcService');
const social = require('../services/socialService');
const nickService = require('../services/nickService');
const { validateNickSelectRequest } = require('../services/nickSelectGate');
const { selectNickOnTtc } = require('../services/nickSelectTtc');
const { switchFacebookPage } = require('../services/fbPageService');

function enabledTaskTypes() {
  return (config.facebookTaskTypes || []).filter((t) => t.enabled);
}

function isDetachedError(err) {
  const msg = err?.message || String(err);
  return /detached Frame|Target closed|Session closed|has been closed/i.test(msg);
}

async function safeBringToFront(page) {
  if (isBackgroundMode()) return;
  if (await isPageAlive(page)) {
    await page.bringToFront().catch(() => {});
  }
}

async function isTtcLoginPage(page) {
  return page.evaluate(() => {
    const text = (document.body && document.body.innerText) || '';
    if (/HÃY ĐĂNG NHẬP ĐỂ SỬ DỤNG|ĐĂNG NHẬP HỆ THỐNG/i.test(text)) {
      return true;
    }
    const pass = document.querySelector('input[type="password"]');
    const user = document.querySelector(
      'input[name*="user" i], input[name*="tk" i], input[type="text"]'
    );
    return Boolean(pass && user && /đăng nhập/i.test(text));
  });
}

async function hasFacebookSession(page) {
  try {
    const cookies = await page.cookies(
      'https://www.facebook.com',
      'https://facebook.com',
      'https://m.facebook.com'
    );
    if (cookies.some((c) => c.name === 'c_user' || c.name === 'xs')) {
      return true;
    }
  } catch {
    // fallback CDP
  }

  try {
    const client = await page.createCDPSession();
    const { cookies } = await client.send('Network.getAllCookies');
    return (cookies || []).some(
      (c) =>
        (c.name === 'c_user' || c.name === 'xs') &&
        /facebook\.com$/i.test(String(c.domain || '').replace(/^\./, ''))
    );
  } catch {
    return false;
  }
}

async function openTtcHome(browser, page) {
  let working = await resolveWorkingPage(browser, page);
  try {
    await working.goto('https://tuongtaccheo.com/', {
      waitUntil: 'domcontentloaded',
      timeout: config.timeouts.navigation,
    });
  } catch (err) {
    if (isDetachedError(err)) {
      working = await resolveWorkingPage(browser, null);
      await working.goto('https://tuongtaccheo.com/', {
        waitUntil: 'domcontentloaded',
        timeout: config.timeouts.navigation,
      });
    } else {
      throw err;
    }
  }
  await randomDelay(config.delays.short.min, config.delays.short.max);
  return working;
}

/**
 * @param {object} deps
 * @param {import('./runController').createRunController extends Function ? any : any} deps.controller
 * @param {ReturnType<import('../stats/sessionStats').createSessionStats>} deps.stats
 */
function createBotSession({ controller, stats }) {
  let browser = null;
  let ttcPage = null;
  let loopRunning = false;
  /** @type {Array<() => void>} */
  let resumeWaiters = [];
  let shuttingDown = false;
  let sessionTotal = 0;
  /** @type {{ nicks: Array<{id:string,name:string,note?:string}>, activeId: string|null, fetchedAt: number|null, source?: string, switching?: boolean }} */
  let nickSnapshot = { nicks: [], activeId: null, fetchedAt: null };
  let nickSwitching = false;

  function wakeResumeWaiters() {
    const waiters = resumeWaiters;
    resumeWaiters = [];
    for (const resolve of waiters) resolve();
  }

  async function waitIfPauseRequested() {
    if (!controller.shouldPauseAfterJob()) return;
    controller.notifyPaused();
    log.wait('Đã tạm dừng sau job hiện tại — bấm Continue trên UI để chạy tiếp');
    await new Promise((resolve) => {
      resumeWaiters.push(resolve);
    });
  }

  async function processTaskType(taskType) {
    let page = await resolveWorkingPage(browser, ttcPage);
    let successCount = 0;
    let hadTasks = false;
    let switchedDueToBadTasks = false;
    let switchedDueToEmptyList = false;
    const badThreshold = Number(config.delays.badTaskSwitchAfter) || 10;
    let badHits = 0;

    if (taskType.action === 'skip') {
      log.skip(`Bỏ qua loại "${taskType.name}" (action=skip)`);
      return { successCount: 0, hadTasks: false, page };
    }

    if (!taskType.url || !String(taskType.url).trim()) {
      log.skip(`Bỏ qua loại "${taskType.name}" — chưa điền URL`);
      return { successCount: 0, hadTasks: false, page };
    }

    try {
      page = await resolveWorkingPage(browser, page);
      const opened = await ttc.goToTaskType(page, taskType);
      if (opened?.emptyAfterReload) {
        log.warn(
          `Hết nhiệm vụ sau tải lại trên "${taskType.name}" → chuyển loại tiếp theo`
        );
        return {
          successCount: 0,
          hadTasks: false,
          page,
          switchedDueToEmptyList: true,
        };
      }
    } catch (err) {
      if (isDetachedError(err)) {
        log.warn(`Tab TTC bị detach — đang tạo lại rồi mở "${taskType.name}"`);
        page = await resolveWorkingPage(browser, null);
        try {
          const opened = await ttc.goToTaskType(page, taskType);
          if (opened?.emptyAfterReload) {
            log.warn(
              `Hết nhiệm vụ sau tải lại trên "${taskType.name}" → chuyển loại tiếp theo`
            );
            return {
              successCount: 0,
              hadTasks: false,
              page,
              switchedDueToEmptyList: true,
            };
          }
        } catch (err2) {
          log.err(`Không mở được "${taskType.name}": ${err2.message}`);
          return { successCount: 0, hadTasks: false, page };
        }
      } else {
        log.err(`Không mở được "${taskType.name}": ${err.message}`);
        return { successCount: 0, hadTasks: false, page };
      }
    }

    const batchAll = ttc.isBatchAllClaim(taskType);
    const batchMin = Number(taskType.batchMin) || 10;
    let batchFollows = 0;

    if (batchAll) {
      ttc.resetVipSession();
      log.task(
        `Loại đang chạy: ${taskType.name}  ·  action=${taskType.action}  ·  claim=Nhận Tất Cả (sau ≥${batchMin} follow)`
      );
    } else {
      log.task(`Loại đang chạy: ${taskType.name}  ·  action=${taskType.action}`);
    }

    const maxPerType = batchAll ? Math.max(50, batchMin * 3) : 50;
    let emptyStreak = 0;

    async function claimBatchIfReady() {
      if (!(batchAll && batchFollows > 0)) return;
      if (batchFollows >= batchMin) {
        try {
          log.wait(`TDCV đủ ${batchFollows} follow · bấm Nhận Tất Cả Xu…`);
          await ttc.claimAllReward(page);
          successCount += 1;
          stats.recordXuEarned(1);
          log.coin(
            `Nhận Tất Cả Xu xong · ${batchFollows} follow · "${taskType.name}"`
          );
          batchFollows = 0;
          ttc.resetVipSession();
        } catch (e) {
          log.warn(`Nhận Tất Cả Xu thất bại: ${e.message}`);
        }
      } else {
        log.warn(
          `TDCV chỉ follow được ${batchFollows}/${batchMin} — chưa đủ để Nhận Tất Cả, bỏ qua claim`
        );
      }
    }

    for (let i = 0; i < maxPerType; i += 1) {
      if (controller.shouldPauseAfterJob()) {
        await waitIfPauseRequested();
      }

      try {
        page = await resolveWorkingPage(browser, page);

        const check = await ttc.hasAvailableTask(page);
        if (!check.available) {
          if (check.reason === 'empty_after_reload') {
            await claimBatchIfReady();
            log.warn(
              `Hết nhiệm vụ sau tải lại trên "${taskType.name}" → chuyển loại tiếp theo`
            );
            switchedDueToEmptyList = true;
            break;
          }

          emptyStreak += 1;
          if (emptyStreak >= 2) {
            await claimBatchIfReady();

            if (check.reason === 'missing_selector') {
              log.warn(
                `"${taskType.name}": thiếu selectors.ttc.startTask trong config`
              );
            } else if (check.reason === 'start_task_not_found') {
              let url = '';
              try {
                url = page.url();
              } catch {
                url = '(không đọc được)';
              }
              log.search(
                `"${taskType.name}": hết ô nhiệm vụ / chưa load list · ${url}`
              );
            } else if (check.reason === 'no_task_marker') {
              log.info(`Hết nhiệm vụ "${taskType.name}" (noTask marker)`);
            } else {
              log.info(`Hết nhiệm vụ "${taskType.name}"`);
            }
            break;
          }
          await randomDelay(config.delays.short.min, config.delays.short.max);
          continue;
        }
        emptyStreak = 0;
        hadTasks = true;

        const jobNo = batchAll ? batchFollows + 1 : successCount + 1;
        log.wait(
          batchAll
            ? `TDCV #${jobNo}/${batchMin}+ · mở nick mới trên TTC…`
            : `Job #${jobNo} · mở nhiệm vụ trên TTC…`
        );

        const pagesBefore = await browser.pages();
        const started = await ttc.clickStartTask(page);
        const openedId = started?.idpost || ttc.getLastTaskId();

        const socialPage = await ttc.waitForSocialTab(browser, pagesBefore);
        if (!socialPage) {
          // Đã bấm mở nhiệm vụ nhưng không vào được FB → tính thất bại, chưa thành công
          stats.recordJobStarted();
          stats.recordJobFailed();
          log.warn(
            `Không thấy tab Facebook mới${openedId ? ` (id=${openedId})` : ''} — sang nick khác`
          );
          await waitIfPauseRequested();
          continue;
        }

        log.wait(
          batchAll
            ? `TDCV #${jobNo} · đang follow nick mới…`
            : `Job #${jobNo} · đang ${taskType.action} trên Facebook…`
        );
        const result = await social.performSocialAction(
          socialPage,
          taskType.action
        );
        await social.closeSocialTab(socialPage);

        // Chỉ đếm sau khi đã mở link + chạy xong action trên FB
        stats.recordJobStarted();

        page = await resolveWorkingPage(browser, page);
        await safeBringToFront(page);

        if (result.alreadyDone || result.broken) {
          badHits += 1;
          const kind = result.alreadyDone ? 'đã follow/thích sẵn' : 'link lỗi';
          log.warn(`${kind} · ${badHits}/${badThreshold} trên "${taskType.name}"`);
        }

        if (result.skipped) {
          // skip đã được session-stats đếm qua log.skip
          log.skip(`Job #${jobNo} bỏ qua · ${result.reason}`);
          if (result.broken) {
            stats.recordJobFailed();
          }
          if (!batchAll) {
            try {
              await ttc.claimReward(page);
            } catch (e) {
              log.warn(`Claim thất bại: ${e.message}`);
            }
          }
          if (badHits >= badThreshold) {
            await claimBatchIfReady();
            log.warn(
              `Bad link/đã follow ≥${badThreshold} trên "${taskType.name}" → chuyển loại tiếp theo`
            );
            switchedDueToBadTasks = true;
            break;
          }
          await waitIfPauseRequested();
          continue;
        }

        if (result.ok) {
          // Stats “Thành công” chỉ khi tìm thấy nút và bấm được (clicked)
          if (result.clicked) {
            stats.recordJobSucceeded();
          }

          if (batchAll) {
            batchFollows += 1;
            if (result.alreadyDone && !result.clicked) {
              log.ok(
                `TDCV đã follow sẵn ${batchFollows}/${batchMin}+ · id=${openedId || '?'} · ${result.reason || 'nhanh'}`
              );
            } else if (result.clicked) {
              log.ok(
                `TDCV follow xong ${batchFollows}/${batchMin}+ · id=${openedId || '?'}`
              );
            } else {
              log.ok(
                `TDCV #${jobNo} ok · id=${openedId || '?'} · ${result.reason || ''}`
              );
            }

            if (batchFollows >= batchMin) {
              try {
                log.wait(`Đủ ${batchFollows} follow · bấm Nhận Tất Cả Xu…`);
                await ttc.claimAllReward(page);
                successCount += 1;
                stats.recordXuEarned(1);
                log.coin(
                  `Nhận Tất Cả Xu · ${batchFollows} follow · "${taskType.name}" · lần nhận: ${successCount}`
                );
                batchFollows = 0;
                ttc.resetVipSession();
                await ttc.ensureTaskList(page);
              } catch (e) {
                log.warn(`Nhận Tất Cả Xu lỗi: ${e.message}`);
              }
            }
          } else if (result.clicked) {
            try {
              log.wait(`Job #${jobNo} · chờ rồi nhận xu…`);
              await ttc.claimReward(page);
              successCount += 1;
              stats.recordXuEarned(1);
              log.coin(
                `Job #${jobNo} xong + nhận xu · "${taskType.name}" · tổng loại: ${successCount}`
              );
            } catch (e) {
              log.warn(`Đã ${taskType.action} FB nhưng claim lỗi: ${e.message}`);
            }
          } else if (result.alreadyDone) {
            // Đã làm sẵn — không tính Thành công UI (không bấm nút)
            log.skip(
              `Job #${jobNo} đã làm sẵn · không tính click thành công · ${result.reason || ''}`
            );
            try {
              await ttc.claimReward(page);
            } catch (e) {
              log.warn(`Claim thất bại: ${e.message}`);
            }
          }

          if (badHits >= badThreshold) {
            await claimBatchIfReady();
            log.warn(
              `Bad link/đã follow ≥${badThreshold} trên "${taskType.name}" → chuyển loại tiếp theo`
            );
            switchedDueToBadTasks = true;
            break;
          }
        } else {
          stats.recordJobFailed();
          log.warn(
            `Job #${jobNo} không tìm/bấm được nút trên Facebook · ${result.reason || 'unknown'}`
          );
        }

        await waitIfPauseRequested();
      } catch (err) {
        log.err(`Lỗi khi làm "${taskType.name}": ${err.message}`);
        try {
          const pages = await browser.pages();
          for (const p of pages) {
            try {
              if (/facebook\.com|fb\.com/i.test(p.url())) {
                await social.closeSocialTab(p);
              }
            } catch {
              // ignore
            }
          }
          page = await resolveWorkingPage(browser, page);
          if (await isPageAlive(page)) {
            await safeBringToFront(page);
          } else {
            throw new Error('Tab TTC đã bị ngắt — cần khởi động lại.');
          }
        } catch (recoveryErr) {
          throw recoveryErr;
        }
        await randomDelay(400, 800);
        await waitIfPauseRequested();
      }
    }

    if (
      !switchedDueToBadTasks &&
      !switchedDueToEmptyList &&
      batchAll &&
      batchFollows > 0
    ) {
      if (batchFollows >= batchMin) {
        try {
          log.wait(`TDCV cuối loại · ${batchFollows} follow · Nhận Tất Cả Xu…`);
          await ttc.claimAllReward(page);
          successCount += 1;
          stats.recordXuEarned(1);
          log.coin(`Nhận Tất Cả Xu · ${batchFollows} follow · "${taskType.name}"`);
        } catch (e) {
          log.warn(`Nhận Tất Cả Xu cuối loại thất bại: ${e.message}`);
        }
      } else {
        log.warn(
          `TDCV kết thúc với ${batchFollows}/${batchMin} follow — chưa nhận xu (chưa đủ điều kiện)`
        );
      }
    }

    return {
      successCount,
      hadTasks,
      page,
      switchedDueToBadTasks,
      switchedDueToEmptyList,
    };
  }

  async function waitForManualLogin(page) {
    log.boot('Kiểm tra phiên trong chrome-profile (TTC + Facebook)…');

    let working = await openTtcHome(browser, page);
    const needTtcLogin = await isTtcLoginPage(working);
    const hasFb = await hasFacebookSession(working);

    if (!needTtcLogin && hasFb) {
      log.ok('Phiên TTC + Facebook còn hạn — bỏ qua login, chạy tiếp');
      log.divider('session');
      return working;
    }

    if (!needTtcLogin && !hasFb) {
      log.warn('TTC còn phiên nhưng chưa thấy cookie Facebook');
      log.wait(
        'Đăng nhập Facebook trên cửa sổ Chrome — bot tự tiếp tục khi có cookie…'
      );
    } else {
      log.boot('Phiên hết hạn / chưa login — đăng nhập TTC + Facebook trên Chrome');
      log.wait('Bot sẽ tự tiếp tục khi phát hiện đã đăng nhập…');
    }

    for (;;) {
      await randomDelay(2000, 3000);
      working = await resolveWorkingPage(browser, working);
      const stillLogin = await isTtcLoginPage(working);
      const fbOk = await hasFacebookSession(working);
      if (!stillLogin && fbOk) {
        log.ok('Đã xác nhận phiên — bắt đầu vòng lặp nhiệm vụ');
        log.divider('session');
        return working;
      }
      if (!stillLogin && !fbOk) {
        log.wait('TTC OK — chờ cookie Facebook…');
      }
    }
  }

  async function prepareBackgroundSession(page) {
    log.boot('Chế độ background — không hiện cửa sổ Chrome');
    log.wait('Đang kiểm tra phiên đăng nhập TTC trong chrome-profile…');

    const working = await openTtcHome(browser, page);

    if (await isTtcLoginPage(working)) {
      log.err('Chưa đăng nhập TTC trong profile bot.');
      log.info(
        'Chạy: npm start → Start trên UI → login TTC + Facebook → Ctrl+C (đóng sạch)'
      );
      log.info('Sau đó chạy lại: npm run start:bg');
      throw new Error('NEED_VISIBLE_LOGIN');
    }

    if (!(await hasFacebookSession(working))) {
      log.warn('TTC OK nhưng thiếu cookie Facebook — nền có thể skip nhiều job');
    }

    log.ok('Đã có phiên TTC — bắt đầu vòng lặp nền');
    log.divider('session');
    return working;
  }

  async function closeBrowserClean() {
    if (!browser) return;
    log.wait('Đang đóng Chrome để ghi cookie/profile vào chrome-profile…');
    try {
      await browser.close();
    } catch {
      // ignore
    }
    browser = null;
    ttcPage = null;
  }

  async function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    log.divider();
    log.exit(`Dừng bot · tổng xu job thành công phiên này: ${sessionTotal}`);
    wakeResumeWaiters();
    await closeBrowserClean();
    process.exit(0);
  }

  async function runLoop() {
    if (loopRunning) return;
    loopRunning = true;
    sessionTotal = 0;
    let roundIndex = 0;
    let noTaskRounds = 0;
    const types = enabledTaskTypes();

    try {
      controller.notifyRunning();

      while (!shuttingDown) {
        if (controller.shouldPauseAfterJob()) {
          await waitIfPauseRequested();
        }

        roundIndex += 1;
        let roundTotal = 0;
        let roundHadAnyTask = false;
        ttcPage = await resolveWorkingPage(browser, ttcPage);
        log.round(`Vòng #${roundIndex} bắt đầu`);

        for (let typeIndex = 0; typeIndex < types.length; typeIndex += 1) {
          const taskType = types[typeIndex];
          try {
            const result = await processTaskType(taskType);
            ttcPage = result.page;
            roundTotal += result.successCount;
            if (result.hadTasks) roundHadAnyTask = true;
            if (result.switchedDueToBadTasks || result.switchedDueToEmptyList) {
              const next = types[(typeIndex + 1) % types.length];
              if (typeIndex + 1 >= types.length) {
                log.info(
                  `Đã hết danh sách loại — vòng sau quay lại "${next.name}"`
                );
              } else {
                log.info(`Chuyển sang loại tiếp theo: "${next.name}"`);
              }
            }
          } catch (err) {
            log.err(`Lỗi nghiêm trọng "${taskType.name}": ${err.message}`);
            ttcPage = await resolveWorkingPage(browser, null);
            if (!(await isPageAlive(ttcPage))) {
              log.err('Không còn tab nào dùng được — dừng phiên. Start lại trên UI.');
              controller.notifyError();
              loopRunning = false;
              return;
            }
            await randomDelay(500, 1000);
          }

          if (controller.shouldPauseAfterJob()) {
            await waitIfPauseRequested();
          }
        }

        if (!roundHadAnyTask) {
          noTaskRounds += 1;
          if (noTaskRounds >= 2) {
            log.ok(
              `Không còn nhiệm vụ cho tất cả loại (vòng #${roundIndex}) — tạm dừng phiên.`
            );
            sessionTotal += roundTotal;
            controller.notifyIdle();
            loopRunning = false;
            return;
          }
          log.wait(
            `Chưa thấy nhiệm vụ ở vòng #${roundIndex} (lần ${noTaskRounds}/2). Nghỉ rồi kiểm tra lại…`
          );
          await randomDelay(
            config.delays.betweenRounds.min,
            config.delays.betweenRounds.max
          );
          continue;
        }
        noTaskRounds = 0;

        sessionTotal += roundTotal;
        log.ok(
          `Vòng #${roundIndex} xong · thành công vòng này: ${roundTotal} · tổng phiên: ${sessionTotal}`
        );
        log.wait('Nghỉ ngắn rồi quét lại…');
        await randomDelay(
          config.delays.betweenRounds.min,
          config.delays.betweenRounds.max
        );
      }
    } catch (err) {
      if (err && err.message === 'NEED_VISIBLE_LOGIN') {
        controller.notifyError();
        await closeBrowserClean();
        loopRunning = false;
        return;
      }
      log.err(`Bot dừng vì lỗi: ${err.message || err}`);
      controller.notifyError();
      loopRunning = false;
    } finally {
      loopRunning = false;
    }
  }

  async function ensureBrowser() {
    if (browser) return;
    const launched = await launchBrowser();
    browser = launched.browser;
    ttcPage = launched.page;
  }

  async function startSession() {
    const types = enabledTaskTypes();
    if (types.length === 0) {
      log.err('Không có facebookTaskTypes nào enabled trong config.js');
      throw new Error('No enabled task types');
    }

    stats.reset();
    sessionTotal = 0;

    const modeLabel = isBackgroundMode() ? 'background (headless)' : 'visible (UI)';
    log.banner(`TTC Facebook Bot  ·  ${modeLabel}`);
    log.info(`Loại bật: ${types.map((t) => t.name).join(', ')}`);
    log.info(
      `Delay claim ${config.delays.claimReward.min / 1000}–${config.delays.claimReward.max / 1000}s · social ${config.delays.socialLoad.min / 1000}–${config.delays.socialLoad.max / 1000}s (random)`
    );

    const missingSelectors = [];
    if (!config.selectors.ttc.startTask) {
      missingSelectors.push('selectors.ttc.startTask');
    }
    if (!config.selectors.ttc.claimReward) {
      missingSelectors.push('selectors.ttc.claimReward');
    }
    if (missingSelectors.length) {
      log.warn(
        `Thiếu ${missingSelectors.join(', ')} — hầu hết job sẽ bị bỏ qua đến khi điền xong`
      );
    }

    await ensureBrowser();

    if (isBackgroundMode()) {
      ttcPage = await prepareBackgroundSession(ttcPage);
    } else {
      ttcPage = await waitForManualLogin(ttcPage);
    }

    try {
      await refreshNicks();
    } catch (err) {
      log.warn(`Không tải được list nick: ${err.message || err}`);
    }

    void runLoop();
  }

  async function refreshNicks() {
    if (!browser) {
      throw new Error('Browser chưa sẵn sàng — Start bot trước');
    }
    ttcPage = await resolveWorkingPage(browser, ttcPage);
    const prevActive = nickSnapshot.activeId;
    nickSnapshot = await nickService.loadConfiguredNicks(browser, ttcPage);
    // After an explicit Page select, keep selected id (c_user is the user, not the Page).
    if (prevActive && nickSnapshot.activeId && nickSnapshot.activeId !== prevActive) {
      const stillListed = (nickSnapshot.nicks || []).some(
        (n) => String(n.id) === String(prevActive)
      );
      if (stillListed) {
        nickSnapshot = { ...nickSnapshot, activeId: String(prevActive) };
      }
    }
    bus.emit('nicks', nickSnapshot);
    return nickSnapshot;
  }

  function getNickSnapshot() {
    return { ...nickSnapshot, switching: nickSwitching };
  }

  /**
   * Pause-only: TTC nick + FB Page switch.
   * @param {unknown} rawId
   * @returns {Promise<{ ok: true, status: number } & object | { ok: false, status: number, error: string }>}
   */
  async function selectNick(rawId) {
    const gate = validateNickSelectRequest({
      runState: controller.getState(),
      hasBrowser: Boolean(browser),
      switching: nickSwitching,
      id: rawId,
    });
    if (!gate.ok) {
      return gate;
    }

    const id = gate.id;
    const listed = (nickSnapshot.nicks || []).find((n) => String(n.id) === id);
    if ((nickSnapshot.nicks || []).length && !listed) {
      return {
        ok: false,
        status: 404,
        error: `Nick ${id} không có trong list TTC — bấm Refresh nick rồi thử lại`,
      };
    }

    nickSwitching = true;
    bus.emit('nicks', getNickSnapshot());
    try {
      ttcPage = await resolveWorkingPage(browser, ttcPage);

      const ttcResult = await selectNickOnTtc(browser, id, ttcPage);
      if (!ttcResult.ok) {
        return { ok: false, status: 500, error: ttcResult.error || 'TTC chọn nick thất bại' };
      }

      // Use a fresh tab — never navigate the TTC working page away.
      const fbResult = await switchFacebookPage(browser, id, {
        name: listed && listed.name !== id ? listed.name : '',
      });
      if (!fbResult.ok) {
        return {
          ok: false,
          status: 500,
          error: fbResult.error || 'Chuyển Trang Facebook thất bại',
        };
      }

      try {
        await refreshNicks();
      } catch (err) {
        log.warn(`Refresh nick sau khi chọn: ${err.message || err}`);
      }

      nickSnapshot = {
        ...nickSnapshot,
        activeId: id,
        fetchedAt: Date.now(),
      };
      bus.emit('nicks', getNickSnapshot());
      log.ok(`Đã đặt nick chạy: ${listed?.name || id} (${id})`);
      return { ok: true, status: 200, ...getNickSnapshot() };
    } catch (err) {
      const status = Number(err.status) || 500;
      const error = err.message || String(err);
      log.warn(`Chọn nick thất bại: ${error}`);
      return { ok: false, status, error };
    } finally {
      nickSwitching = false;
      bus.emit('nicks', getNickSnapshot());
    }
  }

  async function continueSession() {
    wakeResumeWaiters();
    if (!loopRunning && browser) {
      stats.reset();
      sessionTotal = 0;
      void runLoop();
    } else {
      controller.notifyRunning();
    }
  }

  function getSessionTotal() {
    return sessionTotal;
  }

  function getBrowser() {
    return browser;
  }

  return {
    startSession,
    continueSession,
    shutdown,
    closeBrowserClean,
    getSessionTotal,
    getBrowser,
    refreshNicks,
    getNickSnapshot,
    selectNick,
  };
}

module.exports = {
  createBotSession,
  enabledTaskTypes,
};
