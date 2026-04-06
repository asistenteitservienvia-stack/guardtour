const express = require('express');
const bcrypt = require('bcryptjs');
const { query } = require('../db');
const { authAdmin } = require('../middleware/auth');
const router = express.Router();

// GET /api/guards - Listar todos los guardias
router.get('/', authAdmin, async (req, res) => {
  try {
    const result = await query(`
      SELECT g.id, g.name, g.cedula, g.turno, g.avatar, g.color, g.phone, g.active, g.created_at,
        (SELECT COUNT(*) FROM rounds r WHERE r.guard_id = g.id) as total_rounds,
        (SELECT COUNT(*) FROM rounds r WHERE r.guard_id = g.id AND r.status = 'completed') as completed_rounds,
        (SELECT COUNT(*) FROM incidents i WHERE i.guard_id = g.id) as total_incidents
      FROM guards g ORDER BY g.name
    `);
    res.json(result.rows);
  } catch (err) {
    console.error('[Guards] Error listando:', err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/guards/:id
router.get('/:id', authAdmin, async (req, res) => {
  try {
    const result = await query('SELECT id, name, cedula, turno, avatar, color, phone, active FROM guards WHERE id = $1', [req.params.id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Guardia no encontrado' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

// POST /api/guards
router.post('/', authAdmin, async (req, res) => {
  try {
    const { name, cedula, pin, turno, avatar, color, phone } = req.body;
    if (!name || !pin || !turno) return res.status(400).json({ error: 'name, pin y turno son requeridos' });

    const pinHash = await bcrypt.hash(pin, 10);
    const result = await query(
      `INSERT INTO guards (name, cedula, pin, turno, avatar, color, phone) 
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, name, cedula, turno, avatar, color`,
      [name, cedula, pinHash, turno, avatar || name.split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase(), color || '#3472b8', phone]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Cédula ya registrada' });
    console.error('[Guards] Error creando:', err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// PUT /api/guards/:id
router.put('/:id', authAdmin, async (req, res) => {
  try {
    const { name, cedula, turno, avatar, color, phone, active } = req.body;
    const result = await query(
      `UPDATE guards SET name = COALESCE($1, name), cedula = COALESCE($2, cedula), turno = COALESCE($3, turno),
       avatar = COALESCE($4, avatar), color = COALESCE($5, color), phone = COALESCE($6, phone),
       active = COALESCE($7, active), updated_at = NOW()
       WHERE id = $8 RETURNING id, name, cedula, turno, avatar, color, active`,
      [name, cedula, turno, avatar, color, phone, active, req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Guardia no encontrado' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

// PUT /api/guards/:id/pin - Cambiar PIN
router.put('/:id/pin', authAdmin, async (req, res) => {
  try {
    const { pin } = req.body;
    if (!pin || pin.length !== 4) return res.status(400).json({ error: 'PIN debe ser de 4 dígitos' });
    const pinHash = await bcrypt.hash(pin, 10);
    await query('UPDATE guards SET pin = $1, updated_at = NOW() WHERE id = $2', [pinHash, req.params.id]);
    res.json({ message: 'PIN actualizado' });
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

// DELETE /api/guards/:id - Eliminar guardia (solo si no tiene rondas/incidentes)
router.delete('/:id', authAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    // Verificar si tiene registros asociados
    const rounds = await query('SELECT COUNT(*) as c FROM rounds WHERE guard_id = $1', [id]);
    const incidents = await query('SELECT COUNT(*) as c FROM incidents WHERE guard_id = $1', [id]);
    if (parseInt(rounds.rows[0].c) > 0 || parseInt(incidents.rows[0].c) > 0) {
      return res.status(409).json({ error: 'No se puede eliminar: tiene rondas o incidentes registrados. Desactívalo en su lugar.' });
    }
    const result = await query('DELETE FROM guards WHERE id = $1 RETURNING id, name', [id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Guardia no encontrado' });
    res.json({ message: 'Guardia eliminado', guard: result.rows[0] });
  } catch (err) {
    console.error('[Guards] Error eliminando:', err);
    res.status(500).json({ error: 'Error interno' });
  }
});

module.exports = router;
