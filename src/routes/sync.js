const express = require('express');
const { query, transaction } = require('../db');
const { authGuard } = require('../middleware/auth');
const router = express.Router();

/**
 * POST /api/sync
 * 
 * Endpoint de sincronización para modo offline.
 * La app del guardia acumula datos localmente cuando no hay internet
 * y los envía todos de golpe cuando vuelve la conexión.
 * 
 * Body: {
 *   rounds: [{ schedule_id, started_at, ended_at, status, scans: [...], gps_trail: [...] }],
 *   incidents: [{ checkpoint_id, title, description, urgency, latitude, longitude, created_at }],
 *   panic_alerts: [{ latitude, longitude, message, created_at }],
 *   gps_points: [{ round_id_local, latitude, longitude, accuracy, recorded_at }]
 * }
 */
router.post('/', authGuard, async (req, res) => {
  try {
    const { rounds = [], incidents = [], panic_alerts = [], shift_handovers = [] } = req.body;
    
    const results = {
      rounds_synced: 0,
      scans_synced: 0,
      gps_synced: 0,
      incidents_synced: 0,
      panic_synced: 0,
      shifts_synced: 0,
      errors: []
    };

    // Sync rounds con sus scans y GPS
    for (const round of rounds) {
      try {
        const savedRound = await transaction(async (client) => {
          // Crear la ronda
          const cpCount = await client.query(
            'SELECT COUNT(*) as total FROM schedule_checkpoints WHERE schedule_id = $1',
            [round.schedule_id]
          );

          const r = await client.query(
            `INSERT INTO rounds (guard_id, schedule_id, status, started_at, ended_at, 
             total_checkpoints, scanned_checkpoints, duration_minutes, synced)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false) RETURNING id`,
            [
              req.guard.id, round.schedule_id, round.status || 'completed',
              round.started_at, round.ended_at,
              parseInt(cpCount.rows[0].total),
              round.scans ? round.scans.length : 0,
              round.duration_minutes
            ]
          );
          const roundId = r.rows[0].id;

          // Insertar scans
          if (round.scans && round.scans.length > 0) {
            for (const scan of round.scans) {
              // Buscar checkpoint por código
              const cp = await client.query(
                'SELECT id FROM checkpoints WHERE code = $1',
                [scan.checkpoint_code]
              );
              if (cp.rows.length > 0) {
                await client.query(
                  `INSERT INTO scans (round_id, checkpoint_id, scanned_at, latitude, longitude, synced)
                   VALUES ($1, $2, $3, $4, $5, false)
                   ON CONFLICT (round_id, checkpoint_id) DO NOTHING`,
                  [roundId, cp.rows[0].id, scan.scanned_at, scan.latitude, scan.longitude]
                );
                results.scans_synced++;
              }
            }
          }

          // Insertar GPS trail
          if (round.gps_trail && round.gps_trail.length > 0) {
            for (const pt of round.gps_trail) {
              await client.query(
                `INSERT INTO gps_trail (round_id, latitude, longitude, accuracy, recorded_at)
                 VALUES ($1, $2, $3, $4, $5)`,
                [roundId, pt.latitude, pt.longitude, pt.accuracy, pt.recorded_at]
              );
              results.gps_synced++;
            }
          }

          return roundId;
        });
        
        results.rounds_synced++;
      } catch (err) {
        results.errors.push({ type: 'round', error: err.message, data: { schedule_id: round.schedule_id, started_at: round.started_at } });
      }
    }

    // Sync incidents
    for (const inc of incidents) {
      try {
        let checkpointId = null;
        if (inc.checkpoint_code) {
          const cp = await query('SELECT id FROM checkpoints WHERE code = $1', [inc.checkpoint_code]);
          if (cp.rows.length > 0) checkpointId = cp.rows[0].id;
        }

        await query(
          `INSERT INTO incidents (guard_id, checkpoint_id, title, description, urgency, latitude, longitude, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [req.guard.id, checkpointId || inc.checkpoint_id, inc.title, inc.description, inc.urgency || 'medium', inc.latitude, inc.longitude, inc.created_at || new Date()]
        );
        results.incidents_synced++;
      } catch (err) {
        results.errors.push({ type: 'incident', error: err.message, data: { title: inc.title } });
      }
    }

    // Sync panic alerts
    for (const alert of panic_alerts) {
      try {
        await query(
          `INSERT INTO panic_alerts (guard_id, latitude, longitude, message, created_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [req.guard.id, alert.latitude, alert.longitude, alert.message, alert.created_at || new Date()]
        );
        results.panic_synced++;
      } catch (err) {
        results.errors.push({ type: 'panic', error: err.message });
      }
    }

    // Sync shift handovers
    for (const shift of shift_handovers) {
      try {
        await query(
          `INSERT INTO shift_handovers (outgoing_guard_id, incoming_guard_id, notes, shift_date)
           VALUES ($1, $2, $3, $4)`,
          [req.guard.id, shift.incoming_guard_id, shift.notes, shift.shift_date || new Date()]
        );
        results.shifts_synced++;
      } catch (err) {
        results.errors.push({ type: 'shift', error: err.message });
      }
    }

    console.log(`[Sync] Guard ${req.guard.name}: ${results.rounds_synced} rondas, ${results.scans_synced} scans, ${results.incidents_synced} novedades`);
    
    res.json({
      success: true,
      synced_at: new Date().toISOString(),
      ...results
    });
  } catch (err) {
    console.error('[Sync] Error:', err);
    res.status(500).json({ error: 'Error en sincronización' });
  }
});

// GET /api/sync/status - Verificar si hay datos pendientes del lado del servidor
router.get('/status', authGuard, async (req, res) => {
  try {
    const unsynced = await query(
      `SELECT COUNT(*) as count FROM rounds WHERE guard_id = $1 AND synced = false`,
      [req.guard.id]
    );
    res.json({
      server_time: new Date().toISOString(),
      unsynced_rounds: parseInt(unsynced.rows[0].count)
    });
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

module.exports = router;
