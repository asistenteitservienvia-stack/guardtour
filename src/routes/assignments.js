const express = require('express');
const { query } = require('../db');
const { authAdmin, authGuard, authAny } = require('../middleware/auth');
const router = express.Router();

// POST /api/assignments - Assign round(s) to a guard on a date (admin)
router.post('/', authAdmin, async (req, res) => {
  try {
    const { schedule_id, schedule_ids, guard_id, assigned_date, is_holiday } = req.body;
    if (!guard_id || !assigned_date) return res.status(400).json({ error: 'guard_id y assigned_date requeridos' });

    const ids = schedule_ids || (schedule_id ? [schedule_id] : []);
    if (ids.length === 0) return res.status(400).json({ error: 'schedule_id o schedule_ids requerido' });

    const results = [];
    for (const sid of ids) {
      const r = await query(
        `INSERT INTO round_assignments (schedule_id, guard_id, assigned_date, assigned_by, is_holiday)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [sid, guard_id, assigned_date, req.admin.id, is_holiday || false]
      );
      results.push(r.rows[0]);
    }

    res.status(201).json(results.length === 1 ? results[0] : results);
  } catch (err) {
    console.error('[Assignments] Error creating:', err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// POST /api/assignments/bulk - Bulk assign (for copy week)
router.post('/bulk', authAdmin, async (req, res) => {
  try {
    const { assignments } = req.body; // [{ schedule_id, guard_id, assigned_date, is_holiday }]
    if (!assignments || !Array.isArray(assignments)) return res.status(400).json({ error: 'assignments array requerido' });

    const results = [];
    for (const a of assignments) {
      const r = await query(
        `INSERT INTO round_assignments (schedule_id, guard_id, assigned_date, assigned_by, is_holiday)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [a.schedule_id, a.guard_id, a.assigned_date, req.admin.id, a.is_holiday || false]
      );
      results.push(r.rows[0]);
    }

    res.status(201).json({ created: results.length });
  } catch (err) {
    console.error('[Assignments] Error bulk:', err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/assignments?date=2026-03-28&week_start=2026-03-23 - Get assignments (admin)
router.get('/', authAdmin, async (req, res) => {
  try {
    const { date, week_start, guard_id } = req.query;

    let where = [];
    let params = [];
    let i = 1;

    if (date) {
      where.push(`ra.assigned_date = $${i++}`);
      params.push(date);
    } else if (week_start) {
      where.push(`ra.assigned_date >= $${i++} AND ra.assigned_date < ($${i++}::date + 7)`);
      params.push(week_start, week_start);
    }

    if (guard_id) {
      where.push(`ra.guard_id = $${i++}`);
      params.push(guard_id);
    }

    const whereClause = where.length > 0 ? 'WHERE ' + where.join(' AND ') : '';

    const result = await query(
      `SELECT ra.*, s.name as schedule_name, s.start_time, s.end_time, s.max_minutes, s.frequency,
              g.name as guard_name, g.avatar as guard_avatar, g.color as guard_color
       FROM round_assignments ra
       JOIN schedules s ON s.id = ra.schedule_id
       JOIN guards g ON g.id = ra.guard_id
       ${whereClause}
       ORDER BY ra.assigned_date, s.start_time`,
      params
    );

    res.json(result.rows);
  } catch (err) {
    console.error('[Assignments] Error listing:', err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/assignments/my - Get my assignments for today (guard)
router.get('/my', authGuard, async (req, res) => {
  try {
    const today = new Date().toISOString().split('T')[0];
    const result = await query(
      `SELECT ra.*, s.name as schedule_name, s.start_time, s.end_time, s.max_minutes, s.frequency,
              (SELECT COUNT(*) FROM schedule_checkpoints sc WHERE sc.schedule_id = s.id) as checkpoint_count
       FROM round_assignments ra
       JOIN schedules s ON s.id = ra.schedule_id
       WHERE ra.guard_id = $1 AND ra.assigned_date = $2
       ORDER BY s.start_time`,
      [req.guard.id, today]
    );

    // Also get checkpoints for each schedule
    for (const a of result.rows) {
      const cps = await query(
        `SELECT c.id, c.code, c.name, c.zone, c.icon, sc.sort_order
         FROM schedule_checkpoints sc
         JOIN checkpoints c ON c.id = sc.checkpoint_id
         WHERE sc.schedule_id = $1 AND c.active = true
         ORDER BY sc.sort_order`,
        [a.schedule_id]
      );
      a.checkpoints = cps.rows;
    }

    res.json(result.rows);
  } catch (err) {
    console.error('[Assignments] Error my:', err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// PUT /api/assignments/:id/status - Update status
router.put('/:id/status', authAny, async (req, res) => {
  try {
    const { status } = req.body;
    if (!['pending', 'completed', 'missed'].includes(status)) return res.status(400).json({ error: 'Status inválido' });

    const result = await query(
      'UPDATE round_assignments SET status = $1 WHERE id = $2 RETURNING *',
      [status, req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Asignación no encontrada' });

    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

// DELETE /api/assignments/:id
router.delete('/:id', authAdmin, async (req, res) => {
  try {
    const result = await query('DELETE FROM round_assignments WHERE id = $1 RETURNING id', [req.params.id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Asignación no encontrada' });
    res.json({ message: 'Asignación eliminada' });
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

// DELETE /api/assignments/date/:date - Delete all assignments for a date
router.delete('/date/:date', authAdmin, async (req, res) => {
  try {
    const result = await query('DELETE FROM round_assignments WHERE assigned_date = $1', [req.params.date]);
    res.json({ message: `${result.rowCount} asignaciones eliminadas` });
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

module.exports = router;
