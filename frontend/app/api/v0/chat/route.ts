import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "../../auth/_auth";
import { addAiConversation, getMeasurementByIdForUser } from "../_store";

export async function POST(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  const body = await request.json().catch(() => ({})) as {
    measurement_id?: unknown;
    question?: unknown;
  };
  if (typeof body.measurement_id !== "string" || typeof body.question !== "string") {
    return NextResponse.json({ error: { code: "INVALID_INPUT", message: "measurement_id and question are required" } }, { status: 400 });
  }
  const question = body.question.trim();
  if (!question || question.length > 500) {
    return NextResponse.json({ error: { code: "INVALID_INPUT", message: "Question must contain 1 to 500 characters" } }, { status: 400 });
  }
  const measurement = await getMeasurementByIdForUser(body.measurement_id, user.id);
  if (!measurement || measurement.status !== "COMPLETED") {
    return NextResponse.json({ error: { code: "MEASUREMENT_NOT_READY", message: "Measurement was not found or is not completed" } }, { status: 404 });
  }

  const timestamp = measurement.updated_at;
  const start = new Date(new Date(timestamp).getTime() - 40_000).toISOString();
  const window = { start, end: timestamp, duration_seconds: 40 };
  const makeVital = (code: string, value: number | null, unit: string) => ({
    code, value, unit, timestamp, window,
    quality: (measurement.quality_score ?? 0) / 100,
    confidence: (measurement.quality_score ?? 0) / 100,
    status: value === null ? "INVALID" : "OK",
    issues: [],
    algorithm: { name: "engine_validated_vital", version: "1.0" },
    model: null,
  });
  const result = {
    schema_version: "1.0.0",
    result_id: measurement.id,
    session_id: measurement.session_id,
    engine_version: "0.1.0",
    created_at: timestamp,
    source: { rppg_method: "POS", rppg_method_version: "1.0", sampling_rate_hz: 30, signal_quality: (measurement.quality_score ?? 0) / 100, missing_ratio: 0 },
    window,
    status: "OK",
    vitals: [
      makeVital("heart_rate", measurement.heart_rate, "bpm"),
      makeVital("hrv_rmssd", measurement.hrv_rmssd, "ms"),
      makeVital("respiratory_rate", measurement.respiration_rate, "brpm"),
    ],
    issues: [],
  };

  await addAiConversation({ userId: user.id, measurementId: measurement.id, role: "user", content: question, model: null });
  const engineUrl = process.env.AIVITALS_ENGINE_URL ?? "http://127.0.0.1:8000";
  try {
    const response = await fetch(`${engineUrl}/api/v1/explanations`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "question", result, question }),
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 503) {
      return NextResponse.json({ error: { code: "AI_UNAVAILABLE", message: "Dịch vụ AI chưa được cấu hình" } }, { status: 503 });
    }
    if (!response.ok) {
      return NextResponse.json({ error: { code: "AI_ERROR", message: "Không thể tạo phản hồi AI" } }, { status: 502 });
    }
    const payload = await response.json() as { data?: { text?: string; llm_model?: string | null } };
    const answer = payload.data?.text || "Không thể tạo phản hồi an toàn từ kết quả hiện tại.";
    await addAiConversation({ userId: user.id, measurementId: measurement.id, role: "assistant", content: answer, model: payload.data?.llm_model ?? null });
    return NextResponse.json({
      answer,
      model: payload.data?.llm_model ?? null,
      disclaimer: "Thông tin chỉ mang tính tham khảo cho mục đích wellness, không phải chẩn đoán y khoa.",
    });
  } catch {
    return NextResponse.json({ error: { code: "AI_TIMEOUT", message: "Dịch vụ AI không phản hồi" } }, { status: 504 });
  }
}
