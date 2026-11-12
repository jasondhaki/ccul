"use client";

import { useEffect, useRef, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { cn } from "@/lib/utils";

/** Passport photo 3.5 × 4.5 cm at 300 dpi ≈ 413 × 531 px. */
const PHOTO_W = 413;
const PHOTO_H = 531;
const SIGNATURE_MAX_W = 600;

type Mode = "photo" | "signature";

/** Re-encodes through a canvas: crops photos to passport aspect, flattens signatures on white. Also strips EXIF/GPS. */
async function normalise(source: CanvasImageSource, sw: number, sh: number, mode: Mode): Promise<Blob> {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  if (mode === "photo") {
    canvas.width = PHOTO_W;
    canvas.height = PHOTO_H;
    const target = PHOTO_W / PHOTO_H;
    const cropW = sw / sh > target ? sh * target : sw;
    const cropH = sw / sh > target ? sh : sw / target;
    ctx.drawImage(source, (sw - cropW) / 2, (sh - cropH) / 2, cropW, cropH, 0, 0, PHOTO_W, PHOTO_H);
  } else {
    const scale = Math.min(1, SIGNATURE_MAX_W / sw);
    canvas.width = Math.round(sw * scale);
    canvas.height = Math.round(sh * scale);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Encoding failed"))), mode === "photo" ? "image/jpeg" : "image/png", 0.9),
  );
}

export function ImageCapture({ mode, label, hint, value, onChange }: { mode: Mode; label: string; hint: string; value: Blob | null; onChange: (b: Blob | null) => void }) {
  const { t } = useLanguage();
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!value) return setPreview(null);
    const url = URL.createObjectURL(value);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [value]);

  useEffect(() => {
    if (videoRef.current && stream) videoRef.current.srcObject = stream;
    return () => stream?.getTracks().forEach((tr) => tr.stop());
  }, [stream]);

  async function startCamera() {
    setError(null);
    try {
      setStream(await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 } }, audio: false }));
    } catch {
      setError(t("enroll.cameraUnavailable"));
    }
  }

  async function capture() {
    const v = videoRef.current;
    if (!v) return;
    const blob = await normalise(v, v.videoWidth, v.videoHeight, mode);
    setStream(null);
    onChange(blob);
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const bitmap = await createImageBitmap(file);
      onChange(await normalise(bitmap, bitmap.width, bitmap.height, mode));
      bitmap.close();
    } catch {
      setError(t("validation.fileType"));
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const btn = "min-h-9 rounded-md border px-3 text-sm hover:bg-stone-50";
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{label}</p>
      <div className={cn("flex items-center justify-center overflow-hidden rounded-md border border-dashed bg-stone-50", mode === "photo" ? "aspect-[7/9] w-36" : "h-24 w-full max-w-sm")}>
        {stream ? (
          <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover" />
        ) : preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- local blob preview
          <img src={preview} alt={label} className="h-full w-full object-contain" />
        ) : (
          <span className="text-3xl text-stone-300">{mode === "photo" ? "👤" : "✍"}</span>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {stream ? (
          <button type="button" onClick={capture} className={cn(btn, "bg-blue-900 text-white hover:bg-blue-800")}>{t("enroll.capture")}</button>
        ) : (
          mode === "photo" && <button type="button" onClick={startCamera} className={btn}>📷 {value ? t("enroll.retake") : t("enroll.useCamera")}</button>
        )}
        <button type="button" onClick={() => fileRef.current?.click()} className={btn}>{t("enroll.chooseFile")}</button>
        {value && <button type="button" onClick={() => onChange(null)} className={cn(btn, "text-red-700")}>{t("enroll.clear")}</button>}
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => onFile(e.target.files?.[0])} />
      </div>
      <p className="text-xs text-stone-500">{hint}</p>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    </div>
  );
}
