"use client";

import { FaceDetector, FilesetResolver } from "@mediapipe/tasks-vision";
import { useCallback, useEffect, useRef, useState } from "react";

type Screen = "consent" | "measurement" | "result" | "history" | "reports";
type MeasurementState =
  | "IDLE"
  | "CAMERA_PERMISSION"
  | "CAMERA_READY"
  | "FACE_SEARCH"
  | "FACE_LOCKED"
  | "SIGNAL_ACQUIRING"
  | "QUALITY_CHECK"
  | "COMPUTING"
  | "RESULT_READY";
type PermissionState = "unknown" | "requesting" | "granted" | "denied" | "error";
type DetectionBox = { x: number; y: number; width: number; height: number };
type LiveMetrics = { heartRate: number; respirationRate: number; hrvRmssd: number; qualityScore: number };
type HistoryItem = {
  id: string;
  session_id: string;
  status: string;
  state: string;
  heart_rate: number | null;
  respiration_rate: number | null;
  hrv_rmssd: number | null;
  quality_score: number | null;
  updated_at: string;
};
type AuthUser = { id: string; email: string; display_name: string | null };

const stateLabels: Record<MeasurementState, { label: string; detail: string }> = {
  IDLE: { label: "Sẵn sàng", detail: "Bắt đầu một phiên đo mới" },
  CAMERA_PERMISSION: { label: "Đang xin quyền camera", detail: "Vui lòng chọn Allow để tiếp tục" },
  CAMERA_READY: { label: "Camera đã sẵn sàng", detail: "Đang kiểm tra khung hình" },
  FACE_SEARCH: { label: "Đang tìm khuôn mặt", detail: "Đưa khuôn mặt vào giữa khung" },
  FACE_LOCKED: { label: "Đã nhận diện khuôn mặt", detail: "Giữ nguyên tư thế và nhìn vào camera" },
  SIGNAL_ACQUIRING: { label: "Đang thu tín hiệu", detail: "Giữ yên trong vài giây" },
  QUALITY_CHECK: { label: "Đang kiểm tra chất lượng", detail: "Đánh giá ánh sáng và độ ổn định" },
  COMPUTING: { label: "Đang tính toán sinh hiệu", detail: "Đang hoàn tất phiên đo" },
  RESULT_READY: { label: "Đã có kết quả", detail: "Kết quả đã sẵn sàng để xem" }
};

const flow: MeasurementState[] = [
  "CAMERA_READY",
  "FACE_SEARCH",
  "FACE_LOCKED",
  "SIGNAL_ACQUIRING",
  "QUALITY_CHECK",
  "COMPUTING",
  "RESULT_READY"
];

const MEASUREMENT_DURATION_SEC = 30;

const qualityReasonLabels: Record<string, string> = {
  TOO_DARK: "Thiếu ánh sáng",
  TOO_BRIGHT: "Ánh sáng quá chói",
  LIGHT_UNSTABLE: "Ánh sáng không ổn định",
  MOTION_HIGH: "Khuôn mặt đang di chuyển",
  HIGH_MOTION: "Khuôn mặt đang di chuyển",
  FACE_TOO_SMALL: "Đưa mặt gần camera hơn",
  FACE_NOT_FOUND: "Không thấy khuôn mặt",
  LOW_FPS: "FPS camera thấp",
  LOW_SNR: "Tín hiệu nhiễu (SNR thấp)",
  NOT_PERIODIC: "Sóng mạch chưa ổn định",
  ROI_DISAGREE: "Tín hiệu trán/má chưa đồng đều",
  HIGH_ARTIFACT: "Nhiễu chuyển động/ánh sáng",
  WINDOW_TOO_SHORT: "Đang tích lũy tín hiệu"
};

function formatQualityHints(reasons?: string[], warnings?: string[]): string {
  const combined = [...(reasons ?? []), ...(warnings ?? [])].filter((code) => code !== "WINDOW_TOO_SHORT");
  const unique = Array.from(new Set(combined));
  return unique
    .slice(0, 2)
    .map((code) => qualityReasonLabels[code] ?? code)
    .join(", ");
}

