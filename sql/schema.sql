-- =============================================
-- GUARDTOUR - Database Schema
-- Server: 178.156.204.177
-- DB Host: 172.18.0.2 (Docker container)
-- Owner: odoo
-- =============================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- TABLAS

CREATE TABLE IF NOT EXISTS admins (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(100) NOT NULL,
    username VARCHAR(50) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(20) DEFAULT 'supervisor' CHECK (role IN ('admin', 'supervisor')),
    active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS guards (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(100) NOT NULL,
    cedula VARCHAR(20) UNIQUE,
    pin VARCHAR(255) NOT NULL,
    turno VARCHAR(50) NOT NULL,
    avatar VARCHAR(5),
    color VARCHAR(10) DEFAULT '#3472b8',
    phone VARCHAR(20),
    active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS checkpoints (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code VARCHAR(20) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    zone VARCHAR(50) NOT NULL CHECK (zone IN ('Perímetro', 'Interior', 'Exterior')),
    icon VARCHAR(10) DEFAULT '📍',
    latitude DECIMAL(10, 7),
    longitude DECIMAL(10, 7),
    sort_order INTEGER DEFAULT 0,
    active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS schedules (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(100) NOT NULL,
    frequency VARCHAR(50),
    max_minutes INTEGER DEFAULT 60,
    start_time VARCHAR(10),
    end_time VARCHAR(10),
    active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS schedule_checkpoints (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    schedule_id UUID NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    checkpoint_id UUID NOT NULL REFERENCES checkpoints(id) ON DELETE CASCADE,
    sort_order INTEGER DEFAULT 0,
    UNIQUE(schedule_id, checkpoint_id)
);

CREATE TABLE IF NOT EXISTS rounds (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    guard_id UUID NOT NULL REFERENCES guards(id),
    schedule_id UUID NOT NULL REFERENCES schedules(id),
    status VARCHAR(20) DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'incomplete', 'missed')),
    started_at TIMESTAMPTZ DEFAULT NOW(),
    ended_at TIMESTAMPTZ,
    total_checkpoints INTEGER NOT NULL,
    scanned_checkpoints INTEGER DEFAULT 0,
    duration_minutes INTEGER,
    notes TEXT,
    synced BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS scans (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    round_id UUID NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
    checkpoint_id UUID NOT NULL REFERENCES checkpoints(id),
    scanned_at TIMESTAMPTZ DEFAULT NOW(),
    latitude DECIMAL(10, 7),
    longitude DECIMAL(10, 7),
    synced BOOLEAN DEFAULT true,
    UNIQUE(round_id, checkpoint_id)
);

CREATE TABLE IF NOT EXISTS gps_trail (
    id BIGSERIAL PRIMARY KEY,
    round_id UUID NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
    latitude DECIMAL(10, 7) NOT NULL,
    longitude DECIMAL(10, 7) NOT NULL,
    accuracy DECIMAL(6, 2),
    recorded_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS incidents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    guard_id UUID NOT NULL REFERENCES guards(id),
    checkpoint_id UUID REFERENCES checkpoints(id),
    round_id UUID REFERENCES rounds(id),
    title VARCHAR(200) NOT NULL,
    description TEXT,
    urgency VARCHAR(20) DEFAULT 'medium' CHECK (urgency IN ('low', 'medium', 'high', 'critical')),
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'resolved')),
    photo_url VARCHAR(500),
    latitude DECIMAL(10, 7),
    longitude DECIMAL(10, 7),
    reviewed_by UUID REFERENCES admins(id),
    reviewed_at TIMESTAMPTZ,
    resolved_by UUID REFERENCES admins(id),
    resolved_at TIMESTAMPTZ,
    resolution_notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shift_handovers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    outgoing_guard_id UUID NOT NULL REFERENCES guards(id),
    incoming_guard_id UUID NOT NULL REFERENCES guards(id),
    shift_date TIMESTAMPTZ DEFAULT NOW(),
    notes TEXT,
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed')),
    confirmed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS panic_alerts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    guard_id UUID NOT NULL REFERENCES guards(id),
    latitude DECIMAL(10, 7),
    longitude DECIMAL(10, 7),
    message TEXT,
    acknowledged BOOLEAN DEFAULT false,
    acknowledged_by UUID REFERENCES admins(id),
    acknowledged_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS system_alerts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    type VARCHAR(30) NOT NULL CHECK (type IN ('missed_round', 'late_round', 'incomplete_round', 'offline_guard', 'panic')),
    guard_id UUID REFERENCES guards(id),
    round_id UUID REFERENCES rounds(id),
    message TEXT NOT NULL,
    resolved BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS round_assignments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    schedule_id UUID NOT NULL REFERENCES schedules(id),
    guard_id UUID NOT NULL REFERENCES guards(id),
    assigned_date DATE NOT NULL,
    assigned_by UUID REFERENCES admins(id),
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'missed')),
    is_holiday BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ÍNDICES

