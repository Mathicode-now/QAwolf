const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const {
  resolveBrowserType,
  resolveTimeoutMs,
  resolveStartUrl,
  resolveArticleCount,
  resolveSortOrder,
  resolveHeadless,
} = require('../lib/hackernews');

const fixtures = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'data', 'hackernews-fixtures.json'), 'utf8')
);

function clearEnv() {
  delete process.env.HN_BROWSER;
  delete process.env.HN_TIMEOUT_MS;
  delete process.env.HN_URL;
  delete process.env.HN_ARTICLE_COUNT;
  delete process.env.HN_SORT_ORDER;
  delete process.env.HEADLESS;
}

test.describe('Hacker News helper resolution', () => {
  for (const fixture of fixtures) {
    test(`${fixture.id} ${fixture.name}`, () => {
      clearEnv();

      if (fixture.set) {
        for (const [key, value] of Object.entries(fixture.set)) {
          process.env[key] = value;
        }
      }

      const resolver = {
        resolveBrowserType,
        resolveTimeoutMs,
        resolveStartUrl,
        resolveArticleCount,
        resolveSortOrder,
        resolveHeadless,
      }[fixture.resolver];

      if (fixture.throws) {
        expect(() => resolver()).toThrow(new RegExp(fixture.errorPattern));
        return;
      }

      const result = resolver();

      if (fixture.assertion === 'value') {
        expect(result).toBe(fixture.expected);
      } else if (fixture.assertion === 'name') {
        expect(result.name).toBe(fixture.expected);
      } else if (fixture.assertion === 'sortOrder') {
        expect(result.name).toBe(fixture.expected.name);
        expect(result.label).toBe(fixture.expected.label);
      }
    });
  }
});
