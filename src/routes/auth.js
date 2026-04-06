const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { query } = require('../db');
const router = express.Router();

// POST /api/auth/admin/login
router.post('/admin/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Usuario y contraseña requeridos' });

    const result = await query(
      'SELECT id, name, username, password_hash, role FROM admins WHERE username = $1 AND active = true',
      [username]
    );
    if (result.rows.length === 0) return res.status(401).json({ error: 'Credenciales incorrectas' });

    const admin = result.rows[0];
    const valid = await bcrypt.compare(password, admin.password_hash);
    if (!valid) return res.status(401).json({ error: 'Credenciales incorrectas' });

    const token = jwt.sign(
      { id: admin.id, name: admin.name, role: admin.role, type: 'admin' },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
    );

    res.json({
      token,
      user: { id: admin.id, name: admin.name, username: admin.username, role: admin.role }
    });
  } catch (err) {
    console.error('[Auth] Error admin login:', err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/auth/guards - Lista de perfiles de guardias (para pantalla de selección, sin auth)
router.get('/guards', async (req, res) => {
  try {
    const result = await query(
      'SELECT id, name, turno, avatar, color FROM guards WHERE active = true ORDER BY name'
    );
    res.json(result.rows);
  } catch (err) {
    console.error('[Auth] Error listando guardias:', err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// POST /api/auth/guard/login
router.post('/guard/login', async (req, res) => {
  try {
    const { guard_id, pin } = req.body;
    if (!guard_id || !pin) return res.status(400).json({ error: 'ID y PIN requeridos' });

    const result = await query(
      'SELECT id, name, cedula, pin, turno, avatar, color FROM guards WHERE id = $1 AND active = true',
      [guard_id]
    );
    if (result.rows.length === 0) return res.status(401).json({ error: 'Guardia no encontrado' });

    const guard = result.rows[0];
    const valid = await bcrypt.compare(pin, guard.pin);
    if (!valid) return res.status(401).json({ error: 'PIN incorrecto' });

    const token = jwt.sign(
      { id: guard.id, name: guard.name, type: 'guard' },
      process.env.JWT_GUARD_SECRET,
      { expiresIn: process.env.JWT_GUARD_EXPIRES_IN || '12h' }
    );

    res.json({
      token,
      user: { id: guard.id, name: guard.name, cedula: guard.cedula, turno: guard.turno, avatar: guard.avatar, color: guard.color }
    });
  } catch (err) {
    console.error('[Auth] Error guard login:', err);
    res.status(500).json({ error: 'Error interno' });
  }
});

module.exports = router;
