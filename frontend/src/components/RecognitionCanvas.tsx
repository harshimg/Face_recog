"use client";

import { useEffect, useRef } from "react";
import type { FaceDetection } from "@/lib/types";

interface RecognitionCanvasProps {
  faces: FaceDetection[];
  mediaWidth: number;
  mediaHeight: number;
  mirrored?: boolean;
}

/**
 * Computes the rendered rectangle of an object-contain media element inside a container.
 */
function computeContainRect(
  containerW: number,
  containerH: number,
  mediaW: number,
  mediaH: number
) {
  if (containerW <= 0 || containerH <= 0 || mediaW <= 0 || mediaH <= 0) {
    return { x: 0, y: 0, width: containerW, height: containerH, scale: 1 };
  }
  const containerRatio = containerW / containerH;
  const mediaRatio = mediaW / mediaH;
  if (mediaRatio > containerRatio) {
    const width = containerW;
    const height = containerW / mediaRatio;
    return {
      x: 0,
      y: (containerH - height) / 2,
      width,
      height,
      scale: width / mediaW,
    };
  }
  const height = containerH;
  const width = containerH * mediaRatio;
  return {
    x: (containerW - width) / 2,
    y: 0,
    width,
    height,
    scale: height / mediaH,
  };
}

export function RecognitionCanvas({
  faces,
  mediaWidth,
  mediaHeight,
  mirrored = false,
}: RecognitionCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const parent = canvas.parentElement;
    if (!parent) return;

    const draw = () => {
      const rect = parent.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const cw = Math.max(1, Math.floor(rect.width));
      const ch = Math.max(1, Math.floor(rect.height));

      if (canvas.width !== Math.floor(cw * dpr) || canvas.height !== Math.floor(ch * dpr)) {
        canvas.width = Math.floor(cw * dpr);
        canvas.height = Math.floor(ch * dpr);
      }

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);

      if (!mediaWidth || !mediaHeight || faces.length === 0) return;

      const fit = computeContainRect(cw, ch, mediaWidth, mediaHeight);

      for (const face of faces) {
        const [rawX1, rawY1, rawX2, rawY2] = face.bbox;
        const x1Norm = mirrored ? mediaWidth - rawX2 : rawX1;
        const x2Norm = mirrored ? mediaWidth - rawX1 : rawX2;

        const x = fit.x + x1Norm * fit.scale;
        const y = fit.y + rawY1 * fit.scale;
        const w = Math.max(2, (x2Norm - x1Norm) * fit.scale);
        const h = Math.max(2, (rawY2 - rawY1) * fit.scale);

        const strokeColor = face.is_recognized ? "#10B981" : "#F43F5E";
        const fillTint = face.is_recognized
          ? "rgba(16, 185, 129, 0.08)"
          : "rgba(244, 63, 94, 0.08)";

        // Subtle fill
        ctx.fillStyle = fillTint;
        ctx.fillRect(x, y, w, h);

        // 1px full perimeter at 35% opacity
        ctx.save();
        ctx.globalAlpha = 0.38;
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, w, h);
        ctx.restore();

        // Tactical 1.5px corner brackets
        const corner = Math.min(14, Math.max(6, Math.min(w, h) * 0.22));
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        // Top-left
        ctx.moveTo(x, y + corner);
        ctx.lineTo(x, y);
        ctx.lineTo(x + corner, y);
        // Top-right
        ctx.moveTo(x + w - corner, y);
        ctx.lineTo(x + w, y);
        ctx.lineTo(x + w, y + corner);
        // Bottom-right
        ctx.moveTo(x + w, y + h - corner);
        ctx.lineTo(x + w, y + h);
        ctx.lineTo(x + w - corner, y + h);
        // Bottom-left
        ctx.moveTo(x + corner, y + h);
        ctx.lineTo(x, y + h);
        ctx.lineTo(x, y + h - corner);
        ctx.stroke();

        // Label tag
        const labelName = face.is_recognized ? face.name.toUpperCase() : "UNKNOWN";
        const labelText = `${labelName} · ${face.confidence.toFixed(1)}%`;

        ctx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
        const textMetrics = ctx.measureText(labelText);
        const padX = 6;
        const tagW = Math.ceil(textMetrics.width) + padX * 2;
        const tagH = 20;

        const tagX = Math.max(fit.x, Math.min(x, fit.x + fit.width - tagW));
        const tagY = y - tagH - 4 >= fit.y ? y - tagH - 4 : y + 4;

        ctx.fillStyle = "rgba(0, 0, 0, 0.88)";
        ctx.fillRect(tagX, tagY, tagW, tagH);

        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 1;
        ctx.strokeRect(tagX + 0.5, tagY + 0.5, tagW - 1, tagH - 1);

        ctx.fillStyle = "#EDEDED";
        ctx.textBaseline = "middle";
        ctx.fillText(labelText, tagX + padX, tagY + tagH / 2 + 0.5);
      }
    };

    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [faces, mediaWidth, mediaHeight, mirrored]);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 h-full w-full"
      aria-label="Face detection bounding box overlay"
    />
  );
}
