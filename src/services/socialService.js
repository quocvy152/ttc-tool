const config = require('../config');
const {
  randomDelay,
  humanScroll,
  findElement,
  humanClick,
  createHumanCursor,
} = require('../utils/humanizer');

/**
 * Map action → selector Facebook trong config.
 */
function selectorForAction(action) {
  const fb = config.selectors.facebook;
  switch (action) {
    case 'like':
      return fb.like;
    case 'follow':
      return fb.follow;
    case 'share':
      return fb.share;
    case 'comment':
      return fb.commentReady;
    default:
      return '';
  }
}

/**
 * Quét trạng thái trang FB — chỉ kết luận chắc chắn.
 * Không dùng tín hiệu mơ hồ (text ngắn, "Bạn bè" trên nav, Following ở gợi ý…).
 */
async function probeSocialPageState(page, action) {
  return page.evaluate((act) => {
    const url = location.href || '';
    const text = (document.body && document.body.innerText) || '';
    const title = document.title || '';

    if (/checkpoint|\/login|recover/i.test(url)) {
      return { kind: 'blocked', detail: 'checkpoint_or_login' };
    }

    // Chỉ các câu lỗi rõ ràng của Facebook (không dùng "went wrong" chung chung)
    const brokenRe =
      /This content isn't available right now|Sorry, this content isn't available|Content Not Found|Page Not Found|Trang này không khả dụng|Nội dung này hiện không khả dụng|Không tìm thấy trang|The link you followed may be broken|liên kết bạn theo dõi có thể bị hỏng|This profile isn't available|profile isn't available/i;
    if (brokenRe.test(text) || brokenRe.test(title)) {
      return { kind: 'broken', detail: 'content_unavailable' };
    }

    const actionButtons = Array.from(
      document.querySelectorAll('[role="button"][aria-label], button[aria-label]')
    );

    const ariaLabels = actionButtons
      .map((n) => (n.getAttribute('aria-label') || '').trim())
      .filter(Boolean);

    /** Khớp aria-label chính xác hoặc "Theo dõi Tên" / "Follow Name" */
    const isFollowCta = (label) =>
      /^(Theo dõi|Follow)$/i.test(label) ||
      /^Theo dõi\s+\S/i.test(label) ||
      /^Follow\s+\S/i.test(label);

    const isFollowingCta = (label) =>
      /^(Đang theo dõi|Following)$/i.test(label) ||
      /^Đang theo dõi\s+\S/i.test(label) ||
      /^Following\s+\S/i.test(label);

    const isLikeCta = (label) =>
      /^(Thích|Like)$/i.test(label) ||
      /Yêu thích/i.test(label);

    const isUnlikeCta = (label) =>
      /^(Bỏ thích|Unlike|Remove Like)$/i.test(label);

    if (act === 'follow') {
      const hasFollow = ariaLabels.some(isFollowCta);
      const hasFollowing = ariaLabels.some(isFollowingCta);

      // Có nút Follow → luôn ưu tiên làm (không bị gợi ý "Following" làm nhiễu)
      if (hasFollow) {
        return { kind: 'ready', detail: 'follow_visible' };
      }
      // Chỉ coi đã follow khi có Following và tuyệt đối không còn Follow
      if (hasFollowing && !hasFollow) {
        return { kind: 'already_done', detail: 'already_following' };
      }
    }

    if (act === 'like') {
      const hasLike = ariaLabels.some(isLikeCta);
      const hasUnlike = ariaLabels.some(isUnlikeCta);
      if (hasLike) {
        return { kind: 'ready', detail: 'like_visible' };
      }
      if (hasUnlike && !hasLike) {
        return { kind: 'already_done', detail: 'already_liked' };
      }
    }

    return { kind: 'unknown', detail: 'no_clear_signal' };
  }, action);
}

/**
 * Chờ đến ready / already_done / broken. Text ngắn trong lúc load → unknown (tiếp tục chờ).
 */
async function waitForSocialProbe(page, action, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last = { kind: 'unknown', detail: 'pending' };

  while (Date.now() < deadline) {
    try {
      last = await probeSocialPageState(page, action);
    } catch {
      // Lỗi probe tạm thời (navigating) — không kết luận broken
      last = { kind: 'unknown', detail: 'probe_transient_error' };
      await randomDelay(150, 250);
      continue;
    }
    if (last.kind === 'ready' || last.kind === 'already_done' || last.kind === 'broken' || last.kind === 'blocked') {
      break;
    }
    await randomDelay(150, 280);
  }

  return last;
}

