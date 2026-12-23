'use client';

import { authenticatedFetch, templateRequestError } from '@/lib/api';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toDocument, type TemplateDocumentV2 } from '@/lib/template-document';

export type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';
type Backup = { version: number; document: TemplateDocumentV2; updatedAt: number };

function readBackup(key: string, saved: string): Backup | null {
  try {
    const backup = JSON.parse(localStorage.getItem(key) || 'null');
    if (!Number.isSafeInteger(backup?.version) || !Number.isFinite(backup.updatedAt)) return null;
    if (JSON.stringify(backup.document) === saved) return null;
    return { ...backup, document: toDocument(backup.document) };
  } catch { return null; }
}

const conflict = 'Mẫu đã được cập nhật ở nơi khác. Tải bản nháp dự phòng trước khi mở lại bản trên máy chủ.';

export function useDraftSave(id: string, document: TemplateDocumentV2, initialVersion: number, uploading: boolean) {
  const key = 'cms-draft:' + id;
  const [state, setState] = useState<SaveState>('saved');
  const [error, setError] = useState('');
  const [backupError, setBackupError] = useState(false);
  const version = useRef(initialVersion);
  const latest = useRef(document);
  latest.current = document;
  const saved = useRef(JSON.stringify(document));
  const [backup, setBackup] = useState(() => readBackup(key, saved.current));
  const ownBackup = useRef<string | null>(null);
  const pending = useRef<Promise<void> | null>(null);
  const blocked = useRef(false);

  const clearBackup = useCallback(() => {
    try {
      // Another tab may have written a newer copy while this save was pending.
      if (ownBackup.current && localStorage.getItem(key) === ownBackup.current) localStorage.removeItem(key);
      ownBackup.current = null;
      setBackupError(false);
    } catch { /* The server copy has already been confirmed. */ }
  }, [key]);

  const storeBackup = useCallback(() => {
    try {
      const raw = JSON.stringify({version:version.current, document:latest.current, updatedAt:Date.now()});
      localStorage.setItem(key, raw);
      ownBackup.current = raw;
      setBackupError(false);
    } catch { setBackupError(true); }
  }, [key]);

  const flush = useCallback(async () => {
    if (pending.current) return pending.current;
    if (blocked.current) throw new Error(conflict);
    const persist = async () => {
      setError('');
      while (JSON.stringify(latest.current) !== saved.current) {
        const snapshot = JSON.stringify(latest.current);
        setState('saving');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 45000);
        const res = await authenticatedFetch('/api/templates/' + id, {
          method: 'PUT', credentials: 'include', headers: {'Content-Type':'application/json'},
          body: JSON.stringify({layoutJson:latest.current, expectedVersion:version.current}),
          signal: controller.signal,
        }).catch(reason => { clearTimeout(timer); throw reason; });
        const data = await res.json().catch(() => null).finally(() => clearTimeout(timer));
        if (res.status === 409) { blocked.current = true; throw new Error(conflict); }
        if (res.status === 401) throw new Error('Phiên đăng nhập đã hết hạn. Hãy tải bản nháp dự phòng trước khi đăng nhập lại.');
        if (!res.ok || !data?.success || !Number.isSafeInteger(data.data?.draftVersion)) {
          throw new Error(data?.error || templateRequestError(res.status));
        }
        version.current = data.data.draftVersion;
        saved.current = snapshot;
        if (JSON.stringify(latest.current) !== snapshot) storeBackup();
      }
      clearBackup();
      setState('saved');
    };
    pending.current = persist().catch(reason => {
      const message = reason instanceof TypeError || reason?.name === 'AbortError'
        ? 'Mất kết nối hoặc máy chủ phản hồi chậm. Hãy kiểm tra mạng và thử lưu lại.'
        : reason.message || 'Chưa lưu được bản nháp.';
      setState(blocked.current ? 'conflict' : 'error');
      setError(message);
      throw new Error(message);
    }).finally(() => { pending.current = null; });
    return pending.current;
  }, [id, clearBackup, storeBackup]);

  useEffect(() => {
    if (JSON.stringify(document) === saved.current && !pending.current) {
      if (!blocked.current) { setState('saved'); setError(''); clearBackup(); }
      return;
    }
    storeBackup();
    if (blocked.current || pending.current) return;
    setState('dirty');
    const timer = setTimeout(() => { void flush().catch(() => {}); }, 1500);
    return () => clearTimeout(timer);
  }, [document, flush, clearBackup, storeBackup]);

  useEffect(() => {
    function warn(e: BeforeUnloadEvent) {
      if (uploading || pending.current || JSON.stringify(latest.current) !== saved.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [uploading]);

  function dismissBackup() {
    try {
      if (JSON.parse(localStorage.getItem(key) || 'null')?.updatedAt === backup?.updatedAt) localStorage.removeItem(key);
    } catch { /* Storage may be disabled. */ }
    setBackup(null);
  }

  return {state, error, flush, version, backup, backupError, dismissBackup, markVersion: (n:number) => { version.current = n; }};
}
