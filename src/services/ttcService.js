const config = require('../config');
const {
  randomDelay,
  findElement,
  elementExists,
  humanClick,
  createHumanCursor,
} = require('../utils/humanizer');
const log = require('../utils/logger');

/** ID nhiệm vụ vừa bấm — UID số (sub thường) hoặc idpost (VIP) */
let lastTaskId = null;

/** idpost VIP đã mở / đã follow trong phiên hiện tại — tránh mở lại nick cũ */
const doneVipIds = new Set();

function getLastTaskId() {
  return lastTaskId;
}

function resetVipSession() {
  doneVipIds.clear();
  lastTaskId = null;
}

function markVipDone(idpost) {
  if (idpost) doneVipIds.add(String(idpost));
}

function getDoneVipIds() {
  return Array.from(doneVipIds);
}

function isBatchAllClaim(taskType) {
  return (
    taskType?.claimMode === 'batch_all' ||
    /subcheofbvip/i.test(String(taskType?.url || '')) ||
    /subcheofbvip/i.test(String(taskType?.name || ''))
  );
}

/**
 * Đếm ô nhiệm vụ trên cả 2 layout:
 * - Sub thường: phần tử id toàn số (>=10 chữ số)
 * - VIP / likepost VIP: #dspost với button onclick like(...) chưa làm
 */
async function countTaskBoxes(page) {
  const done = Array.from(doneVipIds);
  return page.evaluate((doneIds) => {
    const numeric = Array.from(document.querySelectorAll('[id]')).filter((el) =>
      /^\d{10,}$/.test(el.id)
    ).length;

    const dspost = document.querySelector('#dspost');
    if (!dspost) return numeric;

    const doneSet = new Set(doneIds);
    let vipPending = 0;
    const buttons = dspost.querySelectorAll(
      'button[onclick*="like("], .form-group button.btn-default'
    );
    for (const btn of buttons) {
      if (/success/i.test(btn.className)) continue;
      const onclick = btn.getAttribute('onclick') || '';
      const m = onclick.match(
        /like\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*\)/i
      );
      if (!m) continue;
      if (doneSet.has(m[1])) continue;
      vipPending += 1;
    }

    return Math.max(numeric, vipPending);
  }, done);
}

/** Alias cũ — giữ export để script/debug cũ không gãy */
async function countNumericTaskBoxes(page) {
  return countTaskBoxes(page);
}

/**
 * Trang còn đang "Đang lấy nhiệm vụ"?
 */
async function isTaskListLoading(page) {
  return page.evaluate(() => /Đang lấy nhiệm vụ/i.test(document.body.innerText));
}

/**
 * Có thông báo cooldown spam? Trả về số giây cần chờ (nếu parse được).
 * @returns {Promise<{ active: boolean, seconds: number }>}
 */
async function getCooldownInfo(page) {
  return page.evaluate(() => {
    const text = document.body.innerText || '';
    const m = text.match(/Lấy nhiệm vụ sau\s+(\d+)\s*giây/i);
    if (m) {
      return { active: true, seconds: Number(m[1]) || 4 };
    }
    if (/spam sẽ văng/i.test(text)) {
      return { active: true, seconds: 5 };
    }
    return { active: false, seconds: 0 };
  });
}

async function hasCooldownMessage(page) {
  const info = await getCooldownInfo(page);
  return info.active;
}

/**
 * Thời gian chờ sau lần reload thứ n (1-based), tăng dần.
 */
function reloadWaitRange(attempt) {
  const base = config.delays.taskListLoad || { min: 800, max: 1500 };
  const backoff = config.delays.reloadBackoff || {
    factor: 1.8,
    maxMs: 45000,
  };
  const factor = Number(backoff.factor) || 1.8;
  const maxMs = Number(backoff.maxMs) || 45000;
  const n = Math.max(1, attempt);
  const scale = factor ** (n - 1);
  const min = Math.min(Math.round(base.min * scale), maxMs);
  const max = Math.min(
    Math.round(base.max * scale),
    Math.max(min + 200, Math.round(maxMs * 1.15))
  );
  return { min, max };
}

