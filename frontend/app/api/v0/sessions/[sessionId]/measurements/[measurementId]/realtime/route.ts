import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "../../../../../../auth/_auth";
import { getMeasurementForUser, updateMeasurement } from "../../../../../_store";

type Context = { params: Promise<{ sessionId: string; measurementId: string }> };

type RealtimeEnginePayload = {
  success: boolean;
  data?: {
    frame_status: string;
    quality_sqi: number;
    warnings: string[];
    progress: number;
    effective_fps?: number;
    quality_state?: "ACCEPTED" | "SUSPICIOUS" | "REJECTED";
    quality_reasons?: string[];
    result?: {
      vitals?: Array<{
        code: string;
        value: number | null;
        quality: number;
        status: string;
      }>;
    };
  };
};

function findVital(payload: RealtimeEnginePayload, code: string) {
  return payload.data?.result?.vitals?.find((vital) => vital.code === code && vital.status !== "INVALID");
}

export async function POST(request: Request, context: Context) {
  const { sessionId, measurementId } = await context.params;
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: { code: "UNAUTHENTICATED", message: "Vui lòng đăng nhập" } }, { status: 401 });
  }
  const measurement = await getMeasurementForUser(sessionId, measurementId, user.id);
  if (!measurement) {
    return NextResponse.json({ error: { code: "MEASUREMENT_NOT_FOUND", message: "Measurement was not found" } }, { status: 404 });
  }

  const body = await request.json().catch(() => null) as {
    image_base64?: unknown;
    timestamp?: unknown;
    frames?: Array<{ image_base64?: unknown; timestamp?: unknown }>;
  } | null;

  let forwardBody: Record<string, unknown>;
  if (body && Array.isArray(body.frames) && body.frames.length > 0) {
    const validFrames = body.frames
      .filter((item) => item && typeof item.image_base64 === "string")
      .slice(0, 15)
      .map((item) => ({
        image_base64: item.image_base64,
        timestamp: typeof item.timestamp === "number" ? item.timestamp : undefined,
      }));
    if (validFrames.length === 0) {
      return NextResponse.json({ error: { code: "INVALID_INPUT", message: "frames must contain valid image_base64 entries" } }, { status: 400 });
    }
    forwardBody = { frames: validFrames };
  } else if (body && typeof body.image_base64 === "string") {
    forwardBody = {
      image_base64: body.image_base64,
      timestamp: typeof body.timestamp === "number" ? body.timestamp : undefined,
    };
  } else {
    return NextResponse.json({ error: { code: "INVALID_INPUT", message: "image_base64 or frames is required" } }, { status: 400 });
  }

  const engineUrl = process.env.AIVITALS_ENGINE_URL ?? "http://127.0.0.1:8000";
  let engineResponse: Response;
  try {
    engineResponse = await fetch(`${engineUrl}/api/v1/realtime/${encodeURIComponent(measurementId)}/frames`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(forwardBody),
      signal: AbortSignal.timeout(10_000)
    });
  } catch {
    return NextResponse.json({ error: { code: "ENGINE_UNAVAILABLE", message: "Engine đo sinh hiệu tạm thời không phản hồi" } }, { status: 503 });
  }

  const payload = await engineResponse.json().catch(() => null) as (RealtimeEnginePayload & { message?: string; error?: string }) | null;
  if (!engineResponse.ok || !payload?.data) {
    const upstreamMessage = payload?.message || payload?.error || "Không thể xử lý frame camera";
    return NextResponse.json(
      { error: { code: "ENGINE_ERROR", message: upstreamMessage, upstream_status: engineResponse.status } },
      { status: engineResponse.status >= 500 ? 502 : engineResponse.status }
    );
  }

  const heartRate = findVital(payload, "heart_rate");
  const hrv = findVital(payload, "hrv_rmssd");
  const respiration = findVital(payload, "respiratory_rate");
  const quality = payload.data.result
    ? Math.round((payload.data.quality_sqi ?? 0) * 100)
    : null;
  const targetFullWindowSec = 30;
  let finalized = false;

  if (payload.data.result) {
    const hasHeartRate = heartRate?.value !== undefined && heartRate?.value !== null;
    if (!hasHeartRate) {
      return NextResponse.json({
        frame_status: "LOW_QUALITY",
        quality_sqi: payload.data.quality_sqi,
        warnings: payload.data.warnings,
        progress: payload.data.progress,
        result_ready: false,
        rejected: true
      });
    }
    const hasRespiration = respiration?.value !== undefined && respiration?.value !== null;
    const hasHrv = hrv?.value !== undefined && hrv?.value !== null;
    const shouldFinalize = (hasRespiration && hasHrv) || (payload.data.progress ?? 0) >= targetFullWindowSec;

    if (shouldFinalize) {
      await updateMeasurement(sessionId, measurementId, {
        status: "COMPLETED",
        state: "RESULT_READY",
        heart_rate: heartRate?.value ?? null,
        respiration_rate: respiration?.value ?? null,
        hrv_rmssd: hrv?.value ?? null,
        quality_score: quality
      });
      finalized = true;
    } else if (measurement.state !== "QUALITY_CHECK") {
      await updateMeasurement(sessionId, measurementId, { state: "QUALITY_CHECK" });
    }
  } else {
    const nextState = payload.data.frame_status === "FACE_LOST" ? "FACE_SEARCH" : "SIGNAL_ACQUIRING";
    if (measurement.state !== nextState) {
      await updateMeasurement(sessionId, measurementId, { state: nextState });
    }
  }

  return NextResponse.json({
    frame_status: payload.data.frame_status,
    quality_sqi: payload.data.quality_sqi,
    warnings: payload.data.warnings,
    progress: payload.data.progress,
    effective_fps: payload.data.effective_fps,
    result_ready: finalized,
    quality_state: payload.data.quality_state,
    quality_reasons: payload.data.quality_reasons,
    heart_rate: heartRate?.value ?? null,
    respiration_rate: respiration?.value ?? null,
    hrv_rmssd: hrv?.value ?? null,
  });
}
