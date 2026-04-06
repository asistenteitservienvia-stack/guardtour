const jwt = require('jsonwebtoken');
require('dotenv').config();

// Middleware para rutas de admin
const authAdmin = (req, res, next) => {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'Token requerido' });

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.type !== 'admin') return res.status(403).json({ error: 'Acceso denegado' });
    req.admin = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Token inválido o expirado' });
  }
};

// Middleware para rutas de guardia
const authGuard = (req, res, next) => {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'Token requerido' });

  try {
    const decoded = jwt.verify(token, process.env.JWT_GUARD_SECRET);
    if (decoded.type !== 'guard') return res.status(403).json({ error: 'Acceso denegado' });
    req.guard = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Token inválido o expirado' });
  }
};

// Middleware para rutas que aceptan ambos roles
const authAny = (req, res, next) => {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'Token requerido' });

  // Intentar como admin primero
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.type === 'admin') {
      req.admin = decoded;
      req.userType = 'admin';
      return next();
    }
  } catch {}

  // Intentar como guardia
  try {
    const decoded = jwt.verify(token, process.env.JWT_GUARD_SECRET);
    if (decoded.type === 'guard') {
      req.guard = decoded;
      req.userType = 'guard';
      return next();
    }
  } catch {}

  return res.status(401).json({ error: 'Token inválido' });
};

module.exports = { authAdmin, authGuard, authAny };
