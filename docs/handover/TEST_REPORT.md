# Test Report

## Executed verification

| Check | Result |
|---|---|
| Engine full test suite (`pytest tests --ignore=tests/test_week8_device_matrix_qa.py`) | **494 passed, 4 skipped, 0 failed** |
| Engine API smoke check (`/api/v1/health`, `/api/v1/realtime/{session_id}/frames`, `DELETE /api/v1/vitals/sessions/{session_id}`) | **Passed** |
| Frontend TypeScript type-check (`npm run typecheck`) | **Passed** |
| Frontend production build (`npm run build`) | **Passed (14/14 routes)** |
| Docker Compose configuration validation (`docker compose config`) | **Passed** |
| PostgreSQL migrations 001–004 schema & constraint review | **Verified** |

## Blocked / Manual verification

- Full 720p/VGA/QVGA/60fps device matrix (`tests/test_week8_device_matrix_qa.py`) requires `aivitals_engine/samples/vid.avi` (excluded from Git due to file size).
- Dataset QC pilot tests (`scripts/data_qc/`) require external dataset fixture files not stored in Git.
- Real camera and MediaPipe face-lock behavior on physical browser/device.
- OpenAI chat/report flow with a live `OPENAI_API_KEY`.
- Full `docker compose up --build` end-to-end runtime smoke test & HTTPS certificate provisioning in target environment.
