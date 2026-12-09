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
    case 'like_page':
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
    const normalize = (s) => (s || '').replace(/\s+/g, ' ').trim();

    if (/checkpoint|\/login|recover/i.test(url)) {
      return { kind: 'blocked', detail: 'checkpoint_or_login' };
    }

    /**
     * Link lỗi: nhận diện theo DOM (giống Follow), không scan cả body.innerText
     * (tránh false positive). Từ trang thật:
     * - h2 + span: "Bạn hiện không xem được nội dung này"
     * - a[aria-label="Đi đến Bảng feed"]
     */
    const unavailableHeadings = [
      'Bạn hiện không xem được nội dung này',
      "This content isn't available right now",
      "Sorry, this content isn't available",
      "You can't see this content",
      'You currently cannot view this content',
      'Trang này không khả dụng',
      'Nội dung này hiện không khả dụng',
      "This profile isn't available",
      "This page isn't available",
    ];
    const feedCtaLabels = [
      'Đi đến Bảng feed',
      'Go to Feed',
      'Go to News Feed',
    ];

    const headingEls = document.querySelectorAll(
      'h1, h2, h3, [role="heading"]'
    );
    for (const el of headingEls) {
      const t = normalize(el.innerText || el.textContent);
      if (!t) continue;
      if (unavailableHeadings.some((h) => t === h || t.startsWith(h))) {
        return { kind: 'broken', detail: 'content_unavailable' };
      }
    }

    const ctaEls = document.querySelectorAll(
      'a[aria-label], [role="link"][aria-label], [role="button"][aria-label], button[aria-label]'
    );
    for (const el of ctaEls) {
      const aria = normalize(el.getAttribute('aria-label'));
      if (feedCtaLabels.some((label) => aria === label)) {
        return { kind: 'broken', detail: 'content_unavailable' };
      }
    }

    // Fallback: span/text chính xác trong vùng CTA (khi thiếu aria-label)
    const textNodes = document.querySelectorAll('a span, [role="link"] span, [role="button"] span');
    for (const el of textNodes) {
      const t = normalize(el.innerText || el.textContent);
      if (feedCtaLabels.some((label) => t === label)) {
        return { kind: 'broken', detail: 'content_unavailable' };
      }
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

    /** "Thêm bạn bè" / "Add Friend" (+ optional tên) — fallback CTA trên profile không có Follow */
    const isAddFriendCta = (label) =>
      /^(Thêm bạn bè|Add friend)$/i.test(label) ||
      /^Thêm bạn bè\s+\S/i.test(label) ||
      /^Add friend\s+\S/i.test(label);

    const isLikeCta = (label) =>
      /^(Thích|Like)$/i.test(label) ||
      /Yêu thích/i.test(label);

    const isUnlikeCta = (label) =>
      /^(Bỏ thích|Unlike|Remove Like)$/i.test(label);

    if (act === 'follow') {
      const hasFollow = ariaLabels.some(isFollowCta);
      const hasAddFriend = ariaLabels.some(isAddFriendCta);
      const hasFollowing = ariaLabels.some(isFollowingCta);

      // Có nút Follow → luôn ưu tiên làm (không bị gợi ý "Following" làm nhiễu)
      if (hasFollow) {
        return { kind: 'ready', detail: 'follow_visible' };
      }
      // Profile chỉ có Thêm bạn bè → vẫn ready (fallback click)
      if (hasAddFriend) {
        return { kind: 'ready', detail: 'add_friend_visible' };
      }
      // Chỉ coi đã follow khi có Following và tuyệt đối không còn Follow / Add Friend
      if (hasFollowing && !hasFollow && !hasAddFriend) {
        return { kind: 'already_done', detail: 'already_following' };
      }
    }

    if (act === 'like' || act === 'like_page') {
      const hasLike = ariaLabels.some(isLikeCta);
      const hasUnlike = ariaLabels.some(isUnlikeCta);
      if (hasLike) {
        return { kind: 'ready', detail: 'like_visible' };
      }

      // Like page chéo: một số Page chỉ còn nút Theo dõi thay vì Thích
      if (act === 'like_page') {
        const hasFollow = ariaLabels.some(isFollowCta);
        const hasFollowing = ariaLabels.some(isFollowingCta);
        if (hasFollow) {
          return { kind: 'ready', detail: 'follow_visible' };
        }
        if (hasFollowing && !hasFollow) {
          return { kind: 'already_done', detail: 'already_following' };
        }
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
 * @returns {{ ok: boolean, clicked?: boolean, skipped?: boolean, alreadyDone?: boolean, broken?: boolean, reason?: string }}
 * `clicked: true` chỉ khi tìm thấy nút action và bấm được — dùng cho stats “Thành công”.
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

  /**
   * Follow: thử Theo dõi trước, rồi Thêm bạn bè.
   * Like page: thử Thích trước, rồi Theo dõi (cùng tính thành công nhiệm vụ).
   */
  const findSelectors =
    action === 'follow'
      ? [selector, config.selectors.facebook.addFriend].filter(
          (s) => s && String(s).trim()
        )
      : action === 'like_page'
        ? [selector, config.selectors.facebook.follow].filter(
            (s) => s && String(s).trim()
          )
        : [selector];

  const probeMs = config.timeouts.socialProbe || 2000;
  const actionMs = config.timeouts.socialAction || 3000;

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
      broken: true,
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

  // ready hoặc unknown: tìm nút theo vòng ngắn + re-probe (skip sớm nếu phát hiện broken)
  await humanScroll(page, config.scroll.minPx, config.scroll.maxPx);

  const cursor = createHumanCursor(page);
  const chunkMs = 750;
  const findDeadline = Date.now() + actionMs;
  let el = null;

  while (Date.now() < findDeadline) {
    const remaining = findDeadline - Date.now();
    if (remaining <= 0) break;

    const perTry = Math.min(
      chunkMs,
      Math.max(80, Math.floor(remaining / findSelectors.length))
    );

    for (let i = 0; i < findSelectors.length; i += 1) {
      el = await findElement(page, findSelectors[i], perTry);
      if (el) break;
    }
    if (el) break;

    let mid = { kind: 'unknown' };
    try {
      mid = await probeSocialPageState(page, action);
    } catch {
      mid = { kind: 'unknown', detail: 'probe_failed' };
    }

    if (mid.kind === 'already_done') {
      return {
        ok: true,
        alreadyDone: true,
        reason: 'Đã theo dõi/thích sẵn — bỏ qua nhanh',
      };
    }
    if (mid.kind === 'broken') {
      return {
        ok: false,
        skipped: true,
        broken: true,
        reason: `Link lỗi / không khả dụng (${mid.detail}) — bỏ qua nhanh`,
      };
    }
    if (mid.kind === 'blocked') {
      return {
        ok: false,
        skipped: true,
        reason: `Link lỗi / không khả dụng (${mid.detail}) — bỏ qua nhanh`,
      };
    }
  }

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
    if (again.kind === 'broken') {
      return {
        ok: false,
        skipped: true,
        broken: true,
        reason: `Link lỗi / không khả dụng (${again.detail}) — bỏ qua nhanh`,
      };
    }
    if (again.kind === 'blocked') {
      return {
        ok: false,
        skipped: true,
        reason: `Link lỗi / không khả dụng (${again.detail}) — bỏ qua nhanh`,
      };
    }

    return {
      ok: false,
      skipped: true,
      reason:
        action === 'follow'
          ? `Không thấy nút Theo dõi / Thêm bạn bè sau ${actionMs}ms — bỏ qua`
          : action === 'like_page'
            ? `Không thấy nút Thích / Theo dõi sau ${actionMs}ms — bỏ qua`
            : `Không thấy nút "${action}" sau ${actionMs}ms — bỏ qua`,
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
        clicked: false,
        skipped: true,
        reason: `Click "${action}" thất bại: ${err.message}`,
      };
    }
  }

  await randomDelay(
    config.delays.afterSocialClick.min,
    config.delays.afterSocialClick.max
  );

  // Thành công thật: đã tìm thấy nút và bấm được
  return { ok: true, clicked: true };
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
