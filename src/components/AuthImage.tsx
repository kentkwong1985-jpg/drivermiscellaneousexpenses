import { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';
import { getAuthToken } from '../api/client';

interface AuthImageProps {
  src: string;
  alt: string;
  className?: string;
  onClick?: () => void;
}

export function AuthImage({ src, alt, className = '', onClick }: AuthImageProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setFailed(false);
    setObjectUrl(null);

    const token = getAuthToken();
    fetch(src, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((res) => {
        if (!res.ok) throw new Error('Image fetch failed');
        return res.blob();
      })
      .then((blob) => {
        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [src]);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-slate-100 text-slate-400 border border-slate-200 ${className}`}
      >
        <ImageOff className="w-5 h-5 mb-1" />
        <span className="text-xs">無法載入圖片</span>
      </div>
    );
  }

  if (!objectUrl) {
    return <div className={`bg-slate-100 animate-pulse border border-slate-200 ${className}`} />;
  }

  return (
    <img
      src={objectUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      onClick={onClick}
      className={className}
    />
  );
}
