"use client";

import { useState } from "react";
import { decodeImage } from "@/lib/barcodeRead";
import type { LabelDraft } from "@/lib/labelRead";
import { ui } from "@/lib/forms";

/** Draw the photo, upright, no wider or taller than `max` pixels. */
async function toCanvas(file: File, max: number) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return { canvas, ctx };
}

export async function readBarcodePhoto(file: File): Promise<string | null> {
  // Two sizes: shrinking can rescue a noisy shot, full size a small barcode.
  for (const max of [1600, 1000, 2600]) {
    const { canvas, ctx } = await toCanvas(file, max);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const gray = new Uint8Array(canvas.width * canvas.height);
    for (let i = 0; i < gray.length; i++) gray[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8;
    const code = decodeImage(gray, canvas.width, canvas.height);
    if (code) return code;
  }
  return null;
}

export async function readLabelPhoto(file: File): Promise<LabelDraft> {
  const { canvas } = await toCanvas(file, 1600);
  const image = canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
  const res = await fetch("/api/label", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image }) });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? "Label reading failed.");
  return body.draft;
}

/** A button that opens the iPhone camera, or the photo library. */
export function PhotoButton({ label, busy, onPhoto, library = false }: {
  label: string;
  busy: boolean;
  onPhoto: (f: File) => void;
  library?: boolean; // pick a saved picture instead of opening the camera
}) {
  const [key, setKey] = useState(0); // lets the same photo be picked twice
  return (
    <label className={`${ui.ghost} block cursor-pointer text-center ${busy ? "opacity-50" : ""}`}>
      {busy ? "Reading…" : label}
      <input
        key={key}
        type="file"
        accept="image/*"
        capture={library ? undefined : "environment"}
        className="sr-only"
        disabled={busy}
        onChange={(e) => {
          const f = e.target.files?.[0];
          setKey((k) => k + 1);
          if (f) onPhoto(f);
        }}
      />
    </label>
  );
}
