const jwt = require('jsonwebtoken');

// Roles, from most to least access:
//   superadmin  everything, plus managing user accounts
//   admin       everything except user accounts
//   checker     view / assign orders, pickers, checkers, completed orders, read-only team
//   picker      picker screens (start / finish picking) and sign-off
// Tokens issued before roles existed carry no role — those were admin logins.

function verify(req) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return { code: 401, error: 'No token provided' };
  try {
    const user = jwt.verify(token, process.env.JWT_SECRET);
    user.role = user.role || 'admin';
    return { user };
  } catch {
    return { code: 401, error: 'Invalid token' };
  }
}

// Any signed-in user
const auth = (req, res, next) => {
  const r = verify(req);
  if (r.error) return res.status(r.code).json({ error: r.error });
  req.user = r.user;
  next();
};

// Signed-in user with one of the given roles (superadmin always passes)
auth.allow = (...roles) => (req, res, next) => {
  const r = verify(req);
  if (r.error) return res.status(r.code).json({ error: r.error });
  req.user = r.user;
  if (r.user.role === 'superadmin' || roles.includes(r.user.role)) return next();
  res.status(403).json({ error: "You don't have access permission for this feature" });
};

auth.admin = auth.allow('admin');
auth.staff = auth.allow('admin', 'checker');            // office + checkers
auth.signoff = auth.allow('admin', 'picker');

module.exports = auth;