async function clickReloadList(page, reloadSel) {
  const reload = await findElement(page, reloadSel, 3000);
  if (!reload) return false;
  try {
    await page.evaluate((el) => el.click(), reload);
    return true;
  } catch {
    return false;
  }
}

/**
 * Chờ list xong load; nếu trống thì bấm #tailai với backoff tăng dần (không spam).
 */
async function ensureTaskList(page) {
  const reloadSel = config.selectors.ttc.reloadList || '#tailai';
  const backoff = config.delays.reloadBackoff || {};
  const maxAttempts = Number(backoff.maxAttempts) || 2;
  const deadline = Date.now() + (config.timeouts.taskList || 45000);
  let emptyReloads = 0;
  let waitedInitialAjax = false;

  while (Date.now() < deadline) {
    const loading = await isTaskListLoading(page);
    if (loading) {
      await randomDelay(150, 350);
      continue;
    }

    const count = await countTaskBoxes(page);
    if (count > 0) {
      return { ok: true, count, reloads: emptyReloads };
    }

    // VIP/AJAX: list có thể đổ vào #dspost mà không hiện chữ "Đang lấy…"
    if (!waitedInitialAjax && emptyReloads === 0) {
      waitedInitialAjax = true;
      await randomDelay(
        config.delays.taskListLoad.min,
        config.delays.taskListLoad.max
      );
      continue;
    }

    // Cooldown thật từ site — chờ đúng số giây, KHÔNG tính vào maxAttempts click
    const cooldown = await getCooldownInfo(page);
    if (cooldown.active) {
      const sec = Math.max(cooldown.seconds, 3);
      const extra = reloadWaitRange(Math.max(1, emptyReloads));
      const waitMs = Math.max(sec * 1000 + 500, extra.min);
      log.wait(
        `Site báo cooldown ${sec}s (spam sẽ văng) · nghỉ ~${Math.round(waitMs / 1000)}s rồi mới tải lại`
      );
      await randomDelay(waitMs, waitMs + 800);
      continue;
    }

    if (emptyReloads >= maxAttempts) {
      log.warn(
        `Đã tải lại ${emptyReloads}/${maxAttempts} lần vẫn trống — chuyển loại nhiệm vụ`
      );
      break;
    }

    emptyReloads += 1;
    const wait = reloadWaitRange(emptyReloads);
    log.wait(
      `Chưa có ô nhiệm vụ · tải lại #${emptyReloads}/${maxAttempts} · chờ ~${Math.round(wait.min / 1000)}–${Math.round(wait.max / 1000)}s`
    );

    await clickReloadList(page, reloadSel);
    await randomDelay(wait.min, wait.max);
  }

  const finalCount = await countTaskBoxes(page);
  if (finalCount > 0) {
    return { ok: true, count: finalCount, reloads: emptyReloads };
  }
  return {
    ok: false,
    count: 0,
    reloads: emptyReloads,
    reason: 'empty_after_reload',
  };
}

/**
 * Mở trang nhiệm vụ theo loại Facebook trên TTC.
 */
async function goToTaskType(page, taskType) {
  if (!taskType?.url || !String(taskType.url).trim()) {
    throw new Error(
      `Loại "${taskType?.name}" chưa có URL trong config.facebookTaskTypes — hãy dán URL trang nhiệm vụ TTC.`
    );
  }

  await page.goto(taskType.url, {
    waitUntil: 'domcontentloaded',
    timeout: config.timeouts.navigation,
  });
  await randomDelay(config.delays.short.min, config.delays.short.max);

  const list = await ensureTaskList(page);
  if (list.reason === 'empty_after_reload') {
    log.warn(`Chưa thấy ô nhiệm vụ sau ${list.reloads || 0} lần tải lại`);
    return { ok: false, emptyAfterReload: true, count: list.count || 0 };
  }
  if (!list.ok) {
    log.warn(`Chưa thấy ô nhiệm vụ sau khi chờ/tải lại (count=${list.count})`);
    return { ok: false, count: list.count || 0 };
  }
  log.ok(`Đã có ${list.count} ô nhiệm vụ trên trang`);
  return { ok: true, count: list.count };
}

