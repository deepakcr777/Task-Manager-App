require('dotenv').config();
const fs = require('fs');
const path = require('path');
const pool = require('../db');

(async () => {
  try {
    await pool.query(fs.readFileSync(path.join(__dirname, '../../database/schema.sql'), 'utf8'));
    console.log('Database schema applied.');
  } catch (e) {
    console.error('Schema failed:', e.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
