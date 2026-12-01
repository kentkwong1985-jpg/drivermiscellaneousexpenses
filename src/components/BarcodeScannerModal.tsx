import { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { CameraOff, X, ScanBarcode } from 'lucide-react';

interface BarcodeScannerModalProps {
  open: boolean;
  onDetected: (code: string) => void;
  onClose: () => void;
}

export function BarcodeScannerModal({ open, onDetected, onClose }: BarcodeScannerModalProps) {
  const scannerId = useId().replace(/:/g, '_');
  const instanceRef = useRef<Html5Qrcode | null>(null);
  const [cameraError, setCameraError] = useState('');
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setCameraError('');
    setStarting(true);

    const containerId = `barcode-reader-${scannerId}`;
    const html5QrCode = new Html5Qrcode(containerId, {
      verbose: false,
      formatsToSupport: [
        Html5QrcodeSupportedFormats.CODE_128,
        Html5QrcodeSupportedFormats.CODE_39,
        Html5QrcodeSupportedFormats.EAN_13,
        Html5QrcodeSupportedFormats.QR_CODE,
      ],
    });
    instanceRef.current = html5QrCode;

    html5QrCode
      .start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 260, height: 150 },
          aspectRatio: 1.333,
        },
        (decodedText) => {
          if (cancelled) return;
          const cleaned = decodedText.replace(/\s+/g, '').toUpperCase();
          if (!cleaned) return;
          cancelled = true;
          html5QrCode
            .stop()
            .then(() => html5QrCode.clear())
            .catch(() => {})
            .finally(() => {
              onDetected(cleaned);
            });
        },
        () => {
          // Ignore per-frame decode misses while scanning
        }
      )
      .then(() => {
        if (!cancelled) setStarting(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setStarting(false);
        const msg = err instanceof Error ? err.message : String(err || '');
        if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('notallowed')) {
          setCameraError('瀏覽器未取得相機權限（可能是預覽環境或權限被拒絕），請關閉相機改為手動輸入單號。');
        } else if (msg.toLowerCase().includes('notfound') || msg.toLowerCase().includes('device')) {
          setCameraError('偵測不到可用的鏡頭裝置，請關閉視窗改為手動輸入配送單號。');
        } else {
          setCameraError('無法啟動鏡頭掃描（可能是環境不支援或相機被占用），請改為手動輸入配送單號。');
        }
      });

    return () => {
      cancelled = true;
      const qr = instanceRef.current;
      instanceRef.current = null;
      if (qr) {
        if (qr.isScanning) {
          qr.stop()
            .then(() => qr.clear())
            .catch(() => {});
        } else {
          try {
            qr.clear();
          } catch {
            // ignore
          }
        }
      }
    };
  }, [open, scannerId, onDetected]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="掃描配送單條碼"
    >
      <div className="w-full max-w-md bg-white rounded-2xl overflow-hidden border border-slate-200">
        <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
            <ScanBarcode className="w-5 h-5 text-blue-700" />
            <span>掃描配送單條碼</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉掃描並手動輸入"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          {cameraError ? (
            <div className="py-8 px-4 text-center bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
                <CameraOff className="w-6 h-6" />
              </div>
              <div className="text-sm font-medium text-slate-900">無法開啟鏡頭掃描</div>
              <p className="text-xs text-slate-600 leading-relaxed">{cameraError}</p>
            </div>
          ) : (
            <div className="relative rounded-xl overflow-hidden bg-slate-900 min-h-[260px] flex items-center justify-center">
              <div id={`barcode-reader-${scannerId}`} className="w-full" />
              {/* Targeting guide overlay */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-[260px] h-[150px] border-2 border-blue-400 rounded-lg shadow-[0_0_0_9999px_rgba(15,23,42,0.35)]" />
              </div>
              {starting && (
                <div className="absolute inset-0 bg-slate-900/80 flex items-center justify-center text-xs text-white">
                  正在啟動相機鏡頭...
                </div>
              )}
            </div>
          )}

          <p className="text-xs text-slate-500 text-center">
            支援 Code 128、Code 39、EAN-13 條碼及 QR Code。若條碼破損或無法對焦，可隨時改為手動輸入。
          </p>

          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[48px] px-4 py-3 text-sm font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
          >
            關閉相機，改為手動輸入
          </button>
        </div>
      </div>
    </div>
  );
}
