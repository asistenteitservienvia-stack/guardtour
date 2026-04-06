const express = require('express');
const { query } = require('../db');
const { authGuard, authAdmin, authAny } = require('../middleware/auth');
const router = express.Router();

// =============================================
// SHIFT HANDOVERS
// =============================================

// POST /api/shifts - Crear entrega de turno (guardia)
router.post('/', authGuard, async (req, res) => {
  try {
    const { incoming_guard_id, notes } = req.body;
    if (!incoming_guard_id) return res.status(400).json({ error: 'incoming_guard_id requerido' });

    // Verificar si ya existe entrega de turno hoy para este guardia
    const existing = await query(
      `SELECT id, incoming_guard_id FROM shift_handovers
       WHERE outgoing_guard_id = $1 AND shift_date = CURRENT_DATE`,
      [req.guard.id]
    );
    if (existing.rows.length > 0) {
      return res.status(409).json({
        error: 'Ya entregaste turno hoy',
        existing: existing.rows[0]
      });
    }

    const result = await query(
      `INSERT INTO shift_handovers (outgoing_guard_id, incoming_guard_id, notes)
       VALUES ($1, $2, $3) RETURNING *`,
      [req.guard.id, incoming_guard_id, notes]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

// PUT /api/shifts/:id/confirm - Confirmar entrega (guardia entrante)
router.put('/:id/confirm', authGuard, async (req, res) => {
  try {
    const result = await query(
      `UPDATE shift_handovers SET status = 'confirmed', confirmed_at = NOW()
       WHERE id = $1 AND incoming_guard_id = $2 RETURNING *`,
      [req.params.id, req.guard.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Entrega no encontrada o no te corresponde' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/shifts - Listar entregas
router.get('/', authAny, async (req, res) => {
  try {
    const { limit = 20 } = req.query;
    const result = await query(
      `SELECT sh.*,
       og.name as outgoing_name, og.avatar as outgoing_avatar, og.color as outgoing_color,
       ig.name as incoming_name, ig.avatar as incoming_avatar, ig.color as incoming_color
       FROM shift_handovers sh
       JOIN guards og ON og.id = sh.outgoing_guard_id
       JOIN guards ig ON ig.id = sh.incoming_guard_id
       ORDER BY sh.shift_date DESC LIMIT $1`,
      [limit]
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

// =============================================
// PANIC ALERTS
// =============================================

// POST /api/alerts/panic - Enviar alerta de pánico (guardia)
router.post('/panic', authGuard, async (req, res) => {
  try {
    const { latitude, longitude, message } = req.body;
    const result = await query(
      `INSERT INTO panic_alerts (guard_id, latitude, longitude, message) VALUES ($1, $2, $3, $4) RETURNING *`,
      [req.guard.id, latitude, longitude, message]
    );

    // Crear alerta del sistema
    await query(
      `INSERT INTO system_alerts (type, guard_id, message) VALUES ('panic', $1, $2)`,
      [req.guard.id, `🚨 ALERTA DE PÁNICO - ${req.guard.name} - Lat: ${latitude}, Lng: ${longitude}`]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

// PUT /api/alerts/panic/:id/ack - Reconocer alerta (admin)
router.put('/panic/:id/ack', authAdmin, async (req, res) => {
  try {
    const result = await query(
      `UPDATE panic_alerts SET acknowledged = true, acknowledged_by = $1, acknowledged_at = NOW()
       WHERE id = $2 RETURNING *`,
      [req.admin.id, req.params.id]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/alerts - Todas las alertas del sistema (admin)
router.get('/', authAdmin, async (req, res) => {
  try {
    const { resolved, limit = 30 } = req.query;
    let where = resolved !== undefined ? `WHERE sa.resolved = ${resolved === 'true'}` : '';
    
    const result = await query(
      `SELECT sa.*, g.name as guard_name, g.avatar as guard_avatar
       FROM system_alerts sa
       LEFT JOIN guards g ON g.id = sa.guard_id
       ${where}
       ORDER BY sa.created_at DESC LIMIT $1`,
      [limit]
    );

    const panic = await query(
      `SELECT pa.*, g.name as guard_name, g.avatar as guard_avatar
       FROM panic_alerts pa JOIN guards g ON g.id = pa.guard_id
       WHERE pa.acknowledged = false
       ORDER BY pa.created_at DESC LIMIT 10`
    );

    res.json({ system_alerts: result.rows, panic_alerts: panic.rows });
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

// =============================================
// DASHBOARD / STATS
// =============================================

// GET /api/dashboard - Estadísticas (admin)
router.get('/dashboard', authAdmin, async (req, res) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayISO = today.toISOString();

    const [
      todayRounds,
      todayCompleted,
      todayMissed,
      todayInProgress,
      pendingIncidents,
      avgDuration,
      weeklyByGuard,
      recentIncidents,
      activeGuards
    ] = await Promise.all([
      query(`SELECT COUNT(*) FROM rounds WHERE started_at >= $1`, [todayISO]),
      query(`SELECT COUNT(*) FROM rounds WHERE started_at >= $1 AND status = 'completed'`, [todayISO]),
      query(`SELECT COUNT(*) FROM rounds WHERE started_at >= $1 AND status = 'missed'`, [todayISO]),
      query(`SELECT COUNT(*) FROM rounds WHERE status = 'in_progress'`, []),
      query(`SELECT COUNT(*) FROM incidents WHERE status = 'pending'`, []),
      query(`SELECT COALESCE(AVG(duration_minutes), 0) as avg FROM rounds WHERE duration_minutes IS NOT NULL AND started_at >= NOW() - INTERVAL '7 days'`, []),
      query(`
        SELECT g.id, g.name, g.avatar, g.color,
          COUNT(r.id) as total_rounds,
          COUNT(CASE WHEN r.status = 'completed' THEN 1 END) as completed_rounds
        FROM guards g
        LEFT JOIN rounds r ON r.guard_id = g.id AND r.started_at >= NOW() - INTERVAL '7 days'
        WHERE g.active = true
        GROUP BY g.id, g.name, g.avatar, g.color
        ORDER BY g.name
      `, []),
      query(`
        SELECT i.*, g.name as guard_name, c.name as checkpoint_name
        FROM incidents i
        JOIN guards g ON g.id = i.guard_id
        LEFT JOIN checkpoints c ON c.id = i.checkpoint_id
        ORDER BY i.created_at DESC LIMIT 5
      `, []),
      query(`
        SELECT DISTINCT g.id, g.name, g.avatar, g.color,
          (SELECT COUNT(*) FROM rounds r2 WHERE r2.guard_id = g.id AND r2.status = 'in_progress') > 0 as is_active,
          (SELECT COUNT(*) FROM rounds r3 WHERE r3.guard_id = g.id AND r3.started_at >= $1 AND r3.status = 'completed') as today_completed
        FROM guards g WHERE g.active = true ORDER BY g.name
      `, [todayISO])
    ]);

    const totalToday = parseInt(todayRounds.rows[0].count);
    const completedToday = parseInt(todayCompleted.rows[0].count);

    res.json({
      today: {
        total_rounds: totalToday,
        completed: completedToday,
        missed: parseInt(todayMissed.rows[0].count),
        in_progress: parseInt(todayInProgress.rows[0].count),
        compliance: totalToday > 0 ? Math.round((completedToday / totalToday) * 100) : 0,
        pending_incidents: parseInt(pendingIncidents.rows[0].count),
        avg_duration: Math.round(parseFloat(avgDuration.rows[0].avg)),
      },
      guards: activeGuards.rows,
      weekly_by_guard: weeklyByGuard.rows.map(g => ({
        ...g,
        compliance: parseInt(g.total_rounds) > 0
          ? Math.round((parseInt(g.completed_rounds) / parseInt(g.total_rounds)) * 100)
          : 0
      })),
      recent_incidents: recentIncidents.rows,
    });
  } catch (err) {
    console.error('[Dashboard] Error:', err);
    res.status(500).json({ error: 'Error interno' });
  }
});

module.exports = router;
