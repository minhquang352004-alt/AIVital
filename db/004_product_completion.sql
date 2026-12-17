-- AIVitals product completion migration
-- PostgreSQL 15+

CREATE TABLE IF NOT EXISTS ground_truth (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    measurement_id UUID REFERENCES measurements(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    heart_rate_bpm NUMERIC(6,2),
    systolic_bp NUMERIC(6,2),
    diastolic_bp NUMERIC(6,2),
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bp_measurements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    measurement_id UUID REFERENCES measurements(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    systolic NUMERIC(6,2) NOT NULL CHECK (systolic > 0),
    diastolic NUMERIC(6,2) NOT NULL CHECK (diastolic > 0),
    cuff_status TEXT,
    measured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS health_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    measurement_id UUID NOT NULL REFERENCES measurements(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    report_json JSONB NOT NULL,
    ai_model TEXT,
    disclaimer TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    measurement_id UUID REFERENCES measurements(id) ON DELETE SET NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
    content TEXT NOT NULL,
    model TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS datasets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    description TEXT,
    license TEXT,
    format TEXT NOT NULL DEFAULT 'jsonl',
    status TEXT NOT NULL DEFAULT 'DRAFT',
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS dataset_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dataset_id UUID NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
    measurement_id UUID REFERENCES measurements(id) ON DELETE SET NULL,
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_health_report_measurement
    ON health_reports(measurement_id);
CREATE INDEX IF NOT EXISTS idx_health_reports_user_created
    ON health_reports(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_conversations_measurement_created
    ON ai_conversations(measurement_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ground_truth_measurement
    ON ground_truth(measurement_id);
CREATE INDEX IF NOT EXISTS idx_bp_measurements_measurement
    ON bp_measurements(measurement_id);
CREATE INDEX IF NOT EXISTS idx_dataset_records_dataset
    ON dataset_records(dataset_id, created_at DESC);
