require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const { pool } = require('./db');

const app = express();
const PORT = process.env.PORT || 4500;

// =============================================
// MIDDLEWARE
// =============================================

// Seguridad
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  crossOriginOpenerPolicy: false,
  originAgentCluster: false,
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "https://unpkg.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://unpkg.com"],
      imgSrc: ["'self'", "data:", "blob:", "https://api.qrserver.com"],
      connectSrc: ["'self'"],
      fontSrc: ["'self'", "https://unpkg.com"],
      scriptSrcAttr: ["'unsafe-inline'"],
      upgradeInsecureRequests: null,
    }
  }
}));

// CORS
app.use(cors({
  origin: ['http://178.156.204.177:4500', 'http://178.156.204.177', 'https://guardtour-sarp.duckdns.org'],
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 min
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas peticiones, intenta más tarde' }
});
app.use('/api/', limiter);

// Rate limit más estricto para login - solo aplica a POST (intentos de login reales)
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  skipSuccessfulRequests: true,
  message: { error: 'Demasiados intentos de login, espera 15 minutos' }
});
app.use('/api/auth/guard/login', loginLimiter);
app.use('/api/auth/admin/login', loginLimiter);

// Body parsing
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

// Directorio de uploads
const uploadDir = process.env.UPLOAD_DIR || './uploads';
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
// Uploads protegidos - requiere token via header o query param
app.use('/uploads', (req, res, next) => {
  const token = req.headers.authorization?.replace('Bearer ', '') || req.query.token;
  if (!token) return res.status(401).json({ error: 'Token requerido' });
  // Accept either admin or guard token
  try { jwt.verify(token, process.env.JWT_SECRET); return next(); } catch {}
  try { jwt.verify(token, process.env.JWT_GUARD_SECRET); return next(); } catch {}
  return res.status(401).json({ error: 'Token inválido' });
}, express.static(path.resolve(uploadDir)));
app.use(express.static(path.join(__dirname, '..', 'public')));

// =============================================
// RUTAS
// =============================================

app.use('/api/auth', require('./routes/auth'));
app.use('/api/guards', require('./routes/guards'));
app.use('/api/checkpoints', require('./routes/checkpoints'));
app.use('/api/schedules', require('./routes/schedules'));
app.use('/api/rounds', require('./routes/rounds'));
app.use('/api/assignments', require('./routes/assignments'));
app.use('/api/incidents', require('./routes/incidents'));
app.use('/api/shifts', require('./routes/dashboard')); // shifts + alerts + dashboard en un router
// Alias para rutas de alerts y dashboard
app.use('/api/alerts', require('./routes/dashboard'));
app.use('/api', require('./routes/dashboard'));
app.use('/api/sync', require('./routes/sync'));

// Health check
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({
      status: 'ok',
      service: 'guardtour-api',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      db: 'connected'
    });
  } catch (err) {
    res.status(503).json({ status: 'error', db: 'disconnected' });
  }
});

// 404
app.use((req, res) => {
  res.status(404).json({ error: 'Ruta no encontrada' });
});

// Error handler global
app.use((err, req, res, next) => {
  console.error('[Server] Error:', err);
  res.status(500).json({ error: 'Error interno del servidor' });
});

// =============================================
// START
// =============================================

app.listen(PORT, () => {
  console.log(`
  ╔═══════════════════════════════════════╗
  ║   🛡️  GuardTour API v1.0             ║
  ║   Puerto: ${PORT}                       ║
  ║   Modo: ${process.env.NODE_ENV || 'development'}               ║
  ╚═══════════════════════════════════════╝
  `);
});

module.exports = app;
