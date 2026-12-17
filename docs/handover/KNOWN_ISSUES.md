# Known Issues & Handover Notes

- `tests/test_week8_device_matrix_qa.py` requires `aivitals_engine/samples/vid.avi`, which is excluded from Git due to file size.
- `scripts/data_qc/test_clbp_pilot.py` requires external dataset JSON fixtures not committed to Git.
- Camera measurement and MediaPipe face-lock behavior require testing on a physical device/browser with camera access.
- OpenAI report/chat endpoints require a valid server-side `OPENAI_API_KEY` (without it, endpoints safely return HTTP 503).
- Database migrations (`db/001`–`004`) are idempotent SQL scripts; a formal migration tracking table/ledger (e.g. Flyway/Prisma) is not yet used.
- Supplied `nginx.conf` is HTTP-only for local/staging deployment; HTTPS/TLS certificates must be configured for production exposure.
