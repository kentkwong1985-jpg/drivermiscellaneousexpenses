export interface CompressedImageResult {
  file: File;
  previewUrl: string;
  sizeBytes: number;
  width: number;
  height: number;
}

const MAX_DIMENSION = 1920;
const STRICT_MAX_BYTES = 1024 * 1024; // Strictly < 1MB (1024KB)

function loadImageElement(file: File): Promise<{ img: HTMLImageElement; objectUrl: string }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, objectUrl });
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('無法讀取此圖片檔案'));
    };
    img.src = objectUrl;
  });
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('圖片壓縮失敗'));
          return;
        }
        resolve(blob);
      },
      'image/jpeg',
      quality
    );
  });
}

export async function compressImageToJpeg(file: File): Promise<CompressedImageResult> {
  const { img, objectUrl } = await loadImageElement(file);

  try {
    let targetW = img.naturalWidth || img.width;
    let targetH = img.naturalHeight || img.height;

    const longest = Math.max(targetW, targetH);
    if (longest > MAX_DIMENSION) {
      const ratio = MAX_DIMENSION / longest;
      targetW = Math.max(1, Math.round(targetW * ratio));
      targetH = Math.max(1, Math.round(targetH * ratio));
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('瀏覽器不支援 Canvas 圖片處理');
    }

    let finalBlob: Blob | null = null;
    let currentW = targetW;
    let currentH = targetH;

    for (let scaleRound = 0; scaleRound < 4; scaleRound++) {
      canvas.width = currentW;
      canvas.height = currentH;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, currentW, currentH);
      ctx.drawImage(img, 0, 0, currentW, currentH);

      const qualities = [0.85, 0.72, 0.6, 0.48, 0.36, 0.25, 0.16];
      for (const q of qualities) {
        const blob = await canvasToJpegBlob(canvas, q);
        finalBlob = blob;
        if (blob.size < STRICT_MAX_BYTES) {
          break;
        }
      }

      if (finalBlob && finalBlob.size < STRICT_MAX_BYTES) {
        break;
      }

      currentW = Math.max(320, Math.round(currentW * 0.72));
      currentH = Math.max(320, Math.round(currentH * 0.72));
    }

    if (!finalBlob || finalBlob.size >= STRICT_MAX_BYTES) {
      throw new Error('圖片壓縮後仍超過 1MB，請改用較小尺寸的照片');
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'receipt';
    const compressedFile = new File([finalBlob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });

    return {
      file: compressedFile,
      previewUrl: URL.createObjectURL(compressedFile),
      sizeBytes: compressedFile.size,
      width: currentW,
      height: currentH,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}
