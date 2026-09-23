const config = require('./config');
const {
  launchBrowser,
  resolveWorkingPage,
  isPageAlive,
  isBackgroundMode,
} = require('./browser');
const { randomDelay } = require('./utils/humanizer');
const log = require('./utils/logger');
const ttc = require('./services/ttcService');
const social = require('./services/socialService');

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

/**
 * Heuristic: trang TTC còn form đăng nhập công khai?
 */
async function isTtcLoginPage(page) {
  return page.evaluate(() => {
    const text = (document.body && document.body.innerText) || '';
    if (/HÃY ĐĂNG NHẬP ĐỂ SỬ DỤNG|ĐĂNG NHẬP HỆ THỐNG/i.test(text)) {
      return true;
    }
    const pass = document.querySelector('input[type="password"]');
    const user =
      document.querySelector('input[name*="user" i], input[name*="tk" i], input[type="text"]');
    return Boolean(pass && user && /đăng nhập/i.test(text));
  });
}

/**
 * Làm hết nhiệm vụ của một loại.
 * @returns {Promise<{ successCount: number, hadTasks: boolean, page: import('puppeteer').Page, switchedDueToBadTasks?: boolean, switchedDueToEmptyList?: boolean }>}
 */
async function processTaskType(browser, ttcPage, taskType) {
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
            log.warn(`"${taskType.name}": thiếu selectors.ttc.startTask trong config`);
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
        log.warn(
          `Không thấy tab Facebook mới${openedId ? ` (id=${openedId})` : ''} — sang nick khác`
        );
        // id đã nằm trong doneVipIds → không mở lại
        continue;
      }

      log.wait(
        batchAll
          ? `TDCV #${jobNo} · đang follow nick mới…`
          : `Job #${jobNo} · đang ${taskType.action} trên Facebook…`
      );
      const result = await social.performSocialAction(socialPage, taskType.action);
      await social.closeSocialTab(socialPage);

      page = await resolveWorkingPage(browser, page);
      await safeBringToFront(page);

      if (result.alreadyDone || result.broken) {
        badHits += 1;
        const kind = result.alreadyDone ? 'đã follow/thích sẵn' : 'link lỗi';
        log.warn(
          `${kind} · ${badHits}/${badThreshold} trên "${taskType.name}"`
        );
      }

      if (result.skipped) {
        log.skip(`Job #${jobNo} bỏ qua · ${result.reason}`);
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
        continue;
      }

      if (result.ok) {
        if (batchAll) {
          batchFollows += 1;
          if (result.alreadyDone) {
            log.ok(
              `TDCV đã follow sẵn ${batchFollows}/${batchMin}+ · id=${openedId || '?'} · ${result.reason || 'nhanh'}`
            );
          } else {
            log.ok(
              `TDCV follow xong ${batchFollows}/${batchMin}+ · id=${openedId || '?'}`
            );
          }

          if (batchFollows >= batchMin) {
            try {
              log.wait(`Đủ ${batchFollows} follow · bấm Nhận Tất Cả Xu…`);
              await ttc.claimAllReward(page);
              successCount += 1;
              log.coin(
                `Nhận Tất Cả Xu · ${batchFollows} follow · "${taskType.name}" · lần nhận: ${successCount}`
              );
              batchFollows = 0;
              ttc.resetVipSession();
              // Sau claim, list có thể trống — tải lại nếu còn vòng
              await ttc.ensureTaskList(page);
            } catch (e) {
              log.warn(`Nhận Tất Cả Xu lỗi: ${e.message}`);
            }
          }
        } else {
          try {
            log.wait(`Job #${jobNo} · chờ rồi nhận xu…`);
            await ttc.claimReward(page);
            successCount += 1;
            log.coin(
              `Job #${jobNo} xong + nhận xu · "${taskType.name}" · tổng loại: ${successCount}`
            );
          } catch (e) {
            log.warn(`Đã ${taskType.action} FB nhưng claim lỗi: ${e.message}`);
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
      }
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
    }
  }

  // Kết phiên loại: còn follow dở batch (đã claim trong vòng lặp nếu switch sớm)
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

