const { createCursor } = require('ghost-cursor');

/**
 * Delay ngẫu nhiên: Min + Math.random() * (Max - Min)
 */
function randomDelay(min, max) {
  const ms = Math.floor(min + Math.random() * (max - min));
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Cuộn trang ngẫu nhiên (100–300px theo config) để mô phỏng đọc nội dung.
 */
async function humanScroll(page, minPx = 100, maxPx = 300) {
  const distance = Math.floor(minPx + Math.random() * (maxPx - minPx));
  await page.evaluate((dy) => {
    window.scrollBy({ top: dy, left: 0, behavior: 'smooth' });
  }, distance);
  await randomDelay(100, 250);
}

/**
 * Tạo ghost-cursor gắn với page.
 */
function createHumanCursor(page) {
  return createCursor(page);
}

/**
 * Phân biệt CSS selector vs XPath.
 */
function isXPath(selector) {
  return (
    typeof selector === 'string' &&
    (selector.startsWith('//') ||
      selector.startsWith('(//') ||
      selector.startsWith('./') ||
      selector.startsWith('.//'))
  );
}

/**
 * Tìm element theo CSS hoặc XPath. Trả về ElementHandle hoặc null.
 */
async function findElement(page, selector, timeout = 5000) {
  if (!selector || !String(selector).trim()) {
    return null;
  }

  const sel = String(selector).trim();

  try {
    if (isXPath(sel)) {
      await page.waitForFunction(
        (xp) => {
          const r = document.evaluate(
            xp,
            document,
            null,
            XPathResult.FIRST_ORDERED_NODE_TYPE,
            null
          );
          return r.singleNodeValue != null;
        },
        { timeout },
        sel
      );
      const handle = await page.evaluateHandle((xp) => {
        const r = document.evaluate(
          xp,
          document,
          null,
          XPathResult.FIRST_ORDERED_NODE_TYPE,
          null
        );
        return r.singleNodeValue;
      }, sel);
      const element = handle.asElement();
      if (!element) {
        await handle.dispose().catch(() => {});
        return null;
      }
      return element;
    }

    await page.waitForSelector(sel, { timeout, visible: true });
    return page.$(sel);
  } catch {
    return null;
  }
}

/**
 * Kiểm tra element có tồn tại (không chờ lâu).
 */
async function elementExists(page, selector, timeout = 2000) {
  const el = await findElement(page, selector, timeout);
  if (el) {
    try {
      await el.dispose();
    } catch {
      // ignore
    }
    return true;
  }
  return false;
}

/**
 * Di chuyển chuột Bezier + click bằng ghost-cursor.
 */
async function humanClick(page, elementOrSelector, cursor) {
  let element = elementOrSelector;
  if (typeof elementOrSelector === 'string') {
    element = await findElement(page, elementOrSelector);
  }
  if (!element) {
    throw new Error('Không tìm thấy element để click');
  }

  const activeCursor = cursor || createCursor(page);
  await activeCursor.click(element, {
    waitForClick: 50 + Math.random() * 100,
    hesitate: 50 + Math.random() * 150,
  });
}

module.exports = {
  randomDelay,
  humanScroll,
  createHumanCursor,
  isXPath,
  findElement,
  elementExists,
  humanClick,
};
