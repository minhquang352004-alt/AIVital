import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "../../auth/_auth";
import {
  createHealthReport,
  getMeasurementByIdForUser,
  listHealthReports,
} from "../_store";

function buildVitalsResult(measurement: {
  id: string;
  session_id: string;
  heart_rate: number | null;
  respiration_rate: number | null;
  hrv_rmssd: number | null;
  quality_score: number | null;
  updated_at: string;
}) {
  const timestamp = measurement.updated_at;
  const start = new Date(new Date(timestamp).getTime() - 40_000).toISOString();
  const window = { start, end: timestamp, duration_seconds: 40 };
  const makeVital = (code: string, value: number | null, unit: string, algorithm: string) => ({
    code,
    value,
    unit,
    timestamp,
    window,
    quality: (measurement.quality_score ?? 0) / 100,
    confidence: (measurement.quality_score ?? 0) / 100,
    status: value === null ? "INVALID" : "OK",
    issues: [],
    algorithm: { name: algorithm, version: "1.0" },
    model: null,
  });
  return {
    schema_version: "1.0.0",
    result_id: measurement.id,
    session_id: measurement.session_id,
    engine_version: "0.1.0",
    created_at: timestamp,
    source: {
      rppg_method: "POS",
      rppg_method_version: "1.0",
      sampling_rate_hz: 30,
      signal_quality: (measurement.quality_score ?? 0) / 100,
      missing_ratio: 0,
    },
    window,
    status: "OK",
    vitals: [
      makeVital("heart_rate", measurement.heart_rate, "bpm", "hr_spectral_peak_fusion"),
      makeVital("hrv_rmssd", measurement.hrv_rmssd, "ms", "hrv_time_domain"),
      makeVital("respiratory_rate", measurement.respiration_rate, "brpm", "respiratory_spectral"),
    ],
    issues: [],
  };
}

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  return NextResponse.json({ reports: await listHealthReports(user.id) });
}

export async function POST(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  const body = await request.json().catch(() => ({})) as { measurement_id?: unknown };
  if (typeof body.measurement_id !== "string") {
    return NextResponse.json({ error: { code: "INVALID_INPUT", message: "measurement_id is required" } }, { status: 400 });
  }
  const measurement = await getMeasurementByIdForUser(body.measurement_id, user.id);
  if (!measurement || measurement.status !== "COMPLETED") {
    return NextResponse.json({ error: { code: "MEASUREMENT_NOT_READY", message: "Measurement was not found or is not completed" } }, { status: 404 });
  }
  const engineUrl = process.env.AIVITALS_ENGINE_URL ?? "http://127.0.0.1:8000";
  const result = buildVitalsResult(measurement);
  let explanationText = "Báo cáo sức khỏe được tạo từ các chỉ số đã được engine kiểm tra.";
  let aiModel: string | null = null;
  try {
    const response = await fetch(`${engineUrl}/api/v1/explanations`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "report", result }),
      signal: AbortSignal.timeout(30_000),
    });
    if (response.ok) {
      const payload = await response.json() as {
        data?: { text?: string; llm_model?: string | null };
      };
      explanationText = payload.data?.text || explanationText;
      aiModel = payload.data?.llm_model ?? null;
    } else if (response.status === 503) {
      return NextResponse.json({ error: { code: "AI_UNAVAILABLE", message: "Dịch vụ AI chưa được cấu hình" } }, { status: 503 });
    } else {
      return NextResponse.json({ error: { code: "AI_ERROR", message: "Không thể tạo báo cáo AI" } }, { status: 502 });
    }
  } catch {
    return NextResponse.json({ error: { code: "AI_TIMEOUT", message: "Dịch vụ AI không phản hồi" } }, { status: 504 });
  }
  const disclaimer = "Thông tin chỉ mang tính tham khảo cho mục đích wellness, không phải chẩn đoán y khoa và không thay thế chuyên gia y tế.";
  const report = await createHealthReport({
    userId: user.id,
    measurementId: measurement.id,
    title: `Báo cáo sức khỏe ${new Date(measurement.updated_at).toLocaleDateString("vi-VN")}`,
    summary: explanationText,
    reportJson: { result, explanation: explanationText, disclaimer },
    aiModel,
    disclaimer,
  });
  if (!report) {
    return NextResponse.json({ error: { code: "MEASUREMENT_NOT_READY", message: "Measurement was not found or is not completed" } }, { status: 404 });
  }
  return NextResponse.json({ report }, { status: 201 });
}