/**
 * Còn nhiệm vụ không?
 * @returns {Promise<{ available: boolean, reason?: string, count?: number }>}
 */
async function hasAvailableTask(page) {
  const { startTask, noTask } = config.selectors.ttc;

  if (!startTask || !String(startTask).trim()) {
    return { available: false, reason: 'missing_selector' };
  }

  if (noTask && String(noTask).trim()) {
    const exhausted = await elementExists(page, noTask, 1500);
    if (exhausted) {
      return { available: false, reason: 'no_task_marker' };
    }
  }

  const count = await countTaskBoxes(page);
  if (count > 0) {
    const btnReady = await elementExists(page, startTask, 3000);
    if (btnReady) {
      return { available: true, count };
    }
    // Có ô nhưng selector chưa khớp — vẫn cho thử click (fallback trong clickStartTask)
    return { available: true, count, reason: 'boxes_without_button_match' };
  }

  // Thử tải lại (có backoff) rồi kiểm tra
  const list = await ensureTaskList(page);
  if (list.ok) {
    return { available: true, count: list.count };
  }

  if (list.reason === 'empty_after_reload') {
    return { available: false, reason: 'empty_after_reload', count: 0 };
  }

  return { available: false, reason: 'start_task_not_found', count: 0 };
}

/**
 * Click ô nhiệm vụ tiếp theo (UID số hoặc VIP #dspost chưa làm).
 */
async function clickStartTask(page) {
  const selector = config.selectors.ttc.startTask;
  if (!selector || !String(selector).trim()) {
    throw new Error('Chưa điền selectors.ttc.startTask trong config.js');
  }

  // VIP: lấy nút like(...) CHƯA nằm trong doneVipIds
  const vip = await page.evaluate((doneIds) => {
    const doneSet = new Set(doneIds);
    const buttons = Array.from(
      document.querySelectorAll(
        '#dspost button[onclick*="like("], #dspost .form-group button.btn-default'
      )
    );
    for (const btn of buttons) {
      if (/success/i.test(btn.className)) continue;
      const onclick = btn.getAttribute('onclick') || '';
      const m = onclick.match(
        /like\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*\)/i
      );
      if (!m) continue;
      if (doneSet.has(m[1])) continue;
      return { idpost: m[1], uid: m[2] };
    }
    return null;
  }, Array.from(doneVipIds));

  if (vip) {
    lastTaskId = vip.idpost;
    // Đánh dấu ngay khi mở — tránh vòng sau chọn lại cùng nick
    doneVipIds.add(vip.idpost);
    await page.evaluate(
      (idpost, uid) => {
        if (typeof like === 'function') {
          like(idpost, uid);
          return;
        }
        const btn = Array.from(
          document.querySelectorAll('#dspost button[onclick*="like("]')
        ).find((b) => (b.getAttribute('onclick') || '').includes(idpost));
        if (btn) btn.click();
      },
      vip.idpost,
      vip.uid
    );
    await randomDelay(200, 400);
    return vip;
  }

  const cursor = createHumanCursor(page);
  let el = await findElement(page, selector, config.timeouts.element);

  if (!el) {
    el = await page.evaluateHandle(() => {
      const box = Array.from(document.querySelectorAll('[id]')).find((node) =>
        /^\d{10,}$/.test(node.id)
      );
      if (!box) return null;
      return box.querySelector('button') || box;
    });
    el = el && el.asElement ? el.asElement() : null;
  }

  if (!el) {
    throw new Error('Không tìm thấy ô nhiệm vụ trên TTC');
  }

  lastTaskId = await page.evaluate((node) => {
    const withId = (node.closest && node.closest('[id]')) || node;
    return withId && /^\d{10,}$/.test(withId.id) ? withId.id : null;
  }, el);

  try {
    await humanClick(page, el, cursor);
  } catch (err) {
    log.warn(`humanClick lỗi (${err.message}) — dùng click DOM`);
    await page.evaluate((node) => {
      node.scrollIntoView({ block: 'center', inline: 'center' });
      node.click();
    }, el);
  }
  return { idpost: lastTaskId };
}

/**
 * Chờ tab mạng xã hội MỚI mở sau khi bấm làm nhiệm vụ.
 * Không fallback sang tab Facebook cũ (gây mở lại nick đã làm).
 * @returns {Promise<import('puppeteer').Page|null>}
 */
