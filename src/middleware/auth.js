exports.requireLogin = (req, res, next) =>
  req.session.user ? next() : res.status(401).json({ error: 'Please log in to continue.' });

exports.requireRole = (...roles) => (req, res, next) =>
  req.session.user && roles.includes(req.session.user.role)
    ? next()
    : res.status(403).json({ error: 'Your account does not have access to this page.' });
