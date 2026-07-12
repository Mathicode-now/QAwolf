'use strict';

module.exports = {
  testDir: './tests',
  timeout: 30 * 1000,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    headless: true,
  },
};
