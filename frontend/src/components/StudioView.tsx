"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  CameraOff,
  Check,
  FileUp,
  Film,
  FlipHorizontal2,
  Image as ImageIcon,
  Play,
  Plus,
  Square,
  UserPlus,
  X,
} from "lucide-react";
import {
  enrollIdentity,
  getWsRecognizeUrl,
  recognizeImage,
} from "@/lib/api";
import type { FaceDetection, RecognitionResponse } from "@/lib/types";
import { useAppContext } from "./AppContext";
import { RecognitionCanvas } from "./RecognitionCanvas";

type InputMode = "webcam" | "upload";
type UploadKind = "none" | "image" | "video";

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, b64] = dataUrl.split(",");
  const mimeMatch = header.match(/data:(.*?);base64/);
  const mime = mimeMatch ? mimeMatch[1] : "image/jpeg";
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    arr[i] = bin.charCodeAt(i);
  }
  return new Blob([arr], { type: mime });
}

export function StudioView() {
  const { threshold, setThreshold, setWsState, refreshHealth } = useAppContext();

  const [mode, setMode] = useState<InputMode>("webcam");
  const [streaming, setStreaming] = useState(false);
  const [mirrored, setMirrored] = useState(true);
  const [logEvents, setLogEvents] = useState(true);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [uploadKind, setUploadKind] = useState<UploadKind>("none");
  const [uploadUrl, setUploadUrl] = useState<string | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [faces, setFaces] = useState<FaceDetection[]>([]);
  const [mediaSize, setMediaSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [fps, setFps] = useState<number>(0);
  const [latencyMs, setLatencyMs] = useState<number>(0);

  // Quick enroll state
  const [enrollingIdx, setEnrollingIdx] = useState<number | null>(null);
  const [enrollName, setEnrollName] = useState("");
  const [enrollMeta, setEnrollMeta] = useState("");
  const [enrollBusy, setEnrollBusy] = useState(false);
  const [enrollError, setEnrollError] = useState<string | null>(null);
  const [enrollSuccess, setEnrollSuccess] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const uploadedVideoRef = useRef<HTMLVideoElement | null>(null);
  const uploadedImgRef = useRef<HTMLImageElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const httpFallbackRef = useRef<boolean>(false);
  const awaitingRef = useRef<boolean>(false);
  const rafTimerRef = useRef<number | null>(null);
  const streamingRef = useRef<boolean>(false);
  const thresholdRef = useRef<number>(threshold);
  const logEventsRef = useRef<boolean>(logEvents);

  useEffect(() => {
    thresholdRef.current = threshold;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({ threshold, log_events: logEvents })
      );
    }
  }, [threshold, logEvents]);

  useEffect(() => {
    logEventsRef.current = logEvents;
  }, [logEvents]);

  const stopWebcam = useCallback(() => {
    streamingRef.current = false;
    setStreaming(false);
    setWsState("idle");

    if (rafTimerRef.current !== null) {
      window.clearTimeout(rafTimerRef.current);
      rafTimerRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    awaitingRef.current = false;
  }, [setWsState]);

  const sendVideoFrameOverWs = useCallback(
    (videoEl: HTMLVideoElement, sourceLabel: string) => {
      const ws = wsRef.current;
      const useHttp = httpFallbackRef.current;
      if (!useHttp && (!ws || ws.readyState !== WebSocket.OPEN)) return;
      if (awaitingRef.current) return;
      if (videoEl.readyState < 2 || videoEl.videoWidth === 0) return;

      if (!captureCanvasRef.current) {
        captureCanvasRef.current = document.createElement("canvas");
      }
      const canvas = captureCanvasRef.current;
      const maxW = 800;
      const scale = videoEl.videoWidth > maxW ? maxW / videoEl.videoWidth : 1;
      const w = Math.round(videoEl.videoWidth * scale);
      const h = Math.round(videoEl.videoHeight * scale);
      canvas.width = w;
      canvas.height = h;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(videoEl, 0, 0, w, h);

      awaitingRef.current = true;
      canvas.toBlob(
        async (blob) => {
          if (!blob) {
            awaitingRef.current = false;
            return;
          }
          setMediaSize({ w, h });
          if (httpFallbackRef.current) {
            try {
              const res = await recognizeImage(
                blob,
                thresholdRef.current,
                sourceLabel,
                logEventsRef.current
              );
              setFaces(res.faces || []);
              setLatencyMs(res.latency_ms || 0);
              setFps(res.fps || 0);
              if (res.width && res.height) {
                setMediaSize({ w: res.width, h: res.height });
              }
            } catch {
              // ignore transient frame errors
            } finally {
              awaitingRef.current = false;
            }
            return;
          }
          if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
            awaitingRef.current = false;
            return;
          }
          wsRef.current.send(blob);
        },
        "image/jpeg",
        0.78
      );
    },
    []
  );

  const openWebSocket = useCallback(
    (sourceLabel: "webcam" | "video", onOpenCallback?: () => void) => {
      if (wsRef.current) {
        wsRef.current.close();
      }
      httpFallbackRef.current = false;
      setWsState("connecting");
      const ws = new WebSocket(getWsRecognizeUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        httpFallbackRef.current = false;
        setWsState("connected");
        ws.send(
          JSON.stringify({
            threshold: thresholdRef.current,
            log_events: logEventsRef.current,
            source: sourceLabel,
          })
        );
        onOpenCallback?.();
      };

      ws.onmessage = (evt) => {
        awaitingRef.current = false;
        try {
          const data = JSON.parse(evt.data) as RecognitionResponse & { error?: string };
          if (data.error) return;
          setFaces(data.faces || []);
          setLatencyMs(data.latency_ms || 0);
          setFps(data.stream_fps || data.fps || 0);
          if (data.width && data.height) {
            setMediaSize({ w: data.width, h: data.height });
          }
        } catch {
          // ignore malformed payload
        }
      };

      ws.onerror = () => {
        awaitingRef.current = false;
        // Fall back to HTTP POST /api/recognize/image when WebSockets are unavailable (e.g. serverless)
        httpFallbackRef.current = true;
        setWsState("idle");
        onOpenCallback?.();
      };

      ws.onclose = () => {
        awaitingRef.current = false;
        if (streamingRef.current && !httpFallbackRef.current) {
          setWsState("idle");
        }
      };
    },
    [setWsState]
  );

  const startWebcam = useCallback(async () => {
    setCameraError(null);
    setFaces([]);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera API is unavailable in this browser context.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      streamingRef.current = true;
      setStreaming(true);

      const pump = () => {
        if (!streamingRef.current) return;
        if (videoRef.current) {
          sendVideoFrameOverWs(videoRef.current, "webcam");
        }
        rafTimerRef.current = window.setTimeout(pump, 55);
      };

      openWebSocket("webcam", () => {
        pump();
      });
    } catch (err) {
      stopWebcam();
      const msg =
        err instanceof Error
          ? err.message
          : "Camera access denied or no webcam device found.";
      setCameraError(msg);
    }
  }, [openWebSocket, sendVideoFrameOverWs, stopWebcam]);

  useEffect(() => {
    return () => {
      stopWebcam();
      if (uploadUrl) URL.revokeObjectURL(uploadUrl);
    };
  }, [stopWebcam, uploadUrl]);

  const handleModeChange = (nextMode: InputMode) => {
    if (nextMode === mode) return;
    stopWebcam();
    setFaces([]);
    setFps(0);
    setLatencyMs(0);
    setEnrollingIdx(null);
    setMode(nextMode);
  };

  const runImageRecognition = useCallback(
    async (file: File, shouldLog: boolean) => {
      setUploadBusy(true);
      setUploadError(null);
      try {
        const res = await recognizeImage(file, thresholdRef.current, "image", shouldLog);
        setFaces(res.faces);
        setMediaSize({ w: res.width, h: res.height });
        setLatencyMs(res.latency_ms);
        setFps(res.fps);
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : "Failed to process image");
      } finally {
        setUploadBusy(false);
      }
    },
    []
  );

  // Re-evaluate uploaded static image when threshold changes (without spamming logs)
  useEffect(() => {
    if (mode === "upload" && uploadKind === "image" && uploadFile) {
      const t = window.setTimeout(() => {
        runImageRecognition(uploadFile, false);
      }, 150);
      return () => window.clearTimeout(t);
    }
  }, [threshold, mode, uploadKind, uploadFile, runImageRecognition]);

  const handleFileSelected = async (file: File) => {
    stopWebcam();
    setFaces([]);
    setUploadError(null);
    setEnrollingIdx(null);

    if (uploadUrl) URL.revokeObjectURL(uploadUrl);
    const nextUrl = URL.createObjectURL(file);
    setUploadUrl(nextUrl);
    setUploadFile(file);

    if (file.type.startsWith("video/")) {
      setUploadKind("video");
      openWebSocket("video");
    } else {
      setUploadKind("image");
      await runImageRecognition(file, logEvents);
    }
  };

  // Video upload frame pump while playing
  useEffect(() => {
    if (mode !== "upload" || uploadKind !== "video") return;
    const videoEl = uploadedVideoRef.current;
    if (!videoEl) return;

    let timer: number | null = null;
    const tick = () => {
      if (!videoEl.paused && !videoEl.ended) {
        sendVideoFrameOverWs(videoEl, "video");
      }
      timer = window.setTimeout(tick, 90);
    };
    const onSeeked = () => {
      sendVideoFrameOverWs(videoEl, "video");
    };
    videoEl.addEventListener("seeked", onSeeked);
    timer = window.setTimeout(tick, 120);

    return () => {
      if (timer !== null) window.clearTimeout(timer);
      videoEl.removeEventListener("seeked", onSeeked);
    };
  }, [mode, uploadKind, uploadUrl, sendVideoFrameOverWs]);

  const handleQuickEnroll = async (face: FaceDetection) => {
    if (!face.crop_base64) return;
    if (!enrollName.trim()) {
      setEnrollError("Name is required");
      return;
    }
    setEnrollBusy(true);
    setEnrollError(null);
    try {
      const blob = dataUrlToBlob(face.crop_base64);
      await enrollIdentity({
        name: enrollName.trim(),
        metadata: enrollMeta.trim(),
        image: blob,
      });
      await refreshHealth();
      setEnrollSuccess(`Enrolled ${enrollName.trim()}`);
      setEnrollingIdx(null);
      setEnrollName("");
      setEnrollMeta("");
      window.setTimeout(() => setEnrollSuccess(null), 3000);
      if (mode === "upload" && uploadKind === "image" && uploadFile) {
        await runImageRecognition(uploadFile, false);
      }
    } catch (err) {
      setEnrollError(err instanceof Error ? err.message : "Enrollment failed");
    } finally {
      setEnrollBusy(false);
    }
  };

  const recognizedCount = faces.filter((f) => f.is_recognized).length;
  const unknownCount = faces.length - recognizedCount;

  return (
    <div className="h-full flex flex-col lg:grid lg:grid-cols-[1fr_340px] bg-[#000000]">
      {/* Left: Main Viewport Column */}
      <section className="flex flex-col min-h-0 border-b lg:border-b-0 lg:border-r border-[#222222]">
        {/* Viewport Toolbar */}
        <div className="h-11 shrink-0 border-b border-[#222222] bg-[#0A0A0A] px-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleModeChange("webcam")}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs border transition-colors cursor-pointer ${
                mode === "webcam"
                  ? "bg-[#111111] border-[#333333] text-[#EDEDED]"
                  : "bg-transparent border-transparent text-[#888888] hover:text-[#EDEDED]"
              }`}
            >
              <Camera className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Live Webcam</span>
            </button>
            <button
              type="button"
              onClick={() => handleModeChange("upload")}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs border transition-colors cursor-pointer ${
                mode === "upload"
                  ? "bg-[#111111] border-[#333333] text-[#EDEDED]"
                  : "bg-transparent border-transparent text-[#888888] hover:text-[#EDEDED]"
              }`}
            >
              <FileUp className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Image / Video Upload</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLogEvents((v) => !v)}
              className={`px-2 py-1 text-[11px] tabular-metric border cursor-pointer transition-colors ${
                logEvents
                  ? "border-[#333333] bg-[#111111] text-[#EDEDED]"
                  : "border-[#222222] bg-[#000000] text-[#555555]"
              }`}
              title="Toggle automatic event logging"
            >
              LOG: {logEvents ? "ON" : "OFF"}
            </button>

            {mode === "webcam" ? (
              <>
                <button
                  type="button"
                  onClick={() => setMirrored((v) => !v)}
                  className={`p-1.5 border cursor-pointer transition-colors ${
                    mirrored
                      ? "border-[#333333] bg-[#111111] text-[#EDEDED]"
                      : "border-[#222222] bg-[#000000] text-[#888888]"
                  }`}
                  title="Mirror webcam feed"
                >
                  <FlipHorizontal2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
                {!streaming ? (
                  <button
                    type="button"
                    onClick={startWebcam}
                    className="flex items-center gap-1.5 bg-[#FFFFFF] text-[#000000] px-3 py-1 text-xs font-medium hover:bg-[#EDEDED] cursor-pointer"
                  >
                    <Play className="w-3 h-3 fill-current" strokeWidth={1.5} />
                    <span>Start Stream</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopWebcam}
                    className="flex items-center gap-1.5 border border-[#F43F5E] bg-[rgba(244,63,94,0.12)] text-[#F43F5E] px-3 py-1 text-xs font-medium cursor-pointer"
                  >
                    <Square className="w-3 h-3 fill-current" strokeWidth={1.5} />
                    <span>Stop Stream</span>
                  </button>
                )}
              </>
            ) : (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,video/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileSelected(f);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-1.5 bg-[#FFFFFF] text-[#000000] px-3 py-1 text-xs font-medium hover:bg-[#EDEDED] cursor-pointer"
                >
                  <FileUp className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>Select Media</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Media + Canvas Stage */}
        <div
          className="relative flex-1 min-h-[280px] bg-[#050505] flex items-center justify-center overflow-hidden"
          onDragOver={(e) => {
            if (mode === "upload") e.preventDefault();
          }}
          onDrop={(e) => {
            if (mode !== "upload") return;
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) handleFileSelected(f);
          }}
        >
          {mode === "webcam" ? (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                className={`h-full w-full object-contain ${
                  mirrored ? "-scale-x-100" : ""
                } ${streaming ? "opacity-100" : "opacity-0"}`}
              />
              {!streaming && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
                  <div className="w-11 h-11 border border-[#222222] bg-[#0A0A0A] flex items-center justify-center mb-3">
                    {cameraError ? (
                      <CameraOff className="w-5 h-5 text-[#F43F5E]" strokeWidth={1.5} />
                    ) : (
                      <Camera className="w-5 h-5 text-[#888888]" strokeWidth={1.5} />
                    )}
                  </div>
                  <p className="text-sm font-medium text-[#EDEDED] mb-1">
                    {cameraError ? "Camera Unavailable" : "Live Webcam Idle"}
                  </p>
                  <p className="text-xs text-[#888888] max-w-md mb-4">
                    {cameraError
                      ? `${cameraError} Allow camera permissions in your browser or switch to Image / Video Upload.`
                      : "Start the live camera stream to run real-time multi-face detection and 512-d cosine matching."}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={startWebcam}
                      className="bg-[#FFFFFF] text-[#000000] px-3.5 py-1.5 text-xs font-medium hover:bg-[#EDEDED] cursor-pointer"
                    >
                      {cameraError ? "Retry Camera" : "Start Camera"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleModeChange("upload")}
                      className="border border-[#333333] bg-[#0A0A0A] text-[#EDEDED] px-3.5 py-1.5 text-xs hover:bg-[#111111] cursor-pointer"
                    >
                      Use Upload Mode
                    </button>
                  </div>
                </div>
              )}
              {streaming && (
                <RecognitionCanvas
                  faces={faces}
                  mediaWidth={mediaSize.w}
                  mediaHeight={mediaSize.h}
                  mirrored={mirrored}
                />
              )}
            </>
          ) : (
            <>
              {uploadKind === "none" && (
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="border border-dashed border-[#333333] bg-[#0A0A0A] px-10 py-10 text-center cursor-pointer hover:border-[#555555] transition-colors max-w-md mx-4"
                >
                  <div className="flex items-center justify-center gap-3 mb-3 text-[#888888]">
                    <ImageIcon className="w-5 h-5" strokeWidth={1.5} />
                    <Film className="w-5 h-5" strokeWidth={1.5} />
                  </div>
                  <p className="text-sm font-medium text-[#EDEDED] mb-1">
                    Drop an image or video file
                  </p>
                  <p className="text-xs text-[#888888]">
                    Supports JPG, PNG, WebP images and MP4 / WebM video streams
                  </p>
                </div>
              )}

              {uploadKind === "image" && uploadUrl && (
                <>
                  <img
                    ref={uploadedImgRef}
                    src={uploadUrl}
                    alt="Uploaded recognition target"
                    className="h-full w-full object-contain select-none"
                  />
                  <RecognitionCanvas
                    faces={faces}
                    mediaWidth={mediaSize.w}
                    mediaHeight={mediaSize.h}
                    mirrored={false}
                  />
                </>
              )}

              {uploadKind === "video" && uploadUrl && (
                <>
                  <video
                    ref={uploadedVideoRef}
                    src={uploadUrl}
                    controls
                    playsInline
                    className="h-full w-full object-contain"
                  />
                  <RecognitionCanvas
                    faces={faces}
                    mediaWidth={mediaSize.w}
                    mediaHeight={mediaSize.h}
                    mirrored={false}
                  />
                </>
              )}

              {uploadBusy && (
                <div className="absolute top-3 left-3 border border-[#333333] bg-[#000000]/90 px-2.5 py-1 text-[11px] tabular-metric text-[#EDEDED]">
                  PROCESSING FRAME...
                </div>
              )}

              {uploadError && (
                <div className="absolute bottom-3 left-3 border border-[#F43F5E] bg-[#000000]/90 px-3 py-1.5 text-xs text-[#F43F5E]">
                  {uploadError}
                </div>
              )}
            </>
          )}
        </div>

        {/* Bottom Telemetry Strip */}
        <div className="h-9 shrink-0 border-t border-[#222222] bg-[#0A0A0A] px-3 flex items-center justify-between gap-4 overflow-x-auto">
          <div className="flex items-center gap-5 text-[11px] tabular-metric text-[#888888] whitespace-nowrap">
            <span>
              FPS: <strong className="text-[#EDEDED] font-medium">{fps.toFixed(1)}</strong>
            </span>
            <span>
              LATENCY:{" "}
              <strong className="text-[#EDEDED] font-medium">{latencyMs.toFixed(1)}ms</strong>
            </span>
            <span>
              FACES: <strong className="text-[#EDEDED] font-medium">{faces.length}</strong>
            </span>
            <span>
              RECOGNIZED:{" "}
              <strong className="text-[#10B981] font-medium">{recognizedCount}</strong>
            </span>
            <span>
              UNKNOWN:{" "}
              <strong className="text-[#F43F5E] font-medium">{unknownCount}</strong>
            </span>
          </div>

          <div className="text-[11px] tabular-metric text-[#555555] whitespace-nowrap">
            {mediaSize.w > 0 ? `${mediaSize.w}×${mediaSize.h}` : "NO SIGNAL"}
          </div>
        </div>
      </section>

      {/* Right: Inspector Sidebar */}
      <aside className="flex flex-col min-h-0 bg-[#0A0A0A] overflow-hidden">
        {/* Threshold Control */}
        <div className="p-4 border-b border-[#222222]">
          <div className="flex items-center justify-between mb-2">
            <span className="font-mono-label text-[11px] font-medium tracking-[0.04em] uppercase text-[#888888]">
              Confidence Threshold
            </span>
            <span className="tabular-metric text-xs font-medium text-[#EDEDED] border border-[#222222] bg-[#000000] px-2 py-0.5">
              {threshold.toFixed(2)}
            </span>
          </div>

          <input
            type="range"
            min={0.2}
            max={0.85}
            step={0.01}
            value={threshold}
            onChange={(e) => setThreshold(parseFloat(e.target.value))}
            className="geist-slider my-2"
            aria-label="Cosine similarity threshold"
          />

          <div className="flex items-center justify-between gap-1.5 mt-2">
            {[
              { label: "Loose 0.30", val: 0.3 },
              { label: "Balanced 0.45", val: 0.45 },
              { label: "Strict 0.60", val: 0.6 },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => setThreshold(preset.val)}
                className={`flex-1 py-1 text-[10px] tabular-metric border cursor-pointer transition-colors ${
                  Math.abs(threshold - preset.val) < 0.005
                    ? "border-[#333333] bg-[#111111] text-[#EDEDED]"
                    : "border-[#222222] bg-[#000000] text-[#888888] hover:text-[#EDEDED]"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Active Detections Header */}
        <div className="px-4 py-2.5 border-b border-[#222222] flex items-center justify-between">
          <span className="font-mono-label text-[11px] font-medium tracking-[0.04em] uppercase text-[#888888]">
            Active Detections ({faces.length})
          </span>
          {enrollSuccess && (
            <span className="flex items-center gap-1 text-[11px] text-[#10B981]">
              <Check className="w-3 h-3" strokeWidth={1.5} />
              {enrollSuccess}
            </span>
          )}
        </div>

        {/* Detections List */}
        <div className="flex-1 overflow-y-auto divide-y divide-[#222222]">
          {faces.length === 0 ? (
            <div className="p-8 text-center">
              <p className="tabular-metric text-[11px] text-[#555555] tracking-[0.04em] uppercase">
                NO FACES IN FRAME
              </p>
              <p className="text-xs text-[#888888] mt-1.5">
                Detected faces will appear here with live confidence scores and quick-enroll actions.
              </p>
            </div>
          ) : (
            faces.map((face, idx) => (
              <div key={`${face.bbox.join("-")}-${idx}`} className="p-3 bg-[#0A0A0A]">
                <div className="flex items-start gap-3">
                  <div className="w-11 h-11 shrink-0 border border-[#222222] bg-[#000000] overflow-hidden">
                    {face.crop_base64 ? (
                      <img
                        src={face.crop_base64}
                        alt={face.name}
                        className="w-full h-full object-cover"
                      />
                    ) : null}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#EDEDED] truncate">
                        {face.name}
                      </span>
                      <span
                        className={`tabular-metric text-[10px] px-1.5 py-0.5 border ${
                          face.is_recognized
                            ? "border-[#10B981] bg-[rgba(16,185,129,0.12)] text-[#10B981]"
                            : "border-[#F43F5E] bg-[rgba(244,63,94,0.12)] text-[#F43F5E]"
                        }`}
                      >
                        {face.is_recognized ? "MATCH" : "UNKNOWN"}
                      </span>
                    </div>

                    <div className="mt-1 flex items-center justify-between text-[11px] tabular-metric text-[#888888]">
                      <span>CONF: {face.confidence.toFixed(1)}%</span>
                      <span>SIM: {face.similarity.toFixed(3)}</span>
                    </div>

                    {face.metadata && (
                      <p className="mt-1 text-[11px] text-[#888888] truncate">
                        {face.metadata}
                      </p>
                    )}

                    {!face.is_recognized && face.crop_base64 && enrollingIdx !== idx && (
                      <button
                        type="button"
                        onClick={() => {
                          setEnrollingIdx(idx);
                          setEnrollName("");
                          setEnrollMeta("");
                          setEnrollError(null);
                        }}
                        className="mt-2 inline-flex items-center gap-1 border border-[#333333] bg-[#111111] px-2 py-0.5 text-[11px] text-[#EDEDED] hover:bg-[#1a1a1a] cursor-pointer"
                      >
                        <UserPlus className="w-3 h-3" strokeWidth={1.5} />
                        <span>Quick Enroll</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline Quick Enroll Form */}
                {enrollingIdx === idx && (
                  <div className="mt-3 border border-[#222222] bg-[#000000] p-2.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-mono-label text-[10px] uppercase tracking-[0.04em] text-[#888888]">
                        Enroll Cropped Face
                      </span>
                      <button
                        type="button"
                        onClick={() => setEnrollingIdx(null)}
                        className="text-[#888888] hover:text-[#EDEDED] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    </div>
                    <input
                      type="text"
                      placeholder="Full Name *"
                      value={enrollName}
                      onChange={(e) => setEnrollName(e.target.value)}
                      className="w-full border border-[#222222] bg-[#0A0A0A] px-2 py-1 text-xs text-[#EDEDED] placeholder-[#555555] focus:border-[#333333] focus:outline-none"
                    />
                    <input
                      type="text"
                      placeholder="Role / Tag (optional)"
                      value={enrollMeta}
                      onChange={(e) => setEnrollMeta(e.target.value)}
                      className="w-full border border-[#222222] bg-[#0A0A0A] px-2 py-1 text-xs text-[#EDEDED] placeholder-[#555555] focus:border-[#333333] focus:outline-none"
                    />
                    {enrollError && (
                      <p className="text-[11px] text-[#F43F5E]">{enrollError}</p>
                    )}
                    <button
                      type="button"
                      disabled={enrollBusy}
                      onClick={() => handleQuickEnroll(face)}
                      className="w-full flex items-center justify-center gap-1 bg-[#FFFFFF] text-[#000000] py-1 text-xs font-medium hover:bg-[#EDEDED] disabled:opacity-50 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" strokeWidth={1.5} />
                      <span>{enrollBusy ? "Saving..." : "Save Identity"}</span>
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  );
}
