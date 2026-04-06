# GuardTour Backend - CLAUDE.md

## Proyecto
Sistema de rondas de vigilancia para Grupo SARP. Backend API REST con Node.js + Express + PostgreSQL.

## Stack
- **Runtime:** Node.js 18+
- **Framework:** Express 4.x
- **Database:** PostgreSQL 14+ (DB: `guardtour_db`)
- **Auth:** JWT (dos tokens separados: admin y guardia)
- **Files:** Multer para fotos de incidentes
- **Process:** PM2

## Estructura
```
guardtour-backend/
├── src/
│   ├── server.js          # Entry point Express
│   ├── db.js              # Pool PostgreSQL + helpers
│   ├── middleware/
│   │   └── auth.js        # JWT middleware (authAdmin, authGuard, authAny)
│   └── routes/
│       ├── auth.js        # Login admin + guard (PIN)
│       ├── guards.js      # CRUD guardias (admin)
│       ├── checkpoints.js # CRUD checkpoints + QR data
│       ├── schedules.js   # CRUD programaciones de ronda
│       ├── rounds.js      # Start/scan/GPS/end ronda + historial
│       ├── incidents.js   # Novedades con foto + cambio estado
│       └── dashboard.js   # Stats + shifts + panic alerts
├── sql/
│   └── schema.sql         # Schema completo + datos iniciales
├── uploads/               # Fotos de incidentes
├── logs/                  # PM2 logs
├── .env                   # Variables de entorno (NO commitear)
├── ecosystem.config.js    # PM2 config
└── package.json
```

## Base de Datos
- **admins:** 2 usuarios (admin/admin1234, super/super1234)
- **guards:** 5 guardias con PIN hasheado (bcrypt)
- **checkpoints:** 8 puntos con GPS, zona, icono
- **schedules:** 3 programaciones (Completa 8pts, Perímetro 4pts, Express 3pts)
- **schedule_checkpoints:** Relación M:M schedule↔checkpoint
- **rounds:** Rondas realizadas (in_progress, completed, incomplete, missed)
- **scans:** Escaneos QR dentro de una ronda (unique round+checkpoint)
- **gps_trail:** Puntos GPS durante ronda (BIGSERIAL, puede ser masivo)
- **incidents:** Novedades con urgencia, foto, estados (pending→reviewed→resolved)
- **shift_handovers:** Entregas de turno
- **panic_alerts:** Alertas SOS con GPS
- **system_alerts:** Alertas automáticas del sistema

## Endpoints Principales

### Auth (sin token)
- `GET /api/auth/guards` → Lista perfiles para login
- `POST /api/auth/guard/login` → { guard_id, pin } → token
- `POST /api/auth/admin/login` → { username, password } → token

### Guard (token guardia)
- `POST /api/rounds/start` → { schedule_id } → round + checkpoints
- `GET /api/rounds/active` → Ronda activa con scans y checkpoints
- `POST /api/rounds/:id/scan` → { checkpoint_code, lat, lng }
- `POST /api/rounds/:id/gps` → { lat, lng } o { points: [...] }
- `POST /api/rounds/:id/end` → Finalizar ronda
- `GET /api/rounds/my-history` → Historial personal
- `POST /api/incidents` → Reportar novedad (multipart con foto)
- `POST /api/alerts/panic` → Alerta SOS
- `POST /api/shifts` → Entrega de turno

### Admin (token admin)
- `GET /api/dashboard` → Stats completas
- `GET /api/rounds` → Historial con filtros
- `GET /api/rounds/:id/detail` → Detalle con GPS trail
- `GET/POST/PUT /api/guards` → CRUD guardias
- `GET/POST/PUT/DELETE /api/checkpoints` → CRUD checkpoints
- `GET/POST/PUT /api/schedules` → CRUD programaciones
- `GET /api/incidents` → Todas las novedades
- `PUT /api/incidents/:id/review` → Marcar revisada
- `PUT /api/incidents/:id/resolve` → Marcar resuelta
- `GET /api/alerts` → Alertas sistema + pánico

## Servidor
- **SSH:** root@178.156.204.177
- **Path:** /opt/guardtour
- **Puerto:** 4500 (API)
- **PM2:** guardtour-api
- **DB Host:** 172.18.0.2 (contenedor Docker)
- **DB User:** odoo
- **DB Name:** guardtour_db
- **Nginx:** /guardtour/ → proxy a :4500

## Comandos
```bash
# Logs
pm2 logs guardtour-api

# Restart
pm2 restart guardtour-api

# DB access
psql -h 172.18.0.2 -U odoo -d guardtour_db

# DB reset
psql -h 172.18.0.2 -U odoo -d postgres -c "DROP DATABASE guardtour_db;"
psql -h 172.18.0.2 -U odoo -d postgres -c "CREATE DATABASE guardtour_db;"
psql -h 172.18.0.2 -U odoo -d guardtour_db -f /opt/guardtour/sql/schema.sql

# Test health
curl http://localhost:4500/api/health

# Generate QR codes
cd /opt/guardtour && node src/utils/generate-qr.js
```

## Notas
- Los PINs se hashean con bcrypt (10 rounds)
- JWT tiene dos secrets separados (admin vs guardia)
- gps_trail puede acumular muchos registros → considerar cleanup mensual
- Fotos en /uploads/ con nombres únicos (timestamp + random)
- CORS abierto (*) por ahora → restringir en producción
- El QR contiene JSON: { t: "gt", c: "CP001", id: "uuid" }
