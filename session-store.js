// express-session store that keeps sessions in the database,
// so logins survive restarts, redeploys and serverless cold starts.
const session = require('express-session');
const { db } = require('./db');

const ONE_DAY = 24 * 60 * 60 * 1000;

function expiry(sess) {
  const exp = sess && sess.cookie && sess.cookie.expires;
  return exp ? new Date(exp).getTime() : Date.now() + ONE_DAY;
}

class DbSessionStore extends session.Store {
  get(sid, cb) {
    db.get('SELECT sess FROM sessions WHERE sid = ? AND expires > ?', sid, Date.now())
      .then((row) => cb(null, row ? JSON.parse(row.sess) : null), cb);
  }

  set(sid, sess, cb = () => {}) {
    db.run(`INSERT INTO sessions (sid, sess, expires) VALUES (?, ?, ?)
            ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expires = excluded.expires`,
    sid, JSON.stringify(sess), expiry(sess))
      .then(() => {
        // Occasionally clean out expired sessions (no timers: they don't run on serverless)
        if (Math.random() < 0.02) db.run('DELETE FROM sessions WHERE expires <= ?', Date.now()).catch(() => {});
        cb(null);
      }, cb);
  }

  touch(sid, sess, cb = () => {}) {
    db.run('UPDATE sessions SET expires = ? WHERE sid = ?', expiry(sess), sid).then(() => cb(null), cb);
  }

  destroy(sid, cb = () => {}) {
    db.run('DELETE FROM sessions WHERE sid = ?', sid).then(() => cb(null), cb);
  }
}

module.exports = DbSessionStore;