CREATE INDEX IF NOT EXISTS idx_gps_trail_round ON gps_trail(round_id);
CREATE INDEX IF NOT EXISTS idx_gps_trail_time ON gps_trail(recorded_at);
CREATE INDEX IF NOT EXISTS idx_rounds_guard ON rounds(guard_id);
CREATE INDEX IF NOT EXISTS idx_rounds_status ON rounds(status);
CREATE INDEX IF NOT EXISTS idx_rounds_started ON rounds(started_at DESC);
CREATE INDEX IF NOT EXISTS idx_rounds_guard_date ON rounds(guard_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_scans_round ON scans(round_id);
CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status);
CREATE INDEX IF NOT EXISTS idx_incidents_guard ON incidents(guard_id);
CREATE INDEX IF NOT EXISTS idx_incidents_created ON incidents(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_panic_alerts_created ON panic_alerts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_system_alerts_resolved ON system_alerts(resolved, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_shift_handovers_date ON shift_handovers(shift_date DESC);
CREATE INDEX IF NOT EXISTS idx_assignments_date ON round_assignments(assigned_date);
CREATE INDEX IF NOT EXISTS idx_assignments_guard ON round_assignments(guard_id, assigned_date);
CREATE INDEX IF NOT EXISTS idx_assignments_schedule ON round_assignments(schedule_id);

-- DATOS INICIALES

INSERT INTO admins (name, username, password_hash, role) VALUES
('María SARP', 'admin', crypt('admin1234', gen_salt('bf')), 'admin'),
('Supervisor Jefe', 'super', crypt('super1234', gen_salt('bf')), 'supervisor')
ON CONFLICT (username) DO NOTHING;

INSERT INTO guards (name, cedula, pin, turno, avatar, color) VALUES
('Reinaldo Román', 'V-18.456.789', crypt('1234', gen_salt('bf')), 'Diurno 06-14', 'RR', '#3472b8'),
('Víctor Castillo', 'V-20.123.456', crypt('5678', gen_salt('bf')), 'Diurno 06-14', 'VC', '#7c5cbf'),
('Eduin Muñoz', 'V-19.789.012', crypt('9012', gen_salt('bf')), 'Nocturno 22-06', 'EM', '#c0392b'),
('Luis García', 'V-21.345.678', crypt('3456', gen_salt('bf')), 'Vespertino 14-22', 'LG', '#e67e22'),
('Andrés Torres', 'V-22.567.890', crypt('7890', gen_salt('bf')), 'Vespertino 14-22', 'AT', '#2d8a56')
ON CONFLICT (cedula) DO NOTHING;

INSERT INTO checkpoints (code, name, zone, icon, latitude, longitude, sort_order) VALUES
('CP001', 'Entrada Principal', 'Perímetro', '🚪', 10.2364, -67.9593, 1),
('CP002', 'Almacén Central', 'Interior', '📦', 10.2367, -67.9590, 2),
('CP003', 'Oficinas Admin', 'Interior', '🏢', 10.2370, -67.9588, 3),
('CP004', 'Patio de Carga', 'Exterior', '🚛', 10.2372, -67.9595, 4),
('CP005', 'Estacionamiento', 'Exterior', '🅿️', 10.2360, -67.9598, 5),
('CP006', 'Cuarto Máquinas', 'Interior', '⚙️', 10.2365, -67.9585, 6),
('CP007', 'Puerta Trasera', 'Perímetro', '🔒', 10.2358, -67.9590, 7),
('CP008', 'Caseta Vigilancia', 'Perímetro', '🛡️', 10.2362, -67.9596, 8)
ON CONFLICT (code) DO NOTHING;

INSERT INTO schedules (name, frequency, max_minutes, start_time, end_time) VALUES
('Ronda Nocturna 1', 'Lunes a Viernes', 60, '20:00', '21:00'),
('Ronda Nocturna 2', 'Lunes a Viernes', 15, '00:00', '00:15'),
('Ronda Nocturna 3', 'Lunes a Viernes', 15, '02:00', '02:15'),
('Ronda Nocturna 4', 'Lunes a Viernes', 60, '04:00', '05:00'),
('Ronda Sábado', 'Sábado', 45, '15:45', '16:30'),
('Ronda Domingo 1', 'Domingo/Feriado', 60, '07:30', '08:30'),
('Ronda Domingo 2', 'Domingo/Feriado', 60, '11:00', '12:00'),
('Ronda Domingo 3', 'Domingo/Feriado', 60, '16:00', '17:00');

-- Assign all checkpoints to every schedule
INSERT INTO schedule_checkpoints (schedule_id, checkpoint_id, sort_order)
SELECT s.id, c.id, c.sort_order
FROM schedules s, checkpoints c
WHERE s.active = true AND c.active = true
ON CONFLICT (schedule_id, checkpoint_id) DO NOTHING;
