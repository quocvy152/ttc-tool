const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const config = require('./config');

puppeteer.use(StealthPlugin());

function isBackgroundMode() {
  return Boolean(config.isBackground);
}

/**
 * Khởi tạo Chromium/Chrome với stealth + userDataDir (profile bền vững).
 */
async function launchBrowser() {
  const background = isBackgroundMode();
  const args = [
    '--no-sandbox',
    '--disable-blink-features=AutomationControlled',
  ];
  if (!background) {
    args.push('--start-maximized');
  }

  const browser = await puppeteer.launch({
    headless: config.headless,
    userDataDir: config.userDataDir,
    defaultViewport: background ? config.viewport : null,
    args,
  });

  const pages = await browser.pages();
  const page = pages[0] || (await browser.newPage());

  if (background && config.viewport) {
    await page.setViewport(config.viewport).catch(() => {});
  }

  return { browser, page };
}

/**
 * Page còn dùng được không (chưa đóng / chưa detached frame).
 */
async function isPageAlive(page) {
  if (!page) return false;
  try {
    if (page.isClosed()) return false;
  } catch {
    return false;
  }
  try {
    await page.evaluate(() => true);
    return true;
  } catch {
    return false;
  }
}

/**
 * Lấy lại tab còn sống — ưu tiên tuongtaccheo.com, tránh lỗi detached Frame
 * sau khi user mở/đóng tab lúc login thủ công.
 */
async function resolveWorkingPage(browser, preferred = null) {
  if (await isPageAlive(preferred)) {
    return preferred;
  }

  const pages = await browser.pages();
  const ttcPages = [];
  const otherAlive = [];

  for (const p of pages) {
    if (!(await isPageAlive(p))) continue;
    let url = '';
    try {
      url = p.url();
    } catch {
      continue;
    }
    if (/tuongtaccheo\.com/i.test(url)) {
      ttcPages.push(p);
    } else {
      otherAlive.push(p);
    }
  }

  if (ttcPages.length) {
    return ttcPages[0];
  }
  if (otherAlive.length) {
    return otherAlive[0];
  }

  return browser.newPage();
}

module.exports = {
  launchBrowser,
  isPageAlive,
  resolveWorkingPage,
  isBackgroundMode,
};
