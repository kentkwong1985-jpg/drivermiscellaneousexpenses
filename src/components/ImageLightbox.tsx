import { useState } from 'react';
import { RotateCw, ZoomIn, ZoomOut, RotateCcw, X } from 'lucide-react';
import { AuthImage } from './AuthImage';

interface ImageLightboxProps {
  url: string | null;
  onClose: () => void;
}

export function ImageLightbox({ url, onClose }: ImageLightboxProps) {
  const [scale, setScale] = useState(1);
  const [rotation, setRotation] = useState(0);

  if (!url) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/90 flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label="憑證圖片放大檢視"
      onClick={onClose}
    >
      {/* Top Toolbar */}
      <div
        className="px-4 py-3 flex items-center justify-between bg-slate-900/80 border-b border-slate-800 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(3, +(s + 0.25).toFixed(2)))}
            className="min-h-[40px] px-3 py-1.5 flex items-center gap-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors"
          >
            <ZoomIn className="w-4 h-4" />
            <span>放大</span>
          </button>
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.5, +(s - 0.25).toFixed(2)))}
            className="min-h-[40px] px-3 py-1.5 flex items-center gap-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors"
          >
            <ZoomOut className="w-4 h-4" />
            <span>縮小</span>
          </button>
          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="min-h-[40px] px-3 py-1.5 flex items-center gap-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors"
          >
            <RotateCw className="w-4 h-4" />
            <span>旋轉 90°</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setScale(1);
              setRotation(0);
            }}
            className="min-h-[40px] px-3 py-1.5 flex items-center gap-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            <span>還原</span>
          </button>
          <span className="hidden sm:inline text-xs font-mono-tabular text-slate-400 ml-2">
            {Math.round(scale * 100)}% · {rotation}°
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="關閉大圖燈箱"
          className="min-h-[40px] min-w-[40px] flex items-center justify-center bg-slate-800 hover:bg-slate-700 rounded-lg"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Image Viewport */}
      <div
        className="flex-1 overflow-auto flex items-center justify-center p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="transition-transform duration-150 origin-center"
          style={{ transform: `scale(${scale}) rotate(${rotation}deg)` }}
        >
          <AuthImage
            src={url}
            alt="憑證原圖預覽"
            className="max-w-[85vw] max-h-[75vh] object-contain rounded-lg shadow-2xl"
          />
        </div>
      </div>
    </div>
  );
}
