"use client";

import React, { useEffect, useRef, useState } from "react";
import { Camera, FileUp, X } from "lucide-react";
import { enrollIdentity } from "@/lib/api";
import type { IdentityOut } from "@/lib/types";

interface EnrollModalProps {
  open: boolean;
  existingIdentity?: IdentityOut | null;
  onClose: () => void;
  onEnrolled: () => void;
}

export function EnrollModal({
  open,
  existingIdentity,
  onClose,
  onEnrolled,
}: EnrollModalProps) {
  const [sourceTab, setSourceTab] = useState<"upload" | "camera">("upload");
  const [name, setName] = useState("");
  const [metadata, setMetadata] = useState("");
  const [imageBlob, setImageBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [camActive, setCamActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCamActive(false);
  };

  useEffect(() => {
    if (open) {
      setName(existingIdentity?.name || "");
      setMetadata(existingIdentity?.metadata || "");
      setImageBlob(null);
      setPreviewUrl(null);
      setError(null);
      setSourceTab("upload");
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [open, existingIdentity]);

  useEffect(() => {
    if (sourceTab !== "camera") {
      stopCamera();
    }
  }, [sourceTab]);

  if (!open) return null;

  const startCamera = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCamActive(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to access camera."
      );
    }
  };

  const captureFromCamera = () => {
    const v = videoRef.current;
    if (!v || v.videoWidth === 0) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(v, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setImageBlob(blob);
        setPreviewUrl(URL.createObjectURL(blob));
        stopCamera();
      },
      "image/jpeg",
      0.92
    );
  };

  const handleFile = (file: File) => {
    setError(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setImageBlob(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!existingIdentity && !name.trim()) {
      setError("Full name is required.");
      return;
    }
    if (!imageBlob) {
      setError("Please upload a photo or capture a camera frame.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await enrollIdentity({
        name: name.trim(),
        metadata: metadata.trim(),
        identityId: existingIdentity?.id,
        image: imageBlob,
      });
      onEnrolled();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Enrollment failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
      <div className="w-full max-w-md border border-[#333333] bg-[#0A0A0A]">
        {/* Header */}
        <div className="h-11 px-4 border-b border-[#222222] flex items-center justify-between">
          <span className="font-mono-label text-xs font-medium uppercase tracking-[0.04em] text-[#EDEDED]">
            {existingIdentity
              ? `Add Sample // ${existingIdentity.name}`
              : "Enroll New Identity"}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="text-[#888888] hover:text-[#EDEDED] cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          {/* Source Switcher */}
          <div className="grid grid-cols-2 border border-[#222222] bg-[#000000] p-0.5">
            <button
              type="button"
              onClick={() => setSourceTab("upload")}
              className={`flex items-center justify-center gap-1.5 py-1.5 text-xs cursor-pointer ${
                sourceTab === "upload"
                  ? "bg-[#111111] text-[#EDEDED] border border-[#333333]"
                  : "text-[#888888] border border-transparent"
              }`}
            >
              <FileUp className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Upload Photo</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceTab("camera");
                setPreviewUrl(null);
                setImageBlob(null);
                startCamera();
              }}
              className={`flex items-center justify-center gap-1.5 py-1.5 text-xs cursor-pointer ${
                sourceTab === "camera"
                  ? "bg-[#111111] text-[#EDEDED] border border-[#333333]"
                  : "text-[#888888] border border-transparent"
              }`}
            >
              <Camera className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Camera Capture</span>
            </button>
          </div>

          {/* Preview / Capture Stage */}
          <div className="border border-[#222222] bg-[#000000] aspect-video relative flex items-center justify-center overflow-hidden">
            {sourceTab === "camera" && !previewUrl ? (
              <>
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="w-full h-full object-cover -scale-x-100"
                />
                {camActive && (
                  <button
                    type="button"
                    onClick={captureFromCamera}
                    className="absolute bottom-3 bg-[#FFFFFF] text-[#000000] px-3 py-1 text-xs font-medium cursor-pointer"
                  >
                    Capture Face
                  </button>
                )}
              </>
            ) : previewUrl ? (
              <>
                <img
                  src={previewUrl}
                  alt="Enrollment preview"
                  className="w-full h-full object-contain"
                />
                <button
                  type="button"
                  onClick={() => {
                    setPreviewUrl(null);
                    setImageBlob(null);
                    if (sourceTab === "camera") startCamera();
                  }}
                  className="absolute top-2 right-2 border border-[#333333] bg-[#000000]/90 px-2 py-0.5 text-[11px] text-[#EDEDED] cursor-pointer"
                >
                  Retake
                </button>
              </>
            ) : (
              <div
                onClick={() => fileRef.current?.click()}
                className="text-center p-6 cursor-pointer w-full h-full flex flex-col items-center justify-center hover:bg-[#080808]"
              >
                <FileUp className="w-5 h-5 text-[#888888] mb-2" strokeWidth={1.5} />
                <p className="text-xs text-[#EDEDED]">Click to select a single-face photo</p>
                <p className="text-[11px] text-[#555555] mt-1">JPG, PNG, or WebP</p>
              </div>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
                e.target.value = "";
              }}
            />
          </div>

          {/* Identity Fields */}
          {!existingIdentity && (
            <div className="space-y-3">
              <div>
                <label className="block font-mono-label text-[11px] uppercase tracking-[0.04em] text-[#888888] mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Elena Rostova"
                  className="w-full border border-[#222222] bg-[#000000] px-3 py-2 text-xs text-[#EDEDED] placeholder-[#555555] focus:border-[#333333] focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-mono-label text-[11px] uppercase tracking-[0.04em] text-[#888888] mb-1">
                  Role / Metadata
                </label>
                <input
                  type="text"
                  value={metadata}
                  onChange={(e) => setMetadata(e.target.value)}
                  placeholder="e.g. Engineering · Access Tier 2"
                  className="w-full border border-[#222222] bg-[#000000] px-3 py-2 text-xs text-[#EDEDED] placeholder-[#555555] focus:border-[#333333] focus:outline-none"
                />
              </div>
            </div>
          )}

          {error && (
            <div className="border border-[#F43F5E] bg-[rgba(244,63,94,0.12)] px-3 py-2 text-xs text-[#F43F5E]">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="border border-[#222222] bg-[#000000] px-3 py-1.5 text-xs text-[#888888] hover:text-[#EDEDED] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="bg-[#FFFFFF] text-[#000000] px-4 py-1.5 text-xs font-medium hover:bg-[#EDEDED] disabled:opacity-50 cursor-pointer"
            >
              {busy ? "Extracting Embedding..." : "Enroll Face"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
