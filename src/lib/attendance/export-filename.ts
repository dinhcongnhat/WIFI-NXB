/** Shared by the export response and browser download; no server dependencies. */
function safeFilename(value: string): string {
  return value.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f/\\:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '');
}

export function attendanceExportFilename(name: string, startTime: string | Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(startTime));
  const part = (type: string) => parts.find(p => p.type === type)!.value;
  const meeting = Array.from(safeFilename(name)).slice(0, 120).join('').trim() || 'Cuộc họp';
  return `Điểm danh - ${meeting} - ${part('year')}-${part('month')}-${part('day')}.xlsx`;
}

export function attendanceExportDisposition(filename: string): string {
  const ascii = filename.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .replace(/[^\x20-\x7e]|["\\]/g, '_');
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

export function asciiExportFilename(filename: string): string {
  const normalized = filename
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return normalized || 'Diem_danh.xlsx';
}

export function downloadFilename(disposition: string | null): string {
  const encoded = disposition?.match(/filename\*\s*=\s*UTF-8''([^;]+)/i)?.[1];
  if (encoded) {
    try { return safeFilename(decodeURIComponent(encoded.trim())) || 'Điểm danh.xlsx'; } catch { /* Try the ASCII fallback. */ }
  }
  const plain = disposition?.match(/(?:^|;)\s*filename\s*=\s*(?:"([^"]+)"|([^;]+))/i);
  return safeFilename(plain?.[1] || plain?.[2] || '') || 'Điểm danh.xlsx';
}
