const Application = require('@waline/vercel');

module.exports = Application({
  plugins: [],
  async postSave(comment) {},
  async postUpdate(comment) {},
  async preSave(comment) {},
});