import { useEffect, useState } from 'react';
import type { Connection } from '../auth/client';

export function useApprovedImage(connection: Connection, key?: string) {
  const [image, setImage] = useState<{ key: string; url: string }>();
  useEffect(() => {
    if (!key) return;
    const request = new AbortController();
    let url: string | undefined;
    void connection.client.storage.from('mirona-approved-v2').download(key, {}, { signal: request.signal })
      .then(result => {
        if (request.signal.aborted || !result.data) return;
        url = URL.createObjectURL(result.data);
        setImage({ key, url });
      }, () => {});
    return () => { request.abort(); if (url) URL.revokeObjectURL(url); };
  }, [connection, key]);
  return image && image.key === key ? image.url : undefined;
}
