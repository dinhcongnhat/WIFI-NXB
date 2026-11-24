'use client';
import { useCallback, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { MediaLibrary, MediaUploadField } from '@/components/media';
import type { MediaFolderItem } from '@/components/media/MediaPicker';
import { PageHeader } from '@/components/ui/operations';

export default function MediaPage() {
  const { canOperate } = useAuth();
  const [latest, setLatest] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [activeFolderId, setActiveFolderId] = useState<string>('all');
  const [activeFolderName, setActiveFolderName] = useState<string>('Tất cả thư mục');

  const handleFolderChange = useCallback((folderId: string, folders: MediaFolderItem[]) => {
    setActiveFolderId(folderId);
    if (folderId === 'all') {
      setActiveFolderName('Tất cả thư mục');
    } else if (folderId === 'uncategorized') {
      setActiveFolderName('Chưa phân loại');
    } else {
      const match = folders.find((f) => f.id === folderId);
      setActiveFolderName(match ? match.name : folderId);
    }
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Thư viện"
        title="Thư viện Tài nguyên & Media"
        description="Ảnh, banner, logo và video theo thư mục. Tài nguyên đang dùng trong mẫu được khóa xóa."
      />
      {canOperate && (
        <MediaUploadField
          label={`Tải tài nguyên mới lên thư mục: ${activeFolderName} (Tối đa 50MB cho ảnh, 1GB cho video)`}
          value={latest}
          defaultFolderId={
            activeFolderId !== 'all' && activeFolderId !== 'uncategorized' ? activeFolderId : undefined
          }
          onChange={(url) => {
            setLatest(url);
            setRefresh((value) => value + 1);
          }}
        />
      )}
      <MediaLibrary
        refresh={refresh}
        allowDelete={canOperate}
        onFolderChange={handleFolderChange}
      />
    </div>
  );
}