/**
 * Thực hiện tương tác trên tab Facebook.
 * Ưu tiên tìm + click nút thật; chỉ skip nhanh khi chắc chắn lỗi / đã làm.
 * @returns {{ ok: boolean, skipped?: boolean, alreadyDone?: boolean, reason?: string }}
 */
async function performSocialAction(page, action) {
  if (action === 'skip') {
    return { ok: false, skipped: true, reason: 'action=skip trong config' };
  }

  if (action === 'comment') {
    const ready = config.selectors.facebook.commentReady;
    if (!ready || !String(ready).trim()) {
      return {
        ok: false,
        skipped: true,
        reason:
          'Comment cần gõ chữ tự do hoặc chưa có selectors.facebook.commentReady — bỏ qua, không tự tạo nội dung.',
      };
    }
  }

  const selector = selectorForAction(action);
  if (!selector || !String(selector).trim()) {
    return {
      ok: false,
      skipped: true,
      reason: `Chưa điền selector Facebook cho action "${action}" trong config.js`,
    };
  }

  const probeMs = config.timeouts.socialProbe || 3500;
  const actionMs = config.timeouts.socialAction || 6000;

  await randomDelay(
    config.delays.socialLoadQuick?.min ?? 250,
    config.delays.socialLoadQuick?.max ?? 500
  );

  const url = page.url();
  if (/checkpoint|login|recover/i.test(url)) {
    return {
      ok: false,
      skipped: true,
      reason: `Facebook có vẻ checkpoint/login (${url}) — đóng tab và tiếp tục.`,
    };
  }

  const state = await waitForSocialProbe(page, action, probeMs);

  if (state.kind === 'blocked') {
    return {
      ok: false,
      skipped: true,
      reason: 'Facebook checkpoint/login — bỏ qua nhanh',
    };
  }

  if (state.kind === 'broken') {
    return {
      ok: false,
      skipped: true,
      reason: `Link lỗi / nội dung không khả dụng (${state.detail}) — bỏ qua nhanh`,
    };
  }

  if (state.kind === 'already_done') {
    return {
      ok: true,
      alreadyDone: true,
      reason:
        state.detail === 'already_liked'
          ? 'Đã thích sẵn — bỏ qua nhanh'
          : 'Đã theo dõi sẵn — bỏ qua nhanh',
    };
  }

  // ready hoặc unknown: luôn thử tìm nút theo selector (không skip sớm)
  await humanScroll(page, config.scroll.minPx, config.scroll.maxPx);

  const cursor = createHumanCursor(page);
  const el = await findElement(page, selector, actionMs);
  if (!el) {
    let again = { kind: 'unknown' };
    try {
      again = await probeSocialPageState(page, action);
    } catch {
      again = { kind: 'unknown', detail: 'probe_failed' };
    }

    if (again.kind === 'already_done') {
      return {
        ok: true,
        alreadyDone: true,
        reason: 'Đã theo dõi/thích sẵn — bỏ qua nhanh',
      };
    }
    if (again.kind === 'broken' || again.kind === 'blocked') {
      return {
        ok: false,
        skipped: true,
        reason: `Link lỗi / không khả dụng (${again.detail}) — bỏ qua nhanh`,
      };
    }

    return {
      ok: false,
      skipped: true,
      reason: `Không thấy nút "${action}" sau ${actionMs}ms — bỏ qua`,
    };
  }

  try {
    await humanClick(page, el, cursor);
  } catch (err) {
    try {
      await page.evaluate((node) => node.click(), el);
    } catch {
      return {
        ok: false,
        skipped: true,
        reason: `Click "${action}" thất bại: ${err.message}`,
      };
    }
  }

  await randomDelay(
    config.delays.afterSocialClick.min,
    config.delays.afterSocialClick.max
  );

  return { ok: true };
}

/**
 * Đóng tab social an toàn.
 */
async function closeSocialTab(page) {
  if (!page || page.isClosed()) {
    return;
  }
  try {
    await page.close({ runBeforeUnload: false });
  } catch {
    // tab có thể đã đóng
  }
}

module.exports = {
  performSocialAction,
  closeSocialTab,
  selectorForAction,
  probeSocialPageState,
};