export default function HomePage() {
  const [screen, setScreen] = useState<Screen>("consent");
  const [measurementState, setMeasurementState] = useState<MeasurementState>("IDLE");
  const [permission, setPermission] = useState<PermissionState>("unknown");
  const [errorMessage, setErrorMessage] = useState("");
  const [detectorError, setDetectorError] = useState("");
  const [detectionBox, setDetectionBox] = useState<DetectionBox | null>(null);
  const [hasResult, setHasResult] = useState(false);
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [reportText, setReportText] = useState("");
  const [chatAnswer, setChatAnswer] = useState("");
  const [chatQuestion, setChatQuestion] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [frameStatus, setFrameStatus] = useState("");
  const [remainingSeconds, setRemainingSeconds] = useState<number>(MEASUREMENT_DURATION_SEC);
  const [measurementTimedOut, setMeasurementTimedOut] = useState(false);
  const measurementTimeoutRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const lastQualityHintRef = useRef("");
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [liveMetrics, setLiveMetrics] = useState<LiveMetrics>({ heartRate: 0, respirationRate: 0, hrvRmssd: 0, qualityScore: 0 });
  const liveMetricsRef = useRef<LiveMetrics>({ heartRate: 0, respirationRate: 0, hrvRmssd: 0, qualityScore: 0 });
  const liveSqiSamplesRef = useRef<number[]>([]);
  const sessionIdRef = useRef<string | null>(null);
  const measurementIdRef = useRef<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectorRef = useRef<FaceDetector | null>(null);
  const detectionFrameRef = useRef<number | null>(null);
  const metricsTimerRef = useRef<number | null>(null);
  const pipelineActiveRef = useRef(false);
  const faceHitsRef = useRef(0);

  const loadAuthenticatedUser = useCallback(async () => {
    try {
      const response = await fetch("/api/auth/me", { credentials: "include" });
      if (!response.ok) {
        setAuthUser(null);
        return;
      }
      const payload = (await response.json()) as { user?: AuthUser };
      setAuthUser(payload.user ?? null);
    } catch {
      setAuthUser(null);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    setAuthUser(null);
    setScreen("consent");
  }, []);

  useEffect(() => {
    void loadAuthenticatedUser();
  }, [loadAuthenticatedUser]);

  const stopCamera = useCallback(() => {
    pipelineActiveRef.current = false;
    if (detectionFrameRef.current !== null) {
      window.cancelAnimationFrame(detectionFrameRef.current);
      detectionFrameRef.current = null;
    }
    if (metricsTimerRef.current !== null) {
      window.clearInterval(metricsTimerRef.current);
      metricsTimerRef.current = null;
    }
    if (measurementTimeoutRef.current !== null) {
      window.clearTimeout(measurementTimeoutRef.current);
      measurementTimeoutRef.current = null;
    }
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    detectorRef.current?.close();
    detectorRef.current = null;
    faceHitsRef.current = 0;
    setDetectionBox(null);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const startPipeline = useCallback(() => {
    pipelineActiveRef.current = false;
    if (metricsTimerRef.current !== null) {
      window.clearInterval(metricsTimerRef.current);
      metricsTimerRef.current = null;
    }
    if (measurementTimeoutRef.current !== null) {
      window.clearTimeout(measurementTimeoutRef.current);
      measurementTimeoutRef.current = null;
    }
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    pipelineActiveRef.current = true;
    lastQualityHintRef.current = "";
    setMeasurementTimedOut(false);
    setRemainingSeconds(MEASUREMENT_DURATION_SEC);
    setErrorMessage("");
    setMeasurementState("SIGNAL_ACQUIRING");
    setFrameStatus(`Đang thu tín hiệu (còn ${MEASUREMENT_DURATION_SEC} giây)`);
    liveSqiSamplesRef.current = [];

    const startedWallMs = Date.now();
    countdownTimerRef.current = window.setInterval(() => {
      const elapsedSec = Math.floor((Date.now() - startedWallMs) / 1000);
      const left = Math.max(0, MEASUREMENT_DURATION_SEC - elapsedSec);
      setRemainingSeconds(left);
    }, 500);

    measurementTimeoutRef.current = window.setTimeout(() => {
      pipelineActiveRef.current = false;
      if (metricsTimerRef.current !== null) {
        window.clearInterval(metricsTimerRef.current);
        metricsTimerRef.current = null;
      }
      if (countdownTimerRef.current !== null) {
        window.clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
      setRemainingSeconds(0);

      const best = liveMetricsRef.current;
      const sid = sessionIdRef.current;
      const mid = measurementIdRef.current;
      if (best.heartRate > 0 && sid && mid) {
        void fetch(`/api/v0/sessions/${sid}/measurements/${mid}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            status: "COMPLETED",
            state: "RESULT_READY",
            heart_rate: best.heartRate,
            respiration_rate: best.respirationRate > 0 ? best.respirationRate : null,
            hrv_rmssd: best.hrvRmssd > 0 ? best.hrvRmssd : null,
            quality_score: best.qualityScore
          })
        }).finally(() => {
          setHasResult(true);
          setMeasurementState("RESULT_READY");
        });
        return;
      }

      setMeasurementTimedOut(true);
      setMeasurementState("IDLE");
      const reasonSuffix = lastQualityHintRef.current
        ? ` (${lastQualityHintRef.current})`
        : "";
      setErrorMessage(
        `Đã hết ${MEASUREMENT_DURATION_SEC} giây nhưng tín hiệu chưa đạt chuẩn${reasonSuffix}. Hãy tăng ánh sáng, giữ yên mặt rồi nhấn Đo lại.`
      );
    }, MEASUREMENT_DURATION_SEC * 1000);

    const canvas = document.createElement("canvas");
    const captureIntervalMs = 40; // 25 FPS đều đặn
    const batchSize = 5; // 5 frame / 1 HTTP request (~5 req/s)
    const maxQueuedFrames = 15;
    const frameQueue: Array<{ image_base64: string; timestamp: number }> = [];
    let flushing = false;

    const flushBatch = async () => {
      if (flushing || !pipelineActiveRef.current || frameQueue.length === 0) return;
      const sessionId = sessionIdRef.current;
      const measurementId = measurementIdRef.current;
      if (!sessionId || !measurementId) return;

      flushing = true;
      const batch = frameQueue.splice(0, maxQueuedFrames);
      try {
        const response = await fetch(`/api/v0/sessions/${sessionId}/measurements/${measurementId}/realtime`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ frames: batch })
        });
        if (!pipelineActiveRef.current) return;
        const payload = await response.json().catch(() => null) as {
          error?: { message?: string };
          frame_status?: string;
          quality_sqi?: number;
          warnings?: string[];
          result_ready?: boolean;
          progress?: number;
          effective_fps?: number;
          rejected?: boolean;
          heart_rate?: number | null;
          respiration_rate?: number | null;
          hrv_rmssd?: number | null;
          quality_state?: "ACCEPTED" | "SUSPICIOUS" | "REJECTED";
          quality_reasons?: string[];
        } | null;
        if (!response.ok || !payload) {
          throw new Error(payload?.error?.message || "Engine không xử lý được frame");
        }
        setErrorMessage("");
        const hints = formatQualityHints(payload.quality_reasons, payload.warnings);
        if (hints) lastQualityHintRef.current = hints;
        const fpsTag = payload.effective_fps ? ` · ${Math.round(payload.effective_fps)} FPS` : "";
        setFrameStatus(
          payload.frame_status === "FACE_LOST"
            ? "Không nhận diện được khuôn mặt — đưa mặt vào giữa khung"
            : hints
              ? `${hints} (${Math.min(MEASUREMENT_DURATION_SEC, Math.round(payload.progress ?? 0))}/${MEASUREMENT_DURATION_SEC}s${fpsTag})`
              : payload.progress
                ? `Đang tích lũy tín hiệu (${Math.min(MEASUREMENT_DURATION_SEC, Math.round(payload.progress))}/${MEASUREMENT_DURATION_SEC} giây${fpsTag})`
                : "Đang thu tín hiệu"
        );
        if (payload.quality_sqi !== undefined) {
          liveSqiSamplesRef.current = [
            ...liveSqiSamplesRef.current.slice(-4),
            payload.quality_sqi
          ];
          const smoothedSqi = liveSqiSamplesRef.current.reduce((sum, value) => sum + value, 0)
            / liveSqiSamplesRef.current.length;
          setLiveMetrics((current) => {
            const next = { ...current, qualityScore: Math.round(smoothedSqi * 100) };
            liveMetricsRef.current = next;
            return next;
          });
        }
        if (payload.heart_rate !== null && payload.heart_rate !== undefined) {
          const next = {
            heartRate: payload.heart_rate,
            respirationRate: payload.respiration_rate ?? liveMetricsRef.current.respirationRate,
            hrvRmssd: payload.hrv_rmssd ?? liveMetricsRef.current.hrvRmssd,
            qualityScore: payload.quality_sqi !== undefined
              ? Math.round(payload.quality_sqi * 100)
              : liveMetricsRef.current.qualityScore
          };
          liveMetricsRef.current = next;
          setLiveMetrics(next);
        }
        if (payload.result_ready) {
          pipelineActiveRef.current = false;
          setMeasurementState("COMPUTING");
          const next = {
            heartRate: payload.heart_rate ?? 0,
            respirationRate: payload.respiration_rate ?? 0,
            hrvRmssd: payload.hrv_rmssd ?? 0,
            qualityScore: payload.quality_sqi !== undefined
              ? Math.round(payload.quality_sqi * 100)
              : liveMetricsRef.current.qualityScore
          };
          liveMetricsRef.current = next;
          setLiveMetrics(next);
          if (metricsTimerRef.current !== null) {
            window.clearInterval(metricsTimerRef.current);
            metricsTimerRef.current = null;
          }
          if (measurementTimeoutRef.current !== null) {
            window.clearTimeout(measurementTimeoutRef.current);
            measurementTimeoutRef.current = null;
          }
          if (countdownTimerRef.current !== null) {
            window.clearInterval(countdownTimerRef.current);
            countdownTimerRef.current = null;
          }
          setRemainingSeconds(0);
          setHasResult(true);
          setMeasurementState("RESULT_READY");
          return;
        }
      } catch (error) {
        if (!pipelineActiveRef.current) return;
        setErrorMessage(
          error instanceof Error && error.message
            ? error.message
            : "Không thể kết nối engine đo sinh hiệu. Hãy kiểm tra dịch vụ và thử lại."
        );
      } finally {
        flushing = false;
        if (pipelineActiveRef.current && frameQueue.length >= batchSize) {
          void flushBatch();
        }
      }
    };

    metricsTimerRef.current = window.setInterval(() => {
      if (!pipelineActiveRef.current) return;
      const video = videoRef.current;
      if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
      const targetWidth = 480;
      const targetHeight = Math.max(1, Math.round(targetWidth * video.videoHeight / video.videoWidth));
      if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
        canvas.width = targetWidth;
        canvas.height = targetHeight;
      }
      const context = canvas.getContext("2d");
      if (!context) return;
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      if (frameQueue.length >= maxQueuedFrames) {
        frameQueue.shift();
      }
      frameQueue.push({
        image_base64: canvas.toDataURL("image/jpeg", 0.85),
        timestamp: performance.now() / 1000
      });
      if (frameQueue.length >= batchSize && !flushing) {
        void flushBatch();
      }
    }, captureIntervalMs);
  }, []);

  useEffect(() => {
    if (screen !== "measurement" || measurementState !== "FACE_SEARCH") return;
    let cancelled = false;

    const detectFace = async () => {
      const video = videoRef.current;
      if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
        detectionFrameRef.current = window.requestAnimationFrame(() => void detectFace());
        return;
      }

      try {
        if (!detectorRef.current) {
          const vision = await FilesetResolver.forVisionTasks(
            "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/wasm"
          );
          detectorRef.current = await FaceDetector.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath:
                "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
              delegate: "GPU"
            },
            runningMode: "VIDEO",
            minDetectionConfidence: 0.5
          });
        }
        if (cancelled) return;

        const faces = detectorRef.current.detectForVideo(video, performance.now()).detections;
        const face = faces[0]?.boundingBox;
        if (face) {
          const { originX: xMin, originY: yMin, width, height } = face;
          setDetectionBox({ x: xMin, y: yMin, width, height });
          const centerX = xMin + width / 2;
          const centerY = yMin + height / 2;
          const centered = centerX > video.videoWidth * 0.28 && centerX < video.videoWidth * 0.72;
          const largeEnough = width > video.videoWidth * 0.18 && height > video.videoHeight * 0.25;
          const insideGuide = centerY > video.videoHeight * 0.25 && centerY < video.videoHeight * 0.78;
          faceHitsRef.current = centered && largeEnough && insideGuide ? faceHitsRef.current + 1 : 0;
          if (faceHitsRef.current >= 5) {
            setMeasurementState("FACE_LOCKED");
            startPipeline();
            return;
          }
        } else {
          faceHitsRef.current = 0;
          setDetectionBox(null);
        }
        detectionFrameRef.current = window.requestAnimationFrame(() => void detectFace());
      } catch {
        if (!cancelled) {
          setDetectorError("Không thể khởi tạo nhận diện khuôn mặt. Hãy tải lại trang và thử lại.");
          setMeasurementState("IDLE");
        }
      }
    };

    setDetectorError("");
    void detectFace();
    return () => {
      cancelled = true;
      if (detectionFrameRef.current !== null) {
        window.cancelAnimationFrame(detectionFrameRef.current);
        detectionFrameRef.current = null;
      }
      detectorRef.current?.close();
      detectorRef.current = null;
      faceHitsRef.current = 0;
      setDetectionBox(null);
    };
  }, [measurementState, screen, startPipeline]);

  const requestCamera = async () => {
    setPermission("requesting");
    setMeasurementState("CAMERA_PERMISSION");
    setErrorMessage("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setPermission("error");
      setMeasurementState("IDLE");
      setErrorMessage("Trình duyệt hoặc thiết bị không hỗ trợ camera.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
      streamRef.current = stream;
      setPermission("granted");
      setMeasurementState("CAMERA_READY");
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setMeasurementState("FACE_SEARCH");
    } catch (error) {
      const denied = error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "PermissionDeniedError");
      const inUse = error instanceof DOMException && (error.name === "NotReadableError" || error.name === "TrackStartError");
      setPermission(denied ? "denied" : "error");
      setMeasurementState("IDLE");
      setErrorMessage(
        denied
          ? "Bạn đã từ chối quyền camera. Hãy cấp quyền trong cài đặt trình duyệt để đo."
          : inUse
            ? "Camera đang được ứng dụng khác sử dụng. Đóng Meet, Teams, Zoom hoặc cửa sổ camera, sau đó nhấn Cho phép camera."
            : "Không thể khởi động camera. Kiểm tra thiết bị hoặc thử lại."
      );
    }
  };

  const startMeasurement = async () => {
    if (!authLoading && !authUser) {
      window.location.href = "/login";
      return;
    }
    setScreen("measurement");
    setHasResult(false);
    setMeasurementTimedOut(false);
    setRemainingSeconds(MEASUREMENT_DURATION_SEC);
    lastQualityHintRef.current = "";
    const initialMetrics = { heartRate: 0, respirationRate: 0, hrvRmssd: 0, qualityScore: 0 };
    liveMetricsRef.current = initialMetrics;
    setLiveMetrics(initialMetrics);
    setDetectorError("");
    setErrorMessage("");
    setDetectionBox(null);
    try {
      const sessionResponse = await fetch("/api/v0/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ consent: { accepted: true, policy_version: "2026-09-01" } })
      });
      if (sessionResponse.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (!sessionResponse.ok) throw new Error("session");
      const { session } = (await sessionResponse.json()) as { session: { id: string } };
      sessionIdRef.current = session.id;
      const measurementResponse = await fetch(`/api/v0/sessions/${session.id}/measurements`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ device: { camera_facing: "user" } })
      });
      if (!measurementResponse.ok) throw new Error("measurement");
      const { measurement } = (await measurementResponse.json()) as { measurement: { id: string } };
      measurementIdRef.current = measurement.id;
    } catch {
      setErrorMessage("Không thể tạo phiên đo. Vui lòng thử lại.");
      setMeasurementState("IDLE");
      return;
    }
    if (permission === "granted" && streamRef.current) {
      setMeasurementState("FACE_SEARCH");
    } else {
      void requestCamera();
    }
  };

  useEffect(() => {
    if (measurementState === "RESULT_READY") {
      setHasResult(true);
    }
  }, [measurementState]);

  useEffect(() => {
    if (screen !== "history") return;
    let cancelled = false;
    setHistoryLoading(true);
    setHistoryError("");
    void fetch("/api/v0/history")
      .then(async (response) => {
        if (!response.ok) throw new Error("history");
        return (await response.json()) as { items?: HistoryItem[] };
      })
      .then((payload) => {
        if (!cancelled) setHistoryItems(payload.items ?? []);
      })
      .catch(() => {
        if (!cancelled) setHistoryError("Không thể tải lịch sử đo từ PostgreSQL.");
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [screen]);

  useEffect(() => {
    const isActiveMeasurement =
      screen === "measurement" &&
      !measurementTimedOut &&
      (measurementState === "SIGNAL_ACQUIRING" ||
        measurementState === "QUALITY_CHECK" ||
        measurementState === "COMPUTING");
    if (!isActiveMeasurement || !measurementIdRef.current || !sessionIdRef.current) return;
    const timer = window.setInterval(async () => {
      const response = await fetch(`/api/v0/sessions/${sessionIdRef.current}/measurements/${measurementIdRef.current}`);
      if (!response.ok) return;
      const payload = (await response.json()) as {
        measurement?: {
          state?: MeasurementState;
          heart_rate?: number | null;
          respiration_rate?: number | null;
          hrv_rmssd?: number | null;
          quality_score?: number | null;
        };
      };
      const remote = payload.measurement;
      if (!remote) return;
      if (remote.heart_rate !== null && remote.heart_rate !== undefined) {
        const next = {
          heartRate: remote.heart_rate,
          respirationRate: remote.respiration_rate ?? 0,
          hrvRmssd: remote.hrv_rmssd ?? 0,
          qualityScore: remote.quality_score ?? liveMetricsRef.current.qualityScore
        };
        liveMetricsRef.current = next;
        setLiveMetrics(next);
        setHasResult(true);
        if (metricsTimerRef.current !== null) {
          pipelineActiveRef.current = false;
          window.clearInterval(metricsTimerRef.current);
          metricsTimerRef.current = null;
        }
        if (measurementTimeoutRef.current !== null) {
          window.clearTimeout(measurementTimeoutRef.current);
          measurementTimeoutRef.current = null;
        }
        if (countdownTimerRef.current !== null) {
          window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        setMeasurementState("RESULT_READY");
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [measurementState, measurementTimedOut, screen]);

  const resolveMeasurementId = useCallback(async (): Promise<{ id: string | null; error?: string }> => {
    if (measurementIdRef.current) return { id: measurementIdRef.current };
    const response = await fetch("/api/v0/history?page=1&page_size=1");
    if (response.status === 401) {
      return { id: null, error: "Vui lòng đăng nhập để xem báo cáo và trò chuyện với AI." };
    }
    if (!response.ok) {
      return { id: null, error: "Không thể tải phiên đo gần nhất." };
    }
    const payload = (await response.json()) as { items?: HistoryItem[] };
    const latest = payload.items?.[0];
    if (!latest) {
      return { id: null, error: "Bạn chưa có phiên đo hoàn tất nào. Hãy thực hiện một phiên đo trước." };
    }
    measurementIdRef.current = latest.id;
    return { id: latest.id };
  }, []);

  const generateReport = useCallback(async () => {
    setAiLoading(true);
    setReportText("");
    try {
      const resolved = await resolveMeasurementId();
      if (!resolved.id) {
        setReportText(resolved.error || "Chưa có phiên đo nào để tạo báo cáo.");
        return;
      }
      const response = await fetch("/api/v0/reports", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ measurement_id: resolved.id })
      });
      const payload = await response.json() as { report?: { summary?: string }; error?: { message?: string } };
      if (!response.ok) throw new Error(payload.error?.message || "Không thể tạo báo cáo");
      setReportText(payload.report?.summary || "");
    } catch (error) {
      setReportText(error instanceof Error ? error.message : "Không thể tạo báo cáo");
    } finally {
      setAiLoading(false);
    }
  }, [resolveMeasurementId]);

  const sendChat = useCallback(async () => {
    if (!chatQuestion.trim()) return;
    setAiLoading(true);
    setChatAnswer("");
    try {
      const resolved = await resolveMeasurementId();
      if (!resolved.id) {
        setChatAnswer(resolved.error || "Chưa có phiên đo nào để đặt câu hỏi.");
        return;
      }
      const response = await fetch("/api/v0/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ measurement_id: resolved.id, question: chatQuestion })
      });
      const payload = await response.json() as { answer?: string; error?: { message?: string } };
      if (!response.ok) throw new Error(payload.error?.message || "Không thể tạo phản hồi");
      setChatAnswer(payload.answer || "");
    } catch (error) {
      setChatAnswer(error instanceof Error ? error.message : "Không thể tạo phản hồi");
    } finally {
      setAiLoading(false);
    }
  }, [chatQuestion, resolveMeasurementId]);

  const status = stateLabels[measurementState];
  const stateIndex = measurementState === "IDLE" || measurementState === "CAMERA_PERMISSION" ? -1 : flow.indexOf(measurementState);
  const roiBoxes = detectionBox
    ? [
        { ...detectionBox, x: detectionBox.x + detectionBox.width * 0.25, y: detectionBox.y + detectionBox.height * 0.08, width: detectionBox.width * 0.5, height: detectionBox.height * 0.18, label: "Trán" },
        { ...detectionBox, x: detectionBox.x + detectionBox.width * 0.15, y: detectionBox.y + detectionBox.height * 0.5, width: detectionBox.width * 0.25, height: detectionBox.height * 0.2, label: "Má trái" },
        { ...detectionBox, x: detectionBox.x + detectionBox.width * 0.6, y: detectionBox.y + detectionBox.height * 0.5, width: detectionBox.width * 0.25, height: detectionBox.height * 0.2, label: "Má phải" }
      ]
    : [];
  const videoWidth = videoRef.current?.videoWidth ?? 0;
  const videoHeight = videoRef.current?.videoHeight ?? 0;

  return (
    <main className="app-shell">
      <header className="topbar">
        <button className="brand" onClick={() => setScreen("consent")} aria-label="Về trang chủ"><span className="brand-mark">✦</span><span>AIVitals</span></button>
        <nav aria-label="Điều hướng chính">
          <button className={screen === "measurement" ? "nav-link active" : "nav-link"} onClick={startMeasurement}>Đo ngay</button>
          <button className={screen === "history" ? "nav-link active" : "nav-link"} onClick={() => setScreen("history")}>Lịch sử</button>
          <button className={screen === "reports" ? "nav-link active" : "nav-link"} onClick={() => setScreen("reports")}>Báo cáo & AI</button>
        </nav>
        <div className="auth-links">{authLoading ? <span className="auth-loading">Đang tải...</span> : authUser ? <><span className="auth-user">{authUser.display_name || authUser.email}</span><button className="logout-button" onClick={() => void logout()}>Đăng xuất</button></> : <><a href="/login">Đăng nhập</a><a href="/register">Đăng ký</a></>}<span className="secure-pill">● Dữ liệu riêng tư</span></div>
      </header>

      {screen === "consent" && (
        <section className="hero page">
          <div className="hero-copy">
            <span className="eyebrow">NON-CONTACT HEALTH CHECK</span>
            <h1>Hiểu cơ thể bạn,<br /><em>mỗi ngày.</em></h1>
            <p className="lead">Đo các chỉ số sinh hiệu cơ bản bằng camera trong vài giây. Không cần thiết bị đeo, không lưu hình ảnh khuôn mặt.</p>
            <div className="consent-card">
              <div className="icon-circle">⌁</div>
              <div><strong>Sẵn sàng cho phiên đo?</strong><p>Phiên đo cần quyền truy cập camera để phân tích tín hiệu trên khuôn mặt.</p></div>
              <button className="primary-button" onClick={startMeasurement}>Bắt đầu đo <span>→</span></button>
            </div>
            <div className="trust-row"><span>✓ Không lưu video</span><span>✓ Mã hóa dữ liệu</span><span>✓ Chỉ dùng cho wellness</span></div>
          </div>
          <div className="hero-visual"><div className="orb orb-one" /><div className="orb orb-two" /><div className="pulse-card"><span className="mini-label">HEART RATE</span><strong>-- <small>BPM</small></strong><div className="sparkline">〰〰〰〰〰</div><span className="good-text">● Chờ kết quả thực từ camera</span></div><div className="visual-caption">Đo không tiếp xúc<br /><span>nhanh · riêng tư · khoa học</span></div></div>
        </section>
      )}

      {screen === "measurement" && (
        <section className="page measurement-page">
          <div className="section-heading"><div><span className="eyebrow">PHIÊN ĐO MỚI</span><h2>Giữ yên và nhìn vào camera</h2></div><button className="text-button" onClick={() => { stopCamera(); setScreen("consent"); }}>Thoát phiên đo</button></div>
          <div className="measurement-grid">
            <div className="camera-panel">
              <div className="camera-frame"><video ref={videoRef} muted playsInline aria-label="Hình ảnh camera trực tiếp" /><div className="face-guide" />{detectionBox && videoWidth > 0 && videoHeight > 0 && <div className="detection-overlay" aria-label="Vùng nhận diện khuôn mặt"><div className="face-box" style={{ left: `${(detectionBox.x / videoWidth) * 100}%`, top: `${(detectionBox.y / videoHeight) * 100}%`, width: `${(detectionBox.width / videoWidth) * 100}%`, height: `${(detectionBox.height / videoHeight) * 100}%` }}><span>Khuôn mặt</span></div>{roiBoxes.map((roi) => <div className="roi-box" key={roi.label} style={{ left: `${(roi.x / videoWidth) * 100}%`, top: `${(roi.y / videoHeight) * 100}%`, width: `${(roi.width / videoWidth) * 100}%`, height: `${(roi.height / videoHeight) * 100}%` }}><span>{roi.label}</span></div>)}</div>}<div className="camera-badge">{permission === "granted" ? "● LIVE" : "○ CAMERA OFF"}</div>{permission !== "granted" && <div className="camera-overlay"><div className="camera-icon">⌁</div><strong>{permission === "denied" ? "Camera đang bị từ chối" : "Cho phép truy cập camera"}</strong><span>{permission === "error" ? errorMessage : "Camera giúp hệ thống thu tín hiệu từ khuôn mặt của bạn."}</span><button className="primary-button compact" onClick={requestCamera}>{permission === "denied" ? "Thử lại quyền camera" : "Cho phép camera"} <span>→</span></button></div>}</div>
              <div className="camera-tip">● {detectorError || errorMessage || frameStatus || status.detail}</div>
              {(measurementState === "SIGNAL_ACQUIRING" || measurementState === "QUALITY_CHECK" || measurementState === "COMPUTING") && <div className="live-metrics" aria-live="polite"><span>Còn <strong>{remainingSeconds}s</strong></span><span>HR <strong>{liveMetrics.heartRate > 0 ? `${liveMetrics.heartRate} BPM` : "--"}</strong></span><span>SQI <strong>{liveMetrics.qualityScore}%</strong></span></div>}
            </div>
            <aside className="status-panel"><div className="status-top"><span className="status-dot" /><span>TRẠNG THÁI HỆ THỐNG</span></div><h3>{measurementTimedOut ? "Phiên đo kết thúc (chưa đủ chất lượng)" : status.label}</h3><p>{measurementTimedOut ? errorMessage : status.detail}</p><div className="progress-track"><span style={{ width: `${Math.max(0, ((stateIndex + 1) / flow.length) * 100)}%` }} /></div><div className="state-list">{(["CAMERA_READY", "FACE_SEARCH", "FACE_LOCKED", "SIGNAL_ACQUIRING", "QUALITY_CHECK", "COMPUTING", "RESULT_READY"] as MeasurementState[]).map((item, index) => <div className={index < stateIndex ? "state-row complete" : item === measurementState ? "state-row current" : "state-row"} key={item}><span>{index < stateIndex ? "✓" : index + 1}</span><div><strong>{stateLabels[item].label}</strong><small>{stateLabels[item].detail}</small></div></div>)}</div>{hasResult && <button className="primary-button full" onClick={() => setScreen("result")}>Xem kết quả <span>→</span></button>}{measurementTimedOut && <button className="primary-button full" onClick={startMeasurement}>Đo lại ngay <span>→</span></button>}</aside>
          </div>
        </section>
      )}

      {screen === "result" && <section className="page result-page"><div className="section-heading"><div><span className="eyebrow">KẾT QUẢ PHIÊN ĐO · HÔM NAY</span><h2>Chỉ số của bạn</h2></div><button className="text-button" onClick={startMeasurement}>Đo lại</button></div><div className="result-grid"><div className="result-main"><div className="result-value"><span>Nhịp tim</span><strong>{liveMetrics.heartRate} <small>BPM</small></strong><b>● Ổn định</b></div><div className="metric-row"><div><span>Nhịp thở</span><strong>{liveMetrics.respirationRate > 0 ? liveMetrics.respirationRate : "--"} <small>lần/phút</small></strong></div><div><span>HRV (RMSSD)</span><strong>{liveMetrics.hrvRmssd > 0 ? liveMetrics.hrvRmssd : "--"} <small>ms</small></strong></div><div><span>Chất lượng tín hiệu</span><strong>{liveMetrics.qualityScore} <small>%</small></strong></div></div><div className="result-note">Đây là kết quả tham khảo cho mục đích chăm sóc sức khỏe chủ động, không thay thế chẩn đoán y khoa.</div></div><div className="insight-card"><span className="eyebrow">GỢI Ý HÔM NAY</span><h3>Cơ thể đang ở trạng thái cân bằng.</h3><p>Hãy duy trì nhịp sinh hoạt và uống đủ nước. Đo vào cùng một thời điểm mỗi ngày để theo dõi xu hướng chính xác hơn.</p><button className="secondary-button" onClick={() => setScreen("history")}>Xem lịch sử đo →</button></div></div></section>}

      {screen === "history" && <section className="page history-page"><div className="section-heading"><div><span className="eyebrow">THEO DÕI SỨC KHỎE</span><h2>Lịch sử đo</h2></div><button className="primary-button compact" onClick={startMeasurement}>Đo phiên mới <span>→</span></button></div><div className="history-card"><div className="history-header"><span>Ngày đo</span><span>Nhịp tim</span><span>Nhịp thở</span><span>Chất lượng</span><span /></div>{historyLoading && <div className="history-empty">Đang tải lịch sử đo...</div>}{historyError && <div className="history-empty">{historyError}</div>}{!historyLoading && !historyError && historyItems.length === 0 && <div className="history-empty">Chưa có phiên đo hoàn tất.</div>}{!historyLoading && !historyError && historyItems.map((item) => { const measuredAt = new Date(item.updated_at).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }); return <div className="history-row" key={item.id}><span>{measuredAt}</span><strong>{item.heart_rate ?? "--"} BPM</strong><span>{item.respiration_rate ?? "--"} lần/phút</span><span className="quality">{item.quality_score ?? "--"}%</span><button className="icon-button" aria-label={`Xem phiên đo ${measuredAt}`} onClick={() => { measurementIdRef.current = item.id; setReportText(""); setChatAnswer(""); setScreen("reports"); }}>→</button></div>; })}</div></section>}

      {screen === "reports" && <section className="page result-page"><div className="section-heading"><div><span className="eyebrow">AI HEALTH REPORT</span><h2>Báo cáo & trợ lý sức khỏe</h2></div></div><div className="result-grid"><div className="result-main"><button className="primary-button" onClick={() => void generateReport()} disabled={aiLoading}>{aiLoading ? "Đang tạo..." : "Tạo báo cáo từ phiên đo gần nhất"} <span>→</span></button>{reportText && <div className="result-note" aria-live="polite">{reportText}<br /><strong>Không phải chẩn đoán y khoa; vui lòng tham khảo chuyên gia y tế khi cần.</strong></div>}</div><div className="insight-card"><span className="eyebrow">CHAT SỨC KHỎE</span><textarea value={chatQuestion} onChange={(event) => setChatQuestion(event.target.value)} maxLength={500} placeholder="Hỏi về kết quả đo của bạn..." /><button className="secondary-button" onClick={() => void sendChat()} disabled={aiLoading}>Gửi câu hỏi</button>{chatAnswer && <p aria-live="polite">{chatAnswer}</p>}</div></div></section>}
    </main>
  );
}
