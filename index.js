'use strict';

const { sortHackerNewsArticles } = require('./lib/hackernews');

if (require.main === module) {
  (async () => {
    try {
      await sortHackerNewsArticles();
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  })();
}

module.exports = {
  sortHackerNewsArticles,
};
