const express = require('express');
const multer = require('multer');
const path = require('path');
const { query } = require('../db');
const { authGuard, authAdmin, authAny } = require('../middleware/auth');
const router = express.Router();

// Configurar multer para fotos
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, process.env.UPLOAD_DIR || './uploads'),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `incident_${Date.now()}_${Math.random().toString(36).substr(2, 6)}${ext}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: parseInt(process.env.MAX_FILE_SIZE) || 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = /jpeg|jpg|png|webp/;
    const ext = allowed.test(path.extname(file.originalname).toLowerCase());
    const mime = allowed.test(file.mimetype);
    cb(null, ext && mime);
  }
});

// POST /api/incidents - Reportar novedad (guardia)
router.post('/', authGuard, upload.single('photo'), async (req, res) => {
  try {
    const { checkpoint_id, round_id, title, description, urgency, latitude, longitude } = req.body;
    if (!title) return res.status(400).json({ error: 'title requerido' });

    const photoUrl = req.file ? `/uploads/${req.file.filename}` : null;

    const result = await query(
      `INSERT INTO incidents (guard_id, checkpoint_id, round_id, title, description, urgency, photo_url, latitude, longitude)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [req.guard.id, checkpoint_id, round_id, title, description, urgency || 'medium', photoUrl, latitude, longitude]
    );

    // Si es urgencia crítica, crear alerta automática
    if (urgency === 'critical') {
      await query(
        `INSERT INTO system_alerts (type, guard_id, message) VALUES ('panic', $1, $2)`,
        [req.guard.id, `Novedad CRÍTICA: ${title}`]
      );
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('[Incidents] Error creando:', err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/incidents - Listar novedades
router.get('/', authAny, async (req, res) => {
  try {
    const { limit = 30, offset = 0, status, urgency, guard_id } = req.query;
    
    let where = [];
    let params = [];
    let i = 1;

    // Si es guardia, solo ver las suyas
    if (req.userType === 'guard') {
      where.push(`i.guard_id = $${i++}`);
      params.push(req.guard.id);
    } else if (guard_id) {
      where.push(`i.guard_id = $${i++}`);
      params.push(guard_id);
    }
    if (status) { where.push(`i.status = $${i++}`); params.push(status); }
    if (urgency) { where.push(`i.urgency = $${i++}`); params.push(urgency); }

    const whereClause = where.length > 0 ? 'WHERE ' + where.join(' AND ') : '';
    params.push(limit, offset);

    const result = await query(
      `SELECT i.*, g.name as guard_name, g.avatar as guard_avatar,
       c.name as checkpoint_name, c.code as checkpoint_code
       FROM incidents i
       JOIN guards g ON g.id = i.guard_id
       LEFT JOIN checkpoints c ON c.id = i.checkpoint_id
       ${whereClause}
       ORDER BY i.created_at DESC LIMIT $${i++} OFFSET $${i}`,
      params
    );

    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

// PUT /api/incidents/:id/review - Marcar como revisada (admin)
router.put('/:id/review', authAdmin, async (req, res) => {
  try {
    const result = await query(
      `UPDATE incidents SET status = 'reviewed', reviewed_by = $1, reviewed_at = NOW(), updated_at = NOW()
       WHERE id = $2 RETURNING *`,
      [req.admin.id, req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'No encontrada' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

// PUT /api/incidents/:id/resolve - Marcar como resuelta (admin)
router.put('/:id/resolve', authAdmin, async (req, res) => {
  try {
    const { resolution_notes } = req.body;
    const result = await query(
      `UPDATE incidents SET status = 'resolved', resolved_by = $1, resolved_at = NOW(),
       resolution_notes = $2, updated_at = NOW()
       WHERE id = $3 RETURNING *`,
      [req.admin.id, resolution_notes, req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'No encontrada' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

module.exports = router;
