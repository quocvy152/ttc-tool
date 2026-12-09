const path = require('path');

/**
 * Phase hiện tại: luôn chạy có cửa sổ (visible) để ổn định multi-task.
 * TTC_BACKGROUND=1 → headless nếu sau này cần chạy nền.
 */
const backgroundEnv =
  process.env.TTC_BACKGROUND === '1' ||
  process.env.TTC_BACKGROUND === 'true' ||
  process.env.TTC_BACKGROUND === 'yes';

const runMode = backgroundEnv ? 'background' : 'visible';
const isBackground = runMode === 'background';

/**
 * Selector dựa trên UI thật trang SUB (lưới ô trắng + nút #tailai),
 * và pattern bạn đã Inspect (ô nhiệm vụ = phần tử id = UID Facebook + /button).
 */
module.exports = {
  userDataDir: path.resolve(__dirname, '..', 'chrome-profile'),

  /** 'background' | 'visible' — mặc định visible */
  runMode,
  isBackground,

  /** false = hiện cửa sổ Chrome */
  headless: isBackground ? 'new' : false,

  /** Visible: full window; background: viewport cố định */
  viewport: isBackground ? { width: 1366, height: 768 } : null,

  delays: {
    /** Chờ FB load sau khi mở tab (đường thành công vẫn có thể dùng) */
    socialLoad: { min: 1000, max: 2000 },
    /** Chờ ngắn trước khi probe lỗi / đã follow */
    socialLoadQuick: { min: 200, max: 450 },
    afterSocialClick: { min: 300, max: 700 },
    /** Claim: ~3–5s — vẫn random */
    claimReward: { min: 3000, max: 5000 },
    betweenRounds: { min: 1500, max: 3000 },
    short: { min: 100, max: 300 },
    /** Chờ list nhiệm vụ AJAX / sau lần tải lại đầu */
    taskListLoad: { min: 800, max: 1500 },
    /**
     * Khi list trống: mỗi lần bấm #tailai chờ lâu hơn (tránh spam → ban).
     * wait = taskListLoad * factor^(n-1), giới hạn maxMs.
     */
    reloadBackoff: {
      factor: 1.8,
      maxMs: 45000,
      /** Số lần bấm Tải lại tối đa trong một lần ensureTaskList */
      maxAttempts: 2,
    },
    /**
     * Số lần link FB đã theo dõi/thích sẵn hoặc link lỗi trên cùng một loại
     * trước khi bỏ loại đó và chuyển sang loại enabled tiếp theo.
     */
    badTaskSwitchAfter: 10,
  },


  scroll: {
    minPx: 100,
    maxPx: 300,
  },

  timeouts: {
    navigation: 60000,
    /** Chờ tab FB mới mở */
    socialTab: 12000,
    element: 15000,
    /** Probe: lỗi rõ / đã follow|like (không kết luận khi trang đang load) */
    socialProbe: 2000,
    /** Tìm nút Like/Follow — tối đa ~3s; link lỗi bỏ qua sớm hơn nhờ probe */
    socialAction: 3000,
    /** Đủ chỗ cho cooldown site + vài lần reload backoff */
    taskList: 120000,
  },

  facebookTaskTypes: [
    {
      name: 'follow_subcheofbvip',
      url: 'https://tuongtaccheo.com/kiemtien/subcheofbvip',
      action: 'follow',
      enabled: true,
      /**
       * TDCV: follow từng nick, chỉ nhận xu 1 lần bằng #nhanall
       * sau khi đủ batchMin nhiệm vụ (mặc định 10).
       */
      claimMode: 'batch_all',
      batchMin: 10,
    },
    {
      name: 'follow_subcheo',
      url: 'https://tuongtaccheo.com/kiemtien/subcheo/',
      action: 'follow',
      enabled: true,
    },
    {
      name: 'like_pagecheo',
      url: 'https://tuongtaccheo.com/kiemtien/likepagecheo',
      /** Page FB: ưu tiên Thích, fallback Theo dõi (một số page chỉ còn Follow). */
      action: 'like_page',
      enabled: true,
    },
    {
      name: 'like_post_vip',
      url: 'https://tuongtaccheo.com/kiemtien/likepostvipcheo',
      action: 'like',
      enabled: true,
    },
    {
      name: 'like_post_vipre',
      url: 'https://tuongtaccheo.com/kiemtien/likepostvipre',
      action: 'like',
      enabled: true,
    },
    {
      name: 'share_sharecheo',
      url: 'https://tuongtaccheo.com/kiemtien/sharecheo',
      action: 'share',
      enabled: false,
    },
    {
      name: 'share_sharecheokemnoidung',
      url: 'https://tuongtaccheo.com/kiemtien/sharecheokemnoidung',
      action: 'share',
      enabled: false,
    },
  ],

  selectors: {
    ttc: {
      /**
       * Nút "Tải lại danh sách" — id thật trên trang: #tailai
       */
      reloadList: '#tailai',

      /**
       * Ô nhiệm vụ:
       * - Sub thường: id = UID Facebook (toàn số) + /button
       * - Theo dõi chéo VIP / likepost VIP: #dspost + button onclick like(...)
       */
      startTask:
        "//*[@id='dspost']//button[contains(@onclick,'like(')] | //*[string-length(@id)>=10 and translate(@id,'0123456789','')='']/button",

      /**
       * Claim từng ô (sub thường). TDCV dùng #nhanall riêng qua claimAllReward.
       */
      claimReward:
        "//*[string-length(@id)>=10 and translate(@id,'0123456789','')]//button[contains(@class,'success') or contains(@class,'btn-success') or contains(.,'Nhận') or contains(.,'Xác nhận')]",

      /** Chỉ TDCV / trang VIP batch */
      claimAll: '#nhanall',

      noTask: '',
    },
    facebook: {
      like:
        '//*[@aria-label="Thích" or @aria-label="Like" or contains(@aria-label,"Thích") or contains(@aria-label,"Like") or contains(@aria-label,"Yêu thích")]',
      /**
       * aria-label ổn định hơn xpath mount_0_0_xx (mount id đổi mỗi lần load).
       * Nếu nick FB tiếng Anh dùng Follow.
       */
      follow:
        '//*[@aria-label="Theo dõi" or @aria-label="Follow"] | //span[normalize-space()="Theo dõi" or normalize-space()="Follow"]/ancestor::*[@role="button"][1] | //span[normalize-space()="Theo dõi" or normalize-space()="Follow"]/ancestor::button[1]',
      /**
       * Fallback khi trang cá nhân không có Theo dõi (chỉ có Thêm bạn bè).
       * Dùng sau follow trong performSocialAction — vẫn tính thành công nhiệm vụ Theo dõi.
       */
      addFriend:
        '//*[@aria-label="Thêm bạn bè" or @aria-label="Add friend" or @aria-label="Add Friend"] | //span[normalize-space()="Thêm bạn bè" or normalize-space()="Add friend" or normalize-space()="Add Friend"]/ancestor::*[@role="button"][1] | //span[normalize-space()="Thêm bạn bè" or normalize-space()="Add friend" or normalize-space()="Add Friend"]/ancestor::button[1]',
      /**
       * Trang lỗi / không xem được nội dung — dùng trong probeSocialPageState (DOM).
       * Heading h2 + CTA aria-label giống cách nhận diện Follow.
       */
      unavailableHeading:
        '//h1[normalize-space()="Bạn hiện không xem được nội dung này" or normalize-space()="This content isn\'t available right now"] | //h2[normalize-space()="Bạn hiện không xem được nội dung này" or normalize-space()="This content isn\'t available right now"] | //*[@role="heading"][normalize-space()="Bạn hiện không xem được nội dung này"]',
      unavailableCta:
        '//*[@aria-label="Đi đến Bảng feed" or @aria-label="Go to Feed" or @aria-label="Go to News Feed"]',
      share: '',
      commentReady: '',
    },
  },
};
