'use strict';
const { chromium, firefox, webkit } = require('playwright');

const BROWSERS = { chromium, firefox, webkit };

function resolveBrowserType() {
  const name = (process.env.HN_BROWSER || 'chromium').toLowerCase();
  const browserType = BROWSERS[name];

  if (!browserType) {
    throw new Error(
      `Unknown HN_BROWSER "${name}". Valid options: ${Object.keys(BROWSERS).join(', ')}.`
    );
  }

  return { name, browserType };
}

async function checkUrlReachable(page, url, timeoutMs) {
  let response;

  try {
    response = await page.goto(url, {
      waitUntil: 'domcontentloaded',
      timeout: timeoutMs,
    });
  } catch (error) {
    if (error.name === 'TimeoutError') {
      throw new Error(
        `The URL is not reachable: request to ${url} timed out after ${timeoutMs}ms.`
      );
    }

    throw new Error(
      `The URL is not reachable: network error while requesting ${url} (${error.message}).`
    );
  }

  if (!response) {
    throw new Error(`The URL is not reachable: no response received from ${url}.`);
  }

  const status = response.status();

  if (status >= 400) {
    throw new Error(
      `The URL is not reachable: ${url} responded with HTTP status ${status}.`
    );
  }

  return response;
}

async function waitForArticleRows(page, timeoutMs) {
  try {
    await page.locator('tr.athing').first().waitFor({ state: 'visible', timeout: timeoutMs });
  } catch (error) {
    const url = page.url();
    const title = await page.title().catch(() => '(unknown)');
    const bodyText = await page
      .locator('body')
      .innerText()
      .then((text) => text.replace(/\s+/g, ' ').trim().slice(0, 200))
      .catch(() => '(could not read page body)');

    throw new Error(
      `No article rows (tr.athing) appeared within ${timeoutMs}ms on ${url} ` +
        `(page title: "${title}"). This usually means the URL is not a valid HN ` +
        `listing page, or HN returned a rate-limit / block page instead of the ` +
        `listing. Page content preview: "${bodyText}"`
    );
  }
}

async function collectArticleIds(page) {
  const rows = page.locator('tr.athing');
  const count = await rows.count();
  const ids = [];

  for (let index = 0; index < count; index += 1) {
    const id = await rows.nth(index).getAttribute('id');
    if (id) {
      ids.push(Number(id));
    }
  }

  return ids;
}

function resolveTimeoutMs() {
  const raw = process.env.HN_TIMEOUT_MS;

  if (raw === undefined) {
    return 10000;
  }

  const parsed = Number(raw);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(
      `Invalid HN_TIMEOUT_MS "${raw}". Must be a positive number of milliseconds.`
    );
  }

  return parsed;
}

function resolveStartUrl() {
  const raw = process.env.HN_URL;

  if (raw === undefined) {
    return 'https://news.ycombinator.com/newest';
  }

  try {
    return new URL(raw).toString();
  } catch {
    throw new Error(`Invalid HN_URL "${raw}". Must be a valid absolute URL.`);
  }
}

function resolveArticleCount() {
  const raw = process.env.HN_ARTICLE_COUNT;

  if (raw === undefined) {
    return 100;
  }

  const parsed = Number(raw);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(
      `Invalid HN_ARTICLE_COUNT "${raw}". Must be a positive whole number.`
    );
  }

  return parsed;
}

const SORT_ORDERS = {
  desc: {
    label: 'newest to oldest',
    isInOrder: (prev, curr) => prev > curr,
  },
  asc: {
    label: 'oldest to newest',
    isInOrder: (prev, curr) => prev < curr,
  },
};

function resolveSortOrder() {
  const raw = (process.env.HN_SORT_ORDER || 'desc').toLowerCase();
  const sortOrder = SORT_ORDERS[raw];

  if (!sortOrder) {
    throw new Error(
      `Unknown HN_SORT_ORDER "${raw}". Valid options: ${Object.keys(SORT_ORDERS).join(', ')}.`
    );
  }

  return { name: raw, ...sortOrder };
}

function resolveHeadless() {
  const raw = process.env.HEADLESS;

  if (raw === undefined) {
    return true;
  }

  const normalized = raw.trim().toLowerCase();

  if (normalized === 'true') {
    return true;
  }

  if (normalized === 'false') {
    return false;
  }

  throw new Error(
    `Invalid HEADLESS "${raw}". Valid values: true, false.`
  );
}

async function sortHackerNewsArticles() {
  const { name, browserType } = resolveBrowserType();
  const headless = resolveHeadless();
  const timeoutMs = resolveTimeoutMs();
  const startUrl = resolveStartUrl();
  const articleCount = resolveArticleCount();
  const sortOrder = resolveSortOrder();

  console.log(`Launching ${name} (headless: ${headless})...`);
  console.log(`Target URL: ${startUrl}`);
  console.log(`Article count: ${articleCount}`);
  console.log(`Expected order: ${sortOrder.label}`);

  const browser = await browserType.launch({ headless });

  try {
    const context = await browser.newContext();
    const page = await context.newPage();

    let currentUrl = startUrl;
    const articleIds = [];
    let isFirstIteration = true;

    while (articleIds.length < articleCount) {
      if (isFirstIteration) {
        await checkUrlReachable(page, currentUrl, timeoutMs);
        isFirstIteration = false;
      } else {
        await page.goto(currentUrl, { waitUntil: 'domcontentloaded' });
      }

      await waitForArticleRows(page, timeoutMs);

      const pageIds = await collectArticleIds(page);
      if (pageIds.length === 0) {
        break;
      }

      articleIds.push(...pageIds);

      if (articleIds.length >= articleCount) {
        break;
      }

      const moreLink = page.locator('a.morelink').first();
      const nextHref = await moreLink.getAttribute('href');

      if (!nextHref) {
        break;
      }

      currentUrl = new URL(nextHref, startUrl).toString();
      await page.waitForTimeout(500);
    }

    const selected = articleIds.slice(0, articleCount);

    if (selected.length !== articleCount) {
      throw new Error(`Expected ${articleCount} articles but found ${selected.length}.`);
    }

    const isSorted = selected.every(
      (id, index) => index === 0 || sortOrder.isInOrder(selected[index - 1], id)
    );

    if (!isSorted) {
      const firstMismatchIndex = selected.findIndex(
        (id, index) => index > 0 && !sortOrder.isInOrder(selected[index - 1], id)
      );
      throw new Error(
        `The first ${articleCount} articles are not sorted from ${sortOrder.label}. Mismatch at position ${firstMismatchIndex + 1}.`
      );
    }

    console.log(`Validated ${selected.length} Hacker News articles from ${sortOrder.label}.`);
    console.log(`First 5 article IDs: ${selected.slice(0, 5).join(', ')}`);
    console.log(`Last 5 article IDs: ${selected.slice(-5).join(', ')}`);
  } finally {
    await browser.close();
  }
}

module.exports = {
  BROWSERS,
  resolveBrowserType,
  checkUrlReachable,
  waitForArticleRows,
  collectArticleIds,
  resolveTimeoutMs,
  resolveStartUrl,
  resolveArticleCount,
  resolveSortOrder,
  resolveHeadless,
  sortHackerNewsArticles,
};
