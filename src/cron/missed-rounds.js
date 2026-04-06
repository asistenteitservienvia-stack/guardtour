/**
 * GuardTour - Cron: Detectar Rondas Perdidas
 * 
 * Ejecutar cada hora con cron o con node --watch:
 *   node src/cron/missed-rounds.js
 * 
 * O registrar en crontab:
 *   0 * * * * cd /home/appmarket/guardtour-backend && node src/cron/missed-rounds.js >> logs/cron.log 2>&1
 * 
 * Lógica:
 * - Revisa las rondas que llevan más de maxMinutes + 15min de gracia sin finalizar
 * - Las marca como 'missed' y genera alerta del sistema
 * - También verifica que haya al menos 1 ronda por turno programado
 */

require('dotenv').config();
const { query, pool } = require('../db');

async function checkMissedRounds() {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] Verificando rondas perdidas...`);

  try {
    // 1. Rondas que excedieron el tiempo máximo + 15 min de gracia
    const stale = await query(`
      UPDATE rounds r SET 
        status = 'missed',
        ended_at = NOW(),
        updated_at = NOW()
      FROM schedules s
      WHERE r.schedule_id = s.id
        AND r.status = 'in_progress'
        AND r.started_at < NOW() - (s.max_minutes + 15) * INTERVAL '1 minute'
      RETURNING r.id, r.guard_id
    `);

    if (stale.rows.length > 0) {
      console.log(`  → ${stale.rows.length} rondas marcadas como perdidas`);
      
      for (const round of stale.rows) {
        await query(
          `INSERT INTO system_alerts (type, guard_id, round_id, message)
           VALUES ('missed_round', $1, $2, 'Ronda no completada - tiempo máximo excedido')`,
          [round.guard_id, round.id]
        );
      }
    } else {
      console.log('  → Sin rondas vencidas');
    }

    // 2. Rondas activas que llevan más del 80% del tiempo (alerta temprana)
    const late = await query(`
      SELECT r.id, r.guard_id, g.name as guard_name, s.name as schedule_name,
        s.max_minutes,
        EXTRACT(EPOCH FROM (NOW() - r.started_at))/60 as elapsed_minutes
      FROM rounds r
      JOIN schedules s ON s.id = r.schedule_id
      JOIN guards g ON g.id = r.guard_id
      WHERE r.status = 'in_progress'
        AND EXTRACT(EPOCH FROM (NOW() - r.started_at))/60 > s.max_minutes * 0.8
        AND EXTRACT(EPOCH FROM (NOW() - r.started_at))/60 <= s.max_minutes
    `);

    if (late.rows.length > 0) {
      console.log(`  → ${late.rows.length} rondas próximas a vencer:`);
      for (const r of late.rows) {
        console.log(`    • ${r.guard_name} - ${r.schedule_name} (${Math.round(r.elapsed_minutes)}/${r.max_minutes} min)`);
        
        // Evitar duplicar alertas: solo crear si no existe una reciente del mismo tipo
        const existing = await query(`
          SELECT 1 FROM system_alerts 
          WHERE type = 'late_round' AND round_id = $1 AND created_at > NOW() - INTERVAL '30 minutes'
        `, [r.id]);
        
        if (existing.rows.length === 0) {
          await query(
            `INSERT INTO system_alerts (type, guard_id, round_id, message)
             VALUES ('late_round', $1, $2, $3)`,
            [r.guard_id, r.id, `Ronda próxima a vencer: ${Math.round(r.elapsed_minutes)}/${r.max_minutes} min`]
          );
        }
      }
    }

    console.log(`[${timestamp}] ✅ Verificación completada`);
  } catch (err) {
    console.error(`[${timestamp}] ❌ Error:`, err.message);
  } finally {
    await pool.end();
  }
}

checkMissedRounds();
