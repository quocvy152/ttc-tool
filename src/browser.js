const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const config = require('./config');

puppeteer.use(StealthPlugin());

function isBackgroundMode() {
  return Boolean(config.isBackground);
}

/**
 * Ưu tiên Chrome hệ thống (cùng major với profile) để tránh lỗi
 * "downgrade … Access is denied" khi Puppeteer Chrome cũ hơn mở profile
 * đã được Chrome mới ghi (vd. 153 vs 148).
 */
function resolveChromeExecutable() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }

  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA &&
      path.join(
        process.env.LOCALAPPDATA,
        'Google',
        'Chrome',
        'Application',
        'chrome.exe'
      ),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return undefined;
}

/**
 * Khởi tạo Chromium/Chrome với stealth + userDataDir (profile bền vững).
 * Cookie/session TTC + Facebook nằm trong chrome-profile và sống qua các lần Ctrl+C.
 */
async function launchBrowser() {
  const background = isBackgroundMode();
  fs.mkdirSync(config.userDataDir, { recursive: true });

  const args = [
    '--no-sandbox',
    '--disable-blink-features=AutomationControlled',
  ];
  if (!background) {
    args.push('--start-maximized');
  }

  const executablePath = resolveChromeExecutable();
  const launchOpts = {
    headless: config.headless,
    userDataDir: config.userDataDir,
    defaultViewport: background ? config.viewport : null,
    args,
  };
  if (executablePath) {
    launchOpts.executablePath = executablePath;
  }

  const browser = await puppeteer.launch(launchOpts);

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
  resolveChromeExecutable,
};
