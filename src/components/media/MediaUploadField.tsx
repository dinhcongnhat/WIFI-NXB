'use client';
import React, { useEffect, useId, useRef, useState } from 'react';
import { FolderOpen, Upload, Link2, Trash2 } from 'lucide-react';
import { uploadEditorFile } from '@/lib/media-upload-client';
import { useUploadActivity } from './UploadActivity';
import { MediaPreview } from './MediaPreview';
import { MediaPicker } from './MediaPicker';

export interface MediaUploadFieldProps {
  label: string;
  value: string;
  onChange: (url: string) => void;
  accept?: string;
  defaultFolderId?: string;
  alwaysShowUrlInput?: boolean;
}

export function MediaUploadField({
  label,
  value,
  onChange,
  accept = 'image/*,video/*',
  defaultFolderId,
  alwaysShowUrlInput = false,
}: MediaUploadFieldProps) {
  const customUrlId = useId();
  const [local, setLocal] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [picker, setPicker] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(alwaysShowUrlInput);
  const [customUrl, setCustomUrl] = useState(value || '');
  const uploadRef = useRef<AbortController | null>(null);
  useUploadActivity(progress !== null);
  const sequence = useRef(0);

  useEffect(() => {
    setCustomUrl(value || '');
  }, [value]);

  useEffect(() => () => { sequence.current++; uploadRef.current?.abort(); }, []);
  useEffect(() => () => { if (local) URL.revokeObjectURL(local); }, [local]);

  async function upload(selected: File) {
    const current = ++sequence.current;
    uploadRef.current?.abort();
    setFile(selected);
    setError('');
    const controller = new AbortController();
    uploadRef.current = controller;
    setLocal(URL.createObjectURL(selected));
    setProgress(0);
    try {
      const data = await uploadEditorFile(selected, {
        signal: controller.signal,
        folderId: defaultFolderId,
        onProgress: percent => { if (current === sequence.current) setProgress(percent); },
      });
      if (current !== sequence.current) return;
      if (!accept.includes(data.type) && accept !== '*/*')
        throw new Error(`Trường này chỉ nhận định dạng ${accept}.`);
      await new Promise<void>((resolve, reject) => {
        const media = data.type === 'image' ? new Image() : document.createElement('video');
        const finish = (error?: Error) => {
          clearTimeout(timeout);
          controller.signal.removeEventListener('abort', cancel);
          media.onerror = media.onload = null;
          if (media instanceof HTMLVideoElement) media.onloadedmetadata = null;
          media.removeAttribute('src');
          if (error) reject(error);
          else resolve();
        };
        const cancel = () => finish(new Error('Đã hủy tải lên.'));
        const timeout = setTimeout(() => finish(new Error('Tệp đã tải lên nhưng chưa xem được. Hãy kiểm tra trong thư viện.')), 60000);
        controller.signal.addEventListener('abort', cancel, {once: true});
        media.onerror = () => finish(new Error('Tệp đã tải lên nhưng trình duyệt không đọc được. Hãy kiểm tra định dạng.'));
        if (media instanceof HTMLVideoElement) {
          media.preload = 'metadata';
          media.onloadedmetadata = () => finish();
        } else media.onload = () => finish();
        media.src = data.url;
      });
      if (current !== sequence.current) return;
      onChange(data.url);
      setLocal('');
      setFile(null);
    } catch (e) {
      if (current === sequence.current) {
        setLocal('');
        setError(e instanceof TypeError ? 'Mất kết nối khi tải lên. Vui lòng thử lại.' : (e as Error).message);
      }
    } finally {
      if (current === sequence.current) setProgress(null);
    }
  }

  return (
    <div className="cms-media-field min-w-0 max-w-full space-y-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
      <p className="text-xs font-semibold text-slate-800">{label}</p>
      <MediaPreview src={local || value} type={local && file?.type.startsWith('video/') ? 'video' : undefined} />
      {local && (
        <p className="text-xs text-slate-500">
          Xem trước cục bộ · lựa chọn cũ được giữ lại cho đến khi tải xong.
        </p>
      )}
      <div className="flex flex-wrap gap-1.5 items-center pt-1">
        <button
          type="button"
          className="rounded-lg border border-blue-600 bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs text-white font-semibold transition-colors shadow-xs"
          disabled={progress !== null}
          onClick={() => setPicker(true)}
        >
          <FolderOpen className="mr-1.5 inline h-3.5 w-3.5" />Chọn từ thư viện
        </button>
        <label className="inline-flex cursor-pointer rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors">
          <Upload className="mr-1.5 inline h-3.5 w-3.5" />Tải tệp lên
          <input
            aria-label={`Tải lên ${label}`}
            className="sr-only"
            type="file"
            accept={accept}
            disabled={progress !== null}
            onChange={(e) => {
              const next = e.target.files?.[0];
              if (next) void upload(next);
              e.target.value = '';
            }}
          />
        </label>
        {!alwaysShowUrlInput && (
          <button
            type="button"
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              showUrlInput
                ? 'bg-blue-50 border-blue-300 text-blue-700'
                : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
            }`}
            disabled={progress !== null}
            onClick={() => setShowUrlInput(!showUrlInput)}
            title="Nhập trực tiếp URL hình ảnh/video từ internet"
          >
            <Link2 className="mr-1.5 inline h-3.5 w-3.5" />Dán liên kết
          </button>
        )}
        {value && progress === null && (
          <button
            type="button"
            className="rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2.5 py-1.5 text-xs text-rose-600 font-medium transition-colors ml-auto"
            onClick={() => {
              sequence.current++;
              uploadRef.current?.abort();
              onChange('');
              setLocal('');
              setFile(null);
              setError('');
              setCustomUrl('');
              setProgress(null);
            }}
            title="Xóa ảnh/video hiện tại"
          >
            <Trash2 className="mr-1.5 inline h-3.5 w-3.5" />Gỡ khỏi mẫu
          </button>
        )}
      </div>

      {(showUrlInput || alwaysShowUrlInput) && (
        <div className="p-2.5 bg-blue-50/70 rounded-xl border border-blue-200 space-y-2">
          <label htmlFor={customUrlId} className="text-xs font-semibold text-blue-900 block">
            Đường dẫn ảnh hoặc video
          </label>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <input
              id={customUrlId}
              type="text"
              placeholder="https://... hoặc /nxb-templates/... hoặc /api/media/..."
              disabled={progress !== null}
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (customUrl.trim()) {
                    onChange(customUrl.trim());
                  }
                }
              }}
              className="min-w-0 flex-1 basis-32 px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono text-slate-800"
            />
            <button
              type="button"
              disabled={progress !== null}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors shrink-0"
              onClick={() => {
                if (customUrl.trim()) {
                  onChange(customUrl.trim());
                }
              }}
            >
              Áp dụng
            </button>
          </div>
          <p className="text-xs text-blue-700">
            Hỗ trợ link ảnh trực tiếp từ internet (https://...) hoặc đường dẫn từ thư viện hệ thống.
          </p>
        </div>
      )}
      {progress !== null && (
        <div role="status" className="space-y-1 pt-1">
          <progress max={100} value={progress || undefined} className="w-full h-1.5 accent-blue-600 rounded" />
          <div className="flex justify-between text-xs text-slate-500">
            <span>{progress === 100 ? 'Đang xử lý tệp…' : !progress ? 'Đang tải lên…' : `Đang tải lên ${progress}%`}</span>
            <button
              type="button"
              className="text-rose-600 hover:underline"
              onClick={() => {
                sequence.current++;
                uploadRef.current?.abort();
                setProgress(null);
                setLocal('');
                setError('Đã hủy tải lên. Lựa chọn cũ được giữ nguyên.');
              }}
            >
              Hủy
            </button>
          </div>
        </div>
      )}
      {error && (
        <div role="alert" className="text-xs text-rose-600 bg-rose-50 p-2 rounded-lg border border-rose-200">
          {error}{' '}
          {file && (
            <button type="button" className="underline font-medium ml-1" onClick={() => void upload(file)}>
              Thử lại
            </button>
          )}
        </div>
      )}
      {picker && (
        <MediaPicker
          accept={accept}
          initialFolder={defaultFolderId}
          onSelect={(url) => {
            setError('');
            setFile(null);
            onChange(url);
            setPicker(false);
          }}
          onClose={() => setPicker(false)}
        />
      )}
    </div>
  );
}
