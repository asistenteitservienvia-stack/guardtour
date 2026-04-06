const express = require('express');
const { query, transaction } = require('../db');
const { authAdmin, authAny } = require('../middleware/auth');
const router = express.Router();

// GET /api/schedules
router.get('/', authAny, async (req, res) => {
  try {
    const schedules = await query('SELECT * FROM schedules WHERE active = true ORDER BY name');
    
    // Incluir checkpoints de cada schedule
    for (const sched of schedules.rows) {
      const cps = await query(
        `SELECT c.id, c.code, c.name, c.zone, c.icon, sc.sort_order
         FROM schedule_checkpoints sc
         JOIN checkpoints c ON c.id = sc.checkpoint_id
         WHERE sc.schedule_id = $1 AND c.active = true
         ORDER BY sc.sort_order`,
        [sched.id]
      );
      sched.checkpoints = cps.rows;
    }
    
    res.json(schedules.rows);
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

// POST /api/schedules
router.post('/', authAdmin, async (req, res) => {
  try {
    const { name, frequency, max_minutes, checkpoint_ids } = req.body;
    if (!name) return res.status(400).json({ error: 'name requerido' });

    const result = await transaction(async (client) => {
      const sched = await client.query(
        'INSERT INTO schedules (name, frequency, max_minutes, start_time, end_time) VALUES ($1, $2, $3, $4, $5) RETURNING *',
        [name, frequency, max_minutes || 60, req.body.start_time || null, req.body.end_time || null]
      );
      
      if (checkpoint_ids && checkpoint_ids.length > 0) {
        for (let i = 0; i < checkpoint_ids.length; i++) {
          await client.query(
            'INSERT INTO schedule_checkpoints (schedule_id, checkpoint_id, sort_order) VALUES ($1, $2, $3)',
            [sched.rows[0].id, checkpoint_ids[i], i + 1]
          );
        }
      }
      
      return sched.rows[0];
    });

    res.status(201).json(result);
  } catch (err) {
    console.error('[Schedules] Error creando:', err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// PUT /api/schedules/:id
router.put('/:id', authAdmin, async (req, res) => {
  try {
    const { name, frequency, max_minutes, checkpoint_ids, active } = req.body;
    
    const result = await transaction(async (client) => {
      const sched = await client.query(
        `UPDATE schedules SET name = COALESCE($1, name), frequency = COALESCE($2, frequency),
         max_minutes = COALESCE($3, max_minutes), active = COALESCE($4, active),
         start_time = COALESCE($5, start_time), end_time = COALESCE($6, end_time), updated_at = NOW()
         WHERE id = $7 RETURNING *`,
        [name, frequency, max_minutes, active, req.body.start_time, req.body.end_time, req.params.id]
      );
      
      if (checkpoint_ids) {
        await client.query('DELETE FROM schedule_checkpoints WHERE schedule_id = $1', [req.params.id]);
        for (let i = 0; i < checkpoint_ids.length; i++) {
          await client.query(
            'INSERT INTO schedule_checkpoints (schedule_id, checkpoint_id, sort_order) VALUES ($1, $2, $3)',
            [req.params.id, checkpoint_ids[i], i + 1]
          );
        }
      }
      
      return sched.rows[0];
    });

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

module.exports = router;
