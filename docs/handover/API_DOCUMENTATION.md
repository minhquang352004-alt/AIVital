# AIVitals API Documentation

## Engine API

Base prefix: `/api/v1`

- `GET /api/v1/health`
- `GET /api/v1/contracts/vital-result-schema`
- `GET /api/v1/contracts/health-assessment-schema`
- `GET /api/v1/contracts/blood-pressure-schema`
- `GET /api/v1/contracts/measurement-states`
- `POST /api/v1/vitals/compute`
- `DELETE /api/v1/vitals/sessions/{session_id}`
- `POST /api/v1/validation/check`
- `POST /api/v1/health-assessments`
- `POST /api/v1/explanations`
- `POST /api/v1/realtime/{session_id}/frames`
- `GET /api/v1/models`
- `GET /api/v1/models/{name}/{version}/verify`
- `GET /api/v1/benchmark/deep-model-plan`

## Frontend API

Base prefix: `/api/v0`

- `POST /api/v0/sessions`
- `POST /api/v0/sessions/{session_id}/measurements`
- `GET/PATCH /api/v0/sessions/{session_id}/measurements/{measurement_id}`
- `POST /api/v0/sessions/{session_id}/measurements/{measurement_id}/stop`
- `POST /api/v0/sessions/{session_id}/measurements/{measurement_id}/realtime`
- `GET /api/v0/sessions/{session_id}/measurements/{measurement_id}/result`
- `GET /api/v0/history?page=1&page_size=20&from=&to=`
- `GET/POST /api/v0/reports`
- `GET /api/v0/reports/{report_id}`
- `POST /api/v0/chat`

Authentication endpoints:

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/me`

## Realtime frame request

```json
{
  "image_base64": "data:image/jpeg;base64,...",
  "timestamp": 12.5
}
```

The engine returns frame status, signal quality, warnings, progress, and an
optional validated result.

## Error handling

Frontend routes return JSON errors with `code` and `message`. Engine routes use
the structured `success`, `error`, `message`, and optional `details` envelope.

AI and engine failures use `503`, `502`, or `504` rather than fabricated
measurement values.
