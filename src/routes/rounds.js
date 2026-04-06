const express = require('express');
const { query, transaction } = require('../db');
const { authGuard, authAdmin, authAny } = require('../middleware/auth');
const router = express.Router();

// =============================================
// GUARD ROUTES
// =============================================

// POST /api/rounds/start - Iniciar una ronda
router.post('/start', authGuard, async (req, res) => {
  try {
    const { schedule_id } = req.body;
    if (!schedule_id) return res.status(400).json({ error: 'schedule_id requerido' });

    // Verificar que no hay ronda activa para este guardia
    const active = await query(
      `SELECT id FROM rounds WHERE guard_id = $1 AND status = 'in_progress'`,
      [req.guard.id]
    );
    if (active.rows.length > 0) {
      return res.status(409).json({ error: 'Ya tienes una ronda activa', round_id: active.rows[0].id });
    }

    // Obtener total de checkpoints del schedule
    const cpCount = await query(
      'SELECT COUNT(*) as total FROM schedule_checkpoints WHERE schedule_id = $1',
      [schedule_id]
    );

    const result = await query(
      `INSERT INTO rounds (guard_id, schedule_id, status, total_checkpoints)
       VALUES ($1, $2, 'in_progress', $3) RETURNING *`,
      [req.guard.id, schedule_id, parseInt(cpCount.rows[0].total)]
    );

    // Obtener checkpoints del schedule para devolver al cliente
    const checkpoints = await query(
      `SELECT c.id, c.code, c.name, c.zone, c.icon, c.latitude, c.longitude, sc.sort_order
       FROM schedule_checkpoints sc
       JOIN checkpoints c ON c.id = sc.checkpoint_id
       WHERE sc.schedule_id = $1 AND c.active = true
       ORDER BY sc.sort_order`,
      [schedule_id]
    );

    res.status(201).json({
      round: result.rows[0],
      checkpoints: checkpoints.rows
    });
  } catch (err) {
    console.error('[Rounds] Error iniciando:', err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// POST /api/rounds/:id/scan - Escanear un checkpoint
router.post('/:id/scan', authGuard, async (req, res) => {
  try {
    const { checkpoint_code, latitude, longitude } = req.body;
    if (!checkpoint_code) return res.status(400).json({ error: 'checkpoint_code requerido' });

    // Verificar la ronda
    const round = await query(
      `SELECT id, guard_id, schedule_id, status FROM rounds WHERE id = $1`,
      [req.params.id]
    );
    if (round.rows.length === 0) return res.status(404).json({ error: 'Ronda no encontrada' });
    if (round.rows[0].guard_id !== req.guard.id) return res.status(403).json({ error: 'No es tu ronda' });
    if (round.rows[0].status !== 'in_progress') return res.status(400).json({ error: 'Ronda no está activa' });

    // Obtener checkpoint por código
    const cp = await query('SELECT id, code, name FROM checkpoints WHERE code = $1', [checkpoint_code]);
    if (cp.rows.length === 0) return res.status(404).json({ error: 'Checkpoint no encontrado' });

    // Verificar que el checkpoint pertenece al schedule
    const belongs = await query(
      'SELECT 1 FROM schedule_checkpoints WHERE schedule_id = $1 AND checkpoint_id = $2',
      [round.rows[0].schedule_id, cp.rows[0].id]
    );
    if (belongs.rows.length === 0) return res.status(400).json({ error: 'Checkpoint no pertenece a esta ronda' });

    // Insertar escaneo (ignorar duplicado)
    try {
      const scan = await query(
        `INSERT INTO scans (round_id, checkpoint_id, latitude, longitude)
         VALUES ($1, $2, $3, $4) RETURNING *`,
        [req.params.id, cp.rows[0].id, latitude, longitude]
      );

      // Actualizar contador
      await query(
        `UPDATE rounds SET scanned_checkpoints = (
          SELECT COUNT(*) FROM scans WHERE round_id = $1
        ), updated_at = NOW() WHERE id = $1`,
        [req.params.id]
      );

      res.status(201).json({
        scan: scan.rows[0],
        checkpoint: cp.rows[0],
        message: `Checkpoint ${cp.rows[0].name} escaneado`
      });
    } catch (err) {
      if (err.code === '23505') return res.status(409).json({ error: 'Checkpoint ya escaneado en esta ronda' });
      throw err;
    }
  } catch (err) {
    console.error('[Rounds] Error escaneando:', err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// POST /api/rounds/:id/gps - Guardar punto GPS
router.post('/:id/gps', authGuard, async (req, res) => {
  try {
    const { points } = req.body; // Array de { latitude, longitude, accuracy, recorded_at }
    
    if (!points || !Array.isArray(points)) {
      // Punto individual
      const { latitude, longitude, accuracy } = req.body;
      if (!latitude || !longitude) return res.status(400).json({ error: 'Coordenadas requeridas' });
      
      await query(
        'INSERT INTO gps_trail (round_id, latitude, longitude, accuracy) VALUES ($1, $2, $3, $4)',
        [req.params.id, latitude, longitude, accuracy]
      );
      return res.json({ saved: 1 });
    }

    // Batch de puntos (para sincronización offline)
    let saved = 0;
    for (const pt of points) {
      await query(
        'INSERT INTO gps_trail (round_id, latitude, longitude, accuracy, recorded_at) VALUES ($1, $2, $3, $4, $5)',
        [req.params.id, pt.latitude, pt.longitude, pt.accuracy, pt.recorded_at || new Date()]
      );
      saved++;
    }
    res.json({ saved });
  } catch (err) {
    console.error('[Rounds] Error GPS:', err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// POST /api/rounds/:id/end - Finalizar una ronda
router.post('/:id/end', authGuard, async (req, res) => {
  try {
    const { notes } = req.body;

    const round = await query('SELECT * FROM rounds WHERE id = $1', [req.params.id]);
    if (round.rows.length === 0) return res.status(404).json({ error: 'Ronda no encontrada' });
    if (round.rows[0].guard_id !== req.guard.id) return res.status(403).json({ error: 'No es tu ronda' });
    if (round.rows[0].status !== 'in_progress') return res.status(400).json({ error: 'Ronda no está activa' });

    const scannedCount = await query('SELECT COUNT(*) as total FROM scans WHERE round_id = $1', [req.params.id]);
    const scanned = parseInt(scannedCount.rows[0].total);
    const total = round.rows[0].total_checkpoints;
    const status = scanned >= total ? 'completed' : 'incomplete';
    const startedAt = new Date(round.rows[0].started_at);
    const duration = Math.ceil((Date.now() - startedAt.getTime()) / 60000);

    const result = await query(
      `UPDATE rounds SET status = $1, ended_at = NOW(), scanned_checkpoints = $2,
       duration_minutes = $3, notes = $4, updated_at = NOW()
       WHERE id = $5 RETURNING *`,
      [status, scanned, duration, notes, req.params.id]
    );

    // Crear alerta si fue incompleta
    if (status === 'incomplete') {
      await query(
        `INSERT INTO system_alerts (type, guard_id, round_id, message)
         VALUES ('incomplete_round', $1, $2, $3)`,
        [req.guard.id, req.params.id, `Ronda incompleta: ${scanned}/${total} puntos escaneados`]
      );
    }

    // Sync round_assignment status
    await query(
      `UPDATE round_assignments SET status = $1
       WHERE guard_id = $2 AND schedule_id = $3 AND assigned_date = CURRENT_DATE AND status = 'pending'`,
      [status === 'completed' ? 'completed' : 'missed', req.guard.id, round.rows[0].schedule_id]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error('[Rounds] Error finalizando:', err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/rounds/active - Ronda activa del guardia actual
router.get('/active', authGuard, async (req, res) => {
  try {
    const round = await query(
      `SELECT r.*, s.name as schedule_name, s.max_minutes
       FROM rounds r JOIN schedules s ON s.id = r.schedule_id
       WHERE r.guard_id = $1 AND r.status = 'in_progress'
       LIMIT 1`,
      [req.guard.id]
    );
    if (round.rows.length === 0) return res.json(null);

    // Obtener escaneos hechos
    const scans = await query(
      `SELECT sc.*, c.code, c.name as checkpoint_name, c.zone, c.icon
       FROM scans sc JOIN checkpoints c ON c.id = sc.checkpoint_id
       WHERE sc.round_id = $1 ORDER BY sc.scanned_at`,
      [round.rows[0].id]
    );

    // Obtener checkpoints del schedule
    const checkpoints = await query(
      `SELECT c.id, c.code, c.name, c.zone, c.icon, c.latitude, c.longitude, sc2.sort_order
       FROM schedule_checkpoints sc2
       JOIN checkpoints c ON c.id = sc2.checkpoint_id
       WHERE sc2.schedule_id = $1 AND c.active = true
       ORDER BY sc2.sort_order`,
      [round.rows[0].schedule_id]
    );

    res.json({
      ...round.rows[0],
      scans: scans.rows,
      checkpoints: checkpoints.rows
    });
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/rounds/my-history - Historial del guardia
router.get('/my-history', authGuard, async (req, res) => {
  try {
    const { limit = 20, offset = 0 } = req.query;
    const result = await query(
      `SELECT r.*, s.name as schedule_name
       FROM rounds r JOIN schedules s ON s.id = r.schedule_id
       WHERE r.guard_id = $1
       ORDER BY r.started_at DESC LIMIT $2 OFFSET $3`,
      [req.guard.id, limit, offset]
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

// =============================================
// ADMIN ROUTES
// =============================================

// GET /api/rounds - Todas las rondas (admin)
router.get('/', authAdmin, async (req, res) => {
  try {
    const { limit = 30, offset = 0, guard_id, status, date_from, date_to } = req.query;
    
    let where = [];
    let params = [];
    let i = 1;

    if (guard_id) { where.push(`r.guard_id = $${i++}`); params.push(guard_id); }
    if (status) { where.push(`r.status = $${i++}`); params.push(status); }
    if (date_from) { where.push(`r.started_at >= $${i++}`); params.push(date_from); }
    if (date_to) { where.push(`r.started_at <= $${i++}`); params.push(date_to); }

    const whereClause = where.length > 0 ? 'WHERE ' + where.join(' AND ') : '';
    
    params.push(limit, offset);
    const result = await query(
      `SELECT r.*, s.name as schedule_name, g.name as guard_name, g.avatar as guard_avatar, g.color as guard_color
       FROM rounds r
       JOIN schedules s ON s.id = r.schedule_id
       JOIN guards g ON g.id = r.guard_id
       ${whereClause}
       ORDER BY r.started_at DESC LIMIT $${i++} OFFSET $${i}`,
      params
    );

    const total = await query(`SELECT COUNT(*) FROM rounds r ${whereClause}`, params.slice(0, -2));
    
    res.json({ rounds: result.rows, total: parseInt(total.rows[0].count) });
  } catch (err) {
    console.error('[Rounds] Error listando:', err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/rounds/:id/detail - Detalle completo de una ronda (admin)
router.get('/:id/detail', authAny, async (req, res) => {
  try {
    const round = await query(
      `SELECT r.*, s.name as schedule_name, s.max_minutes, g.name as guard_name, g.avatar as guard_avatar
       FROM rounds r
       JOIN schedules s ON s.id = r.schedule_id
       JOIN guards g ON g.id = r.guard_id
       WHERE r.id = $1`,
      [req.params.id]
    );
    if (round.rows.length === 0) return res.status(404).json({ error: 'Ronda no encontrada' });

    const scans = await query(
      `SELECT sc.*, c.code, c.name as checkpoint_name, c.zone, c.icon
       FROM scans sc JOIN checkpoints c ON c.id = sc.checkpoint_id
       WHERE sc.round_id = $1 ORDER BY sc.scanned_at`,
      [req.params.id]
    );

    const trail = await query(
      'SELECT latitude, longitude, accuracy, recorded_at FROM gps_trail WHERE round_id = $1 ORDER BY recorded_at',
      [req.params.id]
    );

    const allCps = await query(
      `SELECT c.id, c.code, c.name, c.zone, c.icon, sc2.sort_order
       FROM schedule_checkpoints sc2
       JOIN checkpoints c ON c.id = sc2.checkpoint_id
       WHERE sc2.schedule_id = $1 ORDER BY sc2.sort_order`,
      [round.rows[0].schedule_id]
    );

    res.json({
      ...round.rows[0],
      scans: scans.rows,
      gps_trail: trail.rows,
      all_checkpoints: allCps.rows
    });
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

module.exports = router;
