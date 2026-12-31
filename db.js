// One SQLite database (apex.db) for everything the bot has to remember.
// Uses Node's built-in node:sqlite, so nothing extra to install.
const fs = require('fs');
const path = require('path');

let sql = null;
try {
  const { DatabaseSync } = require('node:sqlite');
  sql = new DatabaseSync(path.join(__dirname, 'apex.db'));
  sql.exec('CREATE TABLE IF NOT EXISTS store (name TEXT PRIMARY KEY, data TEXT NOT NULL)');
} catch (e) {
  console.error('SQLite not available, using JSON files:', e.message);
}

const row = (file) => sql?.prepare('SELECT data FROM store WHERE name = ?').get(path.basename(file));

module.exports = {
  // old .json files are still read until their data is saved into the database
  has: (file) => Boolean(row(file)) || fs.existsSync(file),
  read: (file) => row(file)?.data ?? fs.readFileSync(file, 'utf8'),
  write: (file, text) => {
    if (!sql) return fs.writeFileSync(file, text);
    sql.prepare('INSERT INTO store (name, data) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET data = excluded.data')
      .run(path.basename(file), text);
  }
};
