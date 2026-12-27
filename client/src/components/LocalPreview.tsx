import { useEffect, useState, type ImgHTMLAttributes } from 'react';
import { localFetch } from '../services/session';

export function LocalPreview({ src, ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  const [image, setImage] = useState<{ key: string; url: string }>();
  useEffect(() => {
    if (!src) return;
    const controller = new AbortController();
    let url = '';
    void localFetch(src, { signal: controller.signal }).then(async response => {
      if (!response.ok) return;
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setImage({ key: src, url });
    }).catch(() => {});
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [src]);
  return <img {...props} src={image && image.key === src ? image.url : undefined} />;
}