async function waitForSocialTab(browser, existingPages, timeoutMs) {
  const timeout = timeoutMs ?? config.timeouts.socialTab;
  const before = new Set(existingPages || []);

  const deadline = Date.now() + timeout;

  while (Date.now() < deadline) {
    const pages = await browser.pages();
    for (const p of pages) {
      if (before.has(p)) continue;
      try {
        await p
          .waitForNavigation({
            waitUntil: 'domcontentloaded',
            timeout: 10000,
          })
          .catch(() => {});
      } catch {
        // trang có thể đã load
      }
      return p;
    }

    await randomDelay(100, 250);
  }

  const pages = await browser.pages();
  const fbNew = pages.find(
    (p) => /facebook\.com|fb\.com/i.test(p.url()) && !before.has(p)
  );
  return fbNew || null;
}

/**
 * Delay rồi click nhận xu / xác nhận trên ô vừa làm (claim từng nhiệm vụ).
 * Không dùng #nhanall ở đây — TDCV gọi claimAllReward riêng.
 */
async function claimReward(page) {
  await randomDelay(config.delays.claimReward.min, config.delays.claimReward.max);

  const cursor = createHumanCursor(page);
  let el = null;

  if (lastTaskId) {
    el = await findElement(
      page,
      `//*[@id="${lastTaskId}"]//button[contains(@class,'success') or contains(@class,'btn-success') or contains(.,'Nhận') or contains(.,'Xác nhận')]`,
      4000
    );
    if (!el) {
      el = await findElement(page, `//*[@id="${lastTaskId}"]/button`, 3000);
    }
    if (!el) {
      el = await findElement(page, `//*[@id="${lastTaskId}"]//button`, 2000);
    }
  }

  if (!el) {
    const selector = config.selectors.ttc.claimReward;
    if (selector && String(selector).trim()) {
      el = await findElement(page, selector, config.timeouts.element);
    }
  }

  if (!el) {
    throw new Error(
      'Không tìm thấy nút nhận xu/xác nhận trên TTC (kiểm tra sau khi follow, ô có đổi nút không).'
    );
  }

  try {
    await humanClick(page, el, cursor);
  } catch (err) {
    log.warn(`humanClick claim lỗi (${err.message}) — dùng click DOM`);
    await page.evaluate((node) => {
      node.scrollIntoView({ block: 'center', inline: 'center' });
      node.click();
    }, el);
  }
  await randomDelay(config.delays.short.min, config.delays.short.max);
  lastTaskId = null;
}

/**
 * TDCV: bấm "Nhận Tất Cả Xu" (#nhanall) sau khi đã follow đủ batch.
 */
async function claimAllReward(page) {
  await randomDelay(config.delays.claimReward.min, config.delays.claimReward.max);

  const sel = config.selectors.ttc.claimAll || '#nhanall';
  const cursor = createHumanCursor(page);
  let el = await findElement(page, sel, 5000);
  if (!el) {
    el = await findElement(
      page,
      "//button[@id='nhanall' or contains(.,'Nhận TẤT CẢ') or contains(.,'Nhận tất cả')]",
      4000
    );
  }
  if (!el) {
    throw new Error('Không tìm thấy nút Nhận Tất Cả Xu (#nhanall)');
  }

  try {
    await humanClick(page, el, cursor);
  } catch (err) {
    log.warn(`humanClick nhanall lỗi (${err.message}) — dùng click DOM`);
    await page.evaluate((node) => {
      node.scrollIntoView({ block: 'center', inline: 'center' });
      node.click();
    }, el);
  }
  await randomDelay(config.delays.short.min, config.delays.short.max);
  lastTaskId = null;
}

module.exports = {
  goToTaskType,
  hasAvailableTask,
  clickStartTask,
  waitForSocialTab,
  claimReward,
  claimAllReward,
  ensureTaskList,
  countNumericTaskBoxes,
  countTaskBoxes,
  getLastTaskId,
  resetVipSession,
  markVipDone,
  getDoneVipIds,
  isBatchAllClaim,
};
