import session from 'express-session';
import { db, getSessionSecret } from './store.js';

class SqliteSessionStore extends session.Store {
  constructor() {
    super();
    this.getStmt = db.prepare('SELECT sess FROM sessions WHERE sid = ? AND expired > ?');
    this.setStmt = db.prepare(`
      INSERT INTO sessions (sid, sess, expired) VALUES (?, ?, ?)
      ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expired = excluded.expired
    `);
    this.destroyStmt = db.prepare('DELETE FROM sessions WHERE sid = ?');
    this.touchStmt = db.prepare('UPDATE sessions SET expired = ? WHERE sid = ?');
    this.cleanupStmt = db.prepare('DELETE FROM sessions WHERE expired <= ?');
  }

  get(sid, cb) {
    try {
      this.cleanupStmt.run(Date.now());
      const row = this.getStmt.get(sid, Date.now());
      cb(null, row ? JSON.parse(row.sess) : null);
    } catch (err) {
      cb(err);
    }
  }

  set(sid, sess, cb) {
    try {
      const maxAge = sess?.cookie?.maxAge || 1000 * 60 * 60 * 24 * 7;
      this.setStmt.run(sid, JSON.stringify(sess), Date.now() + maxAge);
      cb(null);
    } catch (err) {
      cb(err);
    }
  }

  destroy(sid, cb) {
    try {
      this.destroyStmt.run(sid);
      cb(null);
    } catch (err) {
      cb(err);
    }
  }

  touch(sid, sess, cb) {
    try {
      const maxAge = sess?.cookie?.maxAge || 1000 * 60 * 60 * 24 * 7;
      this.touchStmt.run(Date.now() + maxAge, sid);
      cb(null);
    } catch (err) {
      cb(err);
    }
  }
}

export function sessionMiddleware() {
  return session({
    name: 'court.sid',
    secret: getSessionSecret(),
    resave: false,
    saveUninitialized: false,
    store: new SqliteSessionStore(),
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.COOKIE_SECURE === '0' ? false : (process.env.NODE_ENV === 'production' ? true : 'auto'),
      maxAge: 1000 * 60 * 60 * 24 * 7,
    },
  });
}

export function loadUser(req, _res, next) {
  if (!req.session?.userId) {
    req.user = null;
    return next();
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(req.session.userId);
  req.user = user || null;
  if (!user) req.session.userId = null;
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Sign in required' });
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Sign in required' });
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'Insufficient rank for this action' });
    next();
  };
}

export function requireCheck(fn, message = 'Insufficient rank for this action') {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Sign in required' });
    if (!fn(req.user.role, req)) return res.status(403).json({ error: message });
    next();
  };
}