async function waitForManualLogin(browser, page) {
  log.boot('Mở tuongtaccheo.com — đăng nhập TTC + Facebook trên cửa sổ Chrome');
  log.wait('Sau khi login xong, quay lại terminal và nhấn Enter…');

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

  await new Promise((resolve) => {
    process.stdin.resume();
    process.stdin.once('data', () => resolve());
  });

  working = await resolveWorkingPage(browser, working);
  log.ok('Đã nhận Enter — bắt đầu vòng lặp nhiệm vụ');
  log.divider('session');
  return working;
}

/**
 * Background: không Enter; nếu chưa login TTC thì hướng dẫn start:ui rồi thoát.
 */
async function prepareBackgroundSession(browser, page) {
  log.boot('Chế độ background — không hiện cửa sổ Chrome');
  log.wait('Đang kiểm tra phiên đăng nhập TTC trong chrome-profile…');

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

  if (await isTtcLoginPage(working)) {
    log.err('Chưa đăng nhập TTC trong profile bot.');
    log.info('Chạy: npm run start:ui  → login TTC + Facebook → Ctrl+C');
    log.info('Sau đó chạy lại: npm start  (nền)');
    throw new Error('NEED_VISIBLE_LOGIN');
  }

  log.ok('Đã có phiên TTC — bắt đầu vòng lặp nền');
  log.divider('session');
  return working;
}

async function main() {
  const types = enabledTaskTypes();
  if (types.length === 0) {
    log.err('Không có facebookTaskTypes nào enabled trong config.js');
    process.exit(1);
  }

  const modeLabel = isBackgroundMode() ? 'background (headless)' : 'visible (UI)';
  log.banner(`TTC Facebook Bot  ·  ${modeLabel}`);
  log.info(`Loại bật: ${types.map((t) => t.name).join(', ')}`);
  log.info(
    `Delay claim ${config.delays.claimReward.min / 1000}–${config.delays.claimReward.max / 1000}s · social ${config.delays.socialLoad.min / 1000}–${config.delays.socialLoad.max / 1000}s (random)`
  );

  const missingSelectors = [];
  if (!config.selectors.ttc.startTask) missingSelectors.push('selectors.ttc.startTask');
  if (!config.selectors.ttc.claimReward) missingSelectors.push('selectors.ttc.claimReward');
  if (missingSelectors.length) {
    log.warn(
      `Thiếu ${missingSelectors.join(', ')} — hầu hết job sẽ bị bỏ qua đến khi điền xong`
    );
  }

  const launched = await launchBrowser();
  const browser = launched.browser;
  let ttcPage = launched.page;
  let sessionTotal = 0;
  let roundIndex = 0;

  const shutdown = async () => {
    log.divider();
    log.exit(`Dừng bot · tổng xu job thành công phiên này: ${sessionTotal}`);
    try {
      await browser.close();
    } catch {
      // ignore
    }
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  try {
    if (isBackgroundMode()) {
      ttcPage = await prepareBackgroundSession(browser, ttcPage);
    } else {
      ttcPage = await waitForManualLogin(browser, ttcPage);
    }

    // eslint-disable-next-line no-constant-condition
    let noTaskRounds = 0;
    while (true) {
      roundIndex += 1;
      let roundTotal = 0;
      let roundHadAnyTask = false;
      ttcPage = await resolveWorkingPage(browser, ttcPage);
      log.round(`Vòng #${roundIndex} bắt đầu`);

      for (let typeIndex = 0; typeIndex < types.length; typeIndex += 1) {
        const taskType = types[typeIndex];
        try {
          const result = await processTaskType(browser, ttcPage, taskType);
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
            log.err('Không còn tab nào dùng được — thoát. Chạy lại: npm start');
            await shutdown();
            return;
          }
          await randomDelay(500, 1000);
        }
      }

      if (!roundHadAnyTask) {
        noTaskRounds += 1;
        if (noTaskRounds >= 2) {
          log.ok(
            `Không còn nhiệm vụ cho tất cả loại (vòng #${roundIndex}) — dừng bot.`
          );
          await shutdown();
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
      try {
        await browser.close();
      } catch {
        // ignore
      }
      process.exit(1);
    }
    log.err(`Bot dừng vì lỗi: ${err.message || err}`);
    try {
      await browser.close();
    } catch {
      // ignore
    }
    process.exit(1);
  }
}

main();
