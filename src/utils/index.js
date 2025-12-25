const s3 = require('./s3');
const helpers = require('./helpers');

module.exports = {
  ...s3,
  ...helpers,
};
