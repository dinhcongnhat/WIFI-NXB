import { authenticatedFetch } from './api';

interface UploadOptions {
  signal?: AbortSignal;
  token?: string;
  folderId?: string;
  transport?: typeof fetch;
  wait?: (ms: number, signal?: AbortSignal) => Promise<void>;
  onProgress?: (percent: number) => void;
}
type Output = {url: string; type: 'image' | 'video'; key: string; name: string; size: number};

function aborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
}

function delay(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    aborted(signal);
    const stop = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
    signal?.addEventListener('abort', stop, {once: true});
  });
}

export async function retryMediaRequest<T>(request: () => Promise<T>, signal?: AbortSignal, wait = delay): Promise<T> {
  for (let i = 0; ; i++) {
    aborted(signal);
    try {
      const value = await request();
      aborted(signal);
      return value;
    } catch (error) {
      aborted(signal);
      const status = (error as {status?: number}).status;
      if (i >= 3 || (status && status < 500 && ![408, 429].includes(status))) throw error;
      await wait(400 * 2 ** i, signal);
    }
  }
}

async function requestMedia(path: string, init: RequestInit, options: UploadOptions) {
  const request = { ...init, signal: options.signal };
  const response = options.transport
    ? await options.transport(path, request)
    : await authenticatedFetch(path, request, options.token);
  const value = await response.json().catch(() => null);
  if (!response.ok || !value || value.success === false) {
    const fallback = response.status === 413 ? 'Tệp vượt quá giới hạn tải lên' :
      response.status === 401 ? 'Phiên đăng nhập đã hết hạn' : 'Máy chủ không nhận được tệp';
    throw Object.assign(new Error(value?.error || fallback + ' (HTTP ' + response.status + ').'), {status: response.status});
  }
  return value;
}

function output(data: Output): Output {
  if (!data || typeof data.url !== 'string' || !data.url.startsWith('/api/media/') || !['image', 'video'].includes(data.type))
    throw new Error('Máy chủ chưa xác nhận tệp đã tải lên.');
  return data;
}

/** Keep the direct request below the 55 MiB Next.js proxy buffer, including multipart overhead. */
export async function uploadEditorFile(file: File, options: UploadOptions = {}): Promise<Output> {
  const video = file.type.startsWith('video/') || /\.(mov|mp4|m4v|webm|ogv|ogg|mkv|avi)$/i.test(file.name);
  if (!file.size) throw new Error('Tệp trống. Hãy chọn tệp khác.');
  if (file.size > (video ? 1024 : 50) * 1024 * 1024)
    throw new Error(video ? 'Video tối đa 1 GB.' : 'Ảnh tối đa 50 MB.');
  if (file.size > 50 * 1024 * 1024 || /\.(heic|heif|mov|avi|mkv)$/i.test(file.name)) return uploadMedia(file, options);

  const body = new FormData();
  body.append('file', file);
  if (options.folderId) body.append('folderId', options.folderId);
  const result = await requestMedia('/api/upload', {method:'POST', body}, options);
  aborted(options.signal);
  options.onProgress?.(100);
  return output(result.data);
}

export async function uploadMedia(file: File, options: UploadOptions = {}): Promise<Output> {
  const { signal, folderId, onProgress, wait = delay } = options;
  aborted(signal);
  if (!globalThis.crypto?.subtle) throw new Error('Hãy mở CMS qua HTTPS để tải tệp lớn.');
  const post = (data: object) => ({method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)});
  // Session creation is not idempotent. Only retry parts and completion on the same session.
  let state = await requestMedia('/api/media/uploads', post({name:file.name, type:file.type, size:file.size, folderId}), options);
  if (typeof state.id !== 'string' || !/^[a-zA-Z0-9-]{1,100}$/.test(state.id)) throw new Error('Phiên tải lên không hợp lệ.');
  const path = '/api/media/uploads/' + state.id;
  const call = (url: string, init: RequestInit = {}) =>
    retryMediaRequest(() => requestMedia(url, init, options), signal, wait);
  let submitted = false;
  try {
    const partSize = Number(state.partSize);
    if (!Number.isSafeInteger(partSize) || partSize < 1 || partSize > 16 * 1024 * 1024)
      throw new Error('Kích thước phần tải lên không hợp lệ.');
    const count = Math.ceil(file.size / partSize);
    if (count > 10000) throw new Error('Tệp có quá nhiều phần.');
    const existing = new Set((state.parts || []).map((part: {number:number}) => part.number));
    for (let first = 0; first < count; first += 2) {
      const indices = [first, first + 1].filter(i => i < count && !existing.has(i + 1));
      const prepared = await Promise.all(indices.map(async index => {
        aborted(signal);
        const blob = file.slice(index * partSize, (index + 1) * partSize);
        const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
        const checksum = Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
        return {index, blob, checksum};
      }));
      await Promise.all(prepared.map(async ({index, blob, checksum}) => {
        await call(path + '/parts/' + (index + 1), {
          method:'PUT', headers:{'Content-Type':'application/octet-stream', 'X-Part-Sha256':checksum}, body:blob,
        });
        existing.add(index + 1);
        onProgress?.(Math.floor(100 * existing.size / count));
      }));
    }
    state = await call(path, post({action:'complete'}));
    submitted = true;
    const until = Date.now() + 31 * 60 * 1000;
    while (state.status !== 'ready') {
      aborted(signal);
      if (['failed','cancelled','expired'].includes(state.status))
        throw new Error(state.error || 'Không thể xử lý tệp.');
      if (Date.now() >= until) throw new Error('Tệp vẫn đang xử lý. Hãy kiểm tra lại trong thư viện.');
      await wait(2000, signal);
      state = await call(path);
    }
    aborted(signal);
    return output(state.data);
  } catch (error) {
    if (!submitted || signal?.aborted) {
      const cleanup = new AbortController();
      const timer = setTimeout(() => cleanup.abort(), 5000);
      await requestMedia(path, {method:'DELETE'}, {...options, signal:cleanup.signal})
        .catch(() => {}).finally(() => clearTimeout(timer));
    }
    throw error;
  }
}
