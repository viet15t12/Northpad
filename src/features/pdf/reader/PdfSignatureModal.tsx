// Hộp thoại chèn Chữ ký tay (vẽ trên canvas trong suốt) hoặc chọn ảnh PNG/JPG để dán lên trang PDF.

import { useRef, useState } from "react";
import { Eraser, ImagePlus, PenTool, X } from "lucide-react";
import { Button } from "@/components/ui/button";

interface PdfSignatureModalProps {
  onSelectDataUrl: (dataUrl: string) => void;
  onClose: () => void;
}

export function PdfSignatureModal({ onSelectDataUrl, onClose }: PdfSignatureModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [inkColor, setInkColor] = useState("#111827");
  const [hasStroke, setHasStroke] = useState(false);

  function getPos(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * e.currentTarget.width,
      y: ((e.clientY - rect.top) / rect.height) * e.currentTarget.height,
    };
  }

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const pos = getPos(e);
    drawingRef.current = true;
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    setHasStroke(true);
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const pos = getPos(e);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
  }

  function onPointerUp() {
    drawingRef.current = false;
  }

  function clearCanvas() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  }

  function confirmDrawnSignature() {
    const canvas = canvasRef.current;
    if (!canvas || !hasStroke) return;
    onSelectDataUrl(canvas.toDataURL("image/png"));
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        onSelectDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl border border-border bg-card p-4 text-card-foreground shadow-2xl"
      >
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <PenTool className="h-4 w-4 text-primary" />
            <span>Chèn chữ ký / hình ảnh</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted-foreground hover:bg-accent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mb-2 text-xs text-muted-foreground">
          Ký trực tiếp bên dưới (nền PNG trong suốt) hoặc chọn ảnh có sẵn, sau đó bấm lên vị trí
          muốn đặt trên trang PDF.
        </p>

        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">Màu mực:</span>
            {["#111827", "#1D4ED8", "#DC2626"].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setInkColor(c)}
                style={{ backgroundColor: c }}
                className={`h-4 w-4 rounded-full border ${
                  inkColor === c ? "scale-110 ring-2 ring-ring" : "border-black/20"
                }`}
              />
            ))}
          </div>
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={clearCanvas}>
            <Eraser className="h-3.5 w-3.5" />
            <span>Xoá nét</span>
          </Button>
        </div>

        <canvas
          ref={canvasRef}
          width={420}
          height={160}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          className="mb-3 w-full cursor-crosshair rounded-md border border-dashed border-input bg-white"
        />

        <div className="flex items-center justify-between gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent">
            <ImagePlus className="h-3.5 w-3.5" />
            <span>Chọn ảnh PNG/JPG…</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>

          <div className="flex items-center gap-1.5">
            <Button variant="ghost" size="sm" onClick={onClose}>
              Huỷ
            </Button>
            <Button size="sm" disabled={!hasStroke} onClick={confirmDrawnSignature}>
              Dùng chữ ký này
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

