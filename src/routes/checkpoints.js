const express = require('express');
const { query } = require('../db');
const { authAdmin, authAny } = require('../middleware/auth');
const router = express.Router();

// GET /api/checkpoints
router.get('/', authAny, async (req, res) => {
  try {
    const result = await query(
      'SELECT * FROM checkpoints WHERE active = true ORDER BY sort_order'
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

// POST /api/checkpoints
router.post('/', authAdmin, async (req, res) => {
  try {
    const { code, name, description, zone, icon, latitude, longitude, sort_order } = req.body;
    if (!code || !name || !zone) return res.status(400).json({ error: 'code, name y zone son requeridos' });

    const result = await query(
      `INSERT INTO checkpoints (code, name, description, zone, icon, latitude, longitude, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [code, name, description, zone, icon || '📍', latitude, longitude, sort_order || 0]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Código ya existe' });
    res.status(500).json({ error: 'Error interno' });
  }
});

// PUT /api/checkpoints/:id
router.put('/:id', authAdmin, async (req, res) => {
  try {
    const { name, description, zone, icon, latitude, longitude, sort_order, active } = req.body;
    const result = await query(
      `UPDATE checkpoints SET name = COALESCE($1, name), description = COALESCE($2, description),
       zone = COALESCE($3, zone), icon = COALESCE($4, icon), latitude = COALESCE($5, latitude),
       longitude = COALESCE($6, longitude), sort_order = COALESCE($7, sort_order),
       active = COALESCE($8, active), updated_at = NOW()
       WHERE id = $9 RETURNING *`,
      [name, description, zone, icon, latitude, longitude, sort_order, active, req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Checkpoint no encontrado' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

// DELETE /api/checkpoints/:id (soft delete)
router.delete('/:id', authAdmin, async (req, res) => {
  try {
    await query('UPDATE checkpoints SET active = false, updated_at = NOW() WHERE id = $1', [req.params.id]);
    res.json({ message: 'Checkpoint desactivado' });
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/checkpoints/:id/qr - Datos para generar QR
router.get('/:id/qr', authAdmin, async (req, res) => {
  try {
    const result = await query('SELECT id, code, name, zone FROM checkpoints WHERE id = $1', [req.params.id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'No encontrado' });
    const cp = result.rows[0];
    // El contenido del QR es un JSON minificado con el código
    res.json({
      checkpoint: cp,
      qr_content: JSON.stringify({ t: 'gt', c: cp.code, id: cp.id }),
      qr_label: `${cp.code} - ${cp.name}`
    });
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

module.exports = router;
