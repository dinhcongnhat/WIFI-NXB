import {validateStudioPresentation} from './puck/studio-types';
import { isSafeMediaKey } from './media';
import { createDefaultTemplateConfig, isTemplateConfig, type TemplateConfig, type TemplateElement, type BackgroundConfig } from '@/types';
import { validateGateElementConfig } from './cms/gate-styling';
import {validateConnectCountdown,DEFAULT_COUNTDOWN_SECONDS,DEFAULT_COUNTDOWN_TEXT} from './connect-countdown';
export * from './cms/gate-styling';

export type DeviceVariant = 'mobile' | 'tablet' | 'desktop';
export type RenderMode = 'edit' | 'simulate' | 'live';
export type GateScreenId = 'video_gate' | 'attendance_gate' | 'announcement';
export type ScreenId = 'portal' | GateScreenId;
export type PreviewTarget = ScreenId | 'flow';
export const GATE_SCREENS: GateScreenId[] = ['video_gate', 'attendance_gate', 'announcement'];
export const SCREEN_LABELS: Record<ScreenId, string> = { portal: 'Trang kết nối', video_gate: 'Video Gate', attendance_gate: 'Điểm danh họp', announcement: 'Thông báo' };
export interface Viewport { width: number; height: number }
export const DEVICES: Record<DeviceVariant, { label: string; presets: Viewport[] }> = {
  mobile: {
    label: 'Mobile',
    presets: [
      { width: 390, height: 844 },
      { width: 412, height: 915 },
      { width: 375, height: 667 },
    ],
  },
  tablet: {
    label: 'Tablet',
    presets: [
      { width: 768, height: 1024 },
      { width: 820, height: 1180 },
      { width: 1024, height: 768 },
    ],
  },
  desktop: {
    label: 'PC',
    presets: [
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
      { width: 1366, height: 768 },
    ],
  },
};
export const DEVICE_KEYS = Object.keys(DEVICES) as DeviceVariant[];
export type MediaRef = { kind: 'object'; key: string } | { kind: 'external'; url: string };
export interface DecorationElement {
  id: string;
  type: 'container' | 'divider' | 'shape';
  enabled: boolean;
  color: string;
  borderRadius: string;
  gradient?: string;
  backgroundImage?: string;
  backgroundSize?: 'cover' | 'contain' | 'fill' | 'repeat';
  backgroundPosition?: string;
  opacity?: number;
  backdropBlur?: number;
  borderWidth?: number | string;
  borderStyle?: 'none' | 'solid' | 'dashed' | 'dotted' | 'double' | 'glass';
  borderColor?: string;
  shadow?: 'none' | 'sm' | 'soft' | 'md' | 'medium' | 'lg' | 'strong' | 'xl' | 'glow';
  shapeVariant?: 'rectangle' | 'circle' | 'pill' | 'arch';
  dividerStyle?: 'solid' | 'dashed' | 'dotted' | 'gradient-fade';
  thickness?: number;
  widthPercent?: number;
}
export interface FlowContentElement { id: string; type: 'flow_content'; enabled: boolean; screen: GateScreenId }
export type NodeElement = TemplateElement | DecorationElement | FlowContentElement;
export interface NodeLayout { x: number; y: number; width: number; height: number; rotation: number }
export interface DesignNode {
  id: string; name: string; element: NodeElement; layout: NodeLayout; locked: boolean; hidden: boolean;
  contentId?: string;
  /** Group children use this unscaled coordinate system. */
  group?: { width: number; height: number };
  media: Record<string, MediaRef>; children?: DesignNode[];
  /** Optional grid placement in flow sections; freeform retains its pixel layout. */
  grid?: { column: number; row: number; columnSpan?: number; rowSpan?: number };
}
export interface DesignSection {
  id: string; name: string; mode: 'flow' | 'freeform'; width: number; height: number;
  heightMode?: 'content' | 'fixed';
  gap: number; padding: number; paddingX?: number; paddingY?: number;
  columns: number; align: 'start' | 'center' | 'end'; background: string;
  gradient?: string; backgroundImage?: string;
  backgroundSize?: 'cover' | 'contain' | 'fill' | 'repeat';
  backgroundPosition?: string;
  bgOpacity?: number; backdropBlur?: number;
  borderRadius?: string; borderWidth?: number; borderStyle?: 'none' | 'solid' | 'dashed' | 'glass';
  borderColor?: string; shadow?: 'none' | 'sm' | 'md' | 'lg' | 'xl' | 'glow';
  maxWidth?: number;
  locked: boolean; hidden: boolean; nodes: DesignNode[];
}
export interface DesignSurface {
  background: BackgroundConfig & { focalX: number; focalY: number; color: string; pagePadding?: string };
  backgroundMedia: Record<string, MediaRef>; sections: DesignSection[];
}

export const STUDIO_FONT_FAMILIES: { label: string; value: string; sample: string }[] = [
  { label: 'Inter (Hiện đại - Mặc định)', value: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif", sample: 'Aa Tiếng Việt chuẩn' },
  { label: 'Be Vietnam / Jakarta (Trẻ trung)', value: "'Be Vietnam Pro', 'Plus Jakarta Sans', 'Inter', sans-serif", sample: 'Aa Mượt mà, Năng động' },
  { label: 'Playfair / Georgia (Sang trọng - Serif)', value: "'Playfair Display', Georgia, 'Times New Roman', serif", sample: 'Aa Khách sạn & Resort' },
  { label: 'Merriweather (Báo chí - Editorial)', value: "'Merriweather', Georgia, serif", sample: 'Aa Tinh tế, Chuyên nghiệp' },
  { label: 'Montserrat (Mạnh mẽ - Sự kiện)', value: "'Montserrat', 'Segoe UI', system-ui, sans-serif", sample: 'AA TIÊU ĐỀ ẤN TƯỢNG' },
  { label: 'JetBrains Mono (Kỹ thuật số / Code)', value: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace", sample: '01 WIFI_PORTAL_PRO' },
];

export const STUDIO_GRADIENT_PRESETS: { label: string; value: string; from: string; to: string }[] = [
  { label: 'NXB Sự Thật (Đỏ Cờ & Vàng Sao)', value: 'linear-gradient(135deg, #450a0a 0%, #991b1b 55%, #b45309 100%)', from: '#991b1b', to: '#b45309' },
  { label: 'Ocean Blue', value: 'linear-gradient(135deg, #1e3a8a 0%, #2563eb 50%, #0ea5e9 100%)', from: '#2563eb', to: '#0ea5e9' },
  { label: 'Midnight Institutional', value: 'linear-gradient(160deg, #0f172a 0%, #1e293b 55%, #1d4ed8 100%)', from: '#0f172a', to: '#1d4ed8' },
  { label: 'Emerald Resort', value: 'linear-gradient(135deg, #064e3b 0%, #059669 60%, #34d399 100%)', from: '#059669', to: '#34d399' },
  { label: 'Luxury Gold', value: 'linear-gradient(135deg, #1c1917 0%, #78350f 55%, #d97706 100%)', from: '#78350f', to: '#d97706' },
  { label: 'Sunset Hospitality', value: 'linear-gradient(135deg, #7c2d12 0%, #ea580c 50%, #f59e0b 100%)', from: '#ea580c', to: '#f59e0b' },
  { label: 'Crimson Event', value: 'linear-gradient(135deg, #881337 0%, #e11d48 55%, #fb7185 100%)', from: '#e11d48', to: '#fb7185' },
  { label: 'Warm Parchment (Sáng)', value: 'linear-gradient(180deg, #fffbeb 0%, #fef3c7 50%, #fde68a 100%)', from: '#fffbeb', to: '#fde68a' },
  { label: 'Cloud Slate (Sáng)', value: 'linear-gradient(180deg, #f8fafc 0%, #e2e8f0 100%)', from: '#f8fafc', to: '#e2e8f0' },
];

export const STUDIO_BRAND_PALETTES: { name: string; colors: string[] }[] = [
  { name: 'NXB Chính trị quốc gia Sự thật', colors: ['#b91c1c', '#d97706', '#fffbeb', '#1e293b', '#ffffff'] },
  { name: 'Doanh nghiệp Chuẩn (Institutional)', colors: ['#2563eb', '#0f172a', '#ffffff', '#10b981', '#f59e0b'] },
  { name: 'Khách sạn & Resort (Luxury Gold)', colors: ['#d97706', '#1c1917', '#fafaf9', '#a8a29e', '#fef3c7'] },
  { name: 'Sinh thái & Nghỉ dưỡng (Emerald)', colors: ['#059669', '#064e3b', '#ecfdf5', '#34d399', '#f59e0b'] },
  { name: 'Ẩm thực & Cafe (Warm Terracotta)', colors: ['#ea580c', '#292524', '#fff7ed', '#f59e0b', '#dc2626'] },
  { name: 'Sự kiện & Hội nghị (Royal Red)', colors: ['#e11d48', '#0f172a', '#ffffff', '#fbbf24', '#38bdf8'] },
];
export interface DesignVariant extends DesignSurface {
  viewport: Viewport;
  flow: { videoGate?: DesignNode; announcement?: DesignNode; attendanceGate?: DesignNode };
  screens?: Partial<Record<GateScreenId, DesignSurface>>;
}
export interface TemplateDocumentV2 {
  deviceSync?: 'off' | 'content' | 'content-style';
  schemaVersion: 2; variants: Record<DeviceVariant, DesignVariant>; brandColors: string[];
}
export interface DocumentIssue { severity: 'error' | 'warning'; message: string; nodeId?: string; variant?: DeviceVariant }
export function clone<T>(value: T): T { return JSON.parse(JSON.stringify(value)); }
export function uid(): string { return globalThis.crypto?.randomUUID?.() || `node-${Date.now()}-${Math.random().toString(36).slice(2)}`; }
export function variantForWidth(width: number): DeviceVariant { return width < 768 ? 'mobile' : width < 1200 ? 'tablet' : 'desktop'; }
export function mediaRef(url: string): MediaRef | undefined {
  if (!url) return undefined;
  if (url.startsWith('/api/media/')) {
    try { const key = url.slice(11).split('/').map(decodeURIComponent).join('/'); return isSafeMediaKey(key) ? { kind: 'object', key } : undefined; } catch { return undefined; }
  }
  return { kind: 'external', url };
}
export function mediaUrl(ref?: MediaRef): string {
  return !ref || !validMediaRef(ref) ? '' : ref.kind === 'object' ? `/api/media/${ref.key.split('/').map(encodeURIComponent).join('/')}` : ref.url;
}
export const MEDIA_FIELDS = ['src', 'srcDesktop', 'poster', 'videoUrl', 'imageUrl', 'imageSrc', 'backgroundImage'];
export function materializeElement(node: DesignNode): NodeElement {
  const element = clone(node.element) as unknown as Record<string, unknown>;
  for (const [field, ref] of Object.entries(node.media)) element[field] = mediaUrl(ref);
  return element as unknown as NodeElement;
}
export function setNodeMedia(node: DesignNode, field: string, url: string) {
  const ref = mediaRef(url);
  if (ref) node.media[field] = ref; else delete node.media[field];
  (node.element as unknown as Record<string, unknown>)[field] = url;
}
export const COMPONENT_LABELS: Record<NodeElement['type'], string> = {
  logo: 'Logo', title: 'Tiêu đề', description: 'Mô tả', image: 'Hình ảnh', image_slider: 'Slider ảnh', video: 'Video',
  connect_button: 'Nút kết nối', attendance_gate: 'Điểm danh họp', video_gate: 'Video Gate', announcement: 'Thông báo', spacer: 'Khoảng trắng', container: 'Container', divider: 'Đường phân cách', shape: 'Hình khối', flow_content: 'Nội dung chức năng',
};
export function createNode(type: NodeElement['type'], viewportWidth?: number): DesignNode {
  const id = uid(); const base = { id, type, enabled: true };
  const targetW = viewportWidth
    ? viewportWidth >= 1200 ? 520 : viewportWidth >= 768 ? 480 : Math.min(340, viewportWidth - 32)
    : 340;
  let element: NodeElement;
  let layoutHeight = 160;
  let layoutWidth = targetW;

  switch (type) {
    case 'flow_content':
      element = { ...base, type, screen: 'announcement' };
      layoutHeight = 340;
      break;
    case 'logo':
      element = { ...base, type, src: '', width: '140px', position: 'center' };
      layoutWidth = 160;
      layoutHeight = 80;
      break;
    case 'title':
      element = { ...base, type, content: 'Chào mừng bạn đến với Wi-Fi', color: '#ffffff', fontSize: '26px', align: 'center' };
      layoutHeight = 48;
      break;
    case 'description':
      element = { ...base, type, content: 'Kết nối WiFi tốc độ cao hoàn toàn miễn phí.', color: '#ffffff', fontSize: '15px' };
      layoutHeight = 36;
      break;
    case 'image':
      element = { ...base, type, src: '', alt: '', width: '100%', height: '100%', borderRadius: '12px', objectFit: 'cover', zoom: 1, posX: 0, posY: 0, shadow: 'md' };
      layoutHeight = Math.round(targetW * 9 / 16);
      break;
    case 'image_slider':
      element = { ...base, type, images: [], height: `${Math.round(targetW * 9 / 16)}px`, borderRadius: '12px', objectFit: 'cover', autoplay: true, interval: 4, shadow: 'md' };
      layoutHeight = Math.round(targetW * 9 / 16);
      break;
    case 'video':
      element = { ...base, type, src: '', autoplay: true, muted: true, loop: true, controls: true, poster: '', aspectRatio: '16:9', frameWidth: '100%', shadow: 'md' };
      layoutHeight = Math.round(targetW * 9 / 16);
      break;
    case 'connect_button':
      element = { ...base, type, text: 'Kết nối WiFi ngay', color: '#ffffff', bgColor: '#2563eb', radius: '14px', buttonWidth: '100%', showPhone: false, phonePlaceholder: 'Nhập số điện thoại nhận ưu đãi', termsText: 'Bằng việc kết nối, bạn đồng ý với Điều khoản dịch vụ.', requireConfirm: false, countdownEnabled:false,countdownSeconds:DEFAULT_COUNTDOWN_SECONDS,countdownText:DEFAULT_COUNTDOWN_TEXT, buttonStyle: 'solid', buttonEffect: 'none', buttonIcon: 'wifi', shadow: 'sm' };
      layoutHeight = 56;
      break;
    case 'attendance_gate':
      element = {
        ...base,
        type,
        dialogTitle: 'Điểm danh cuộc họp',
        dialogMessage: 'Vui lòng nhập Họ tên và Phòng ban để hoàn tất điểm danh và kết nối WiFi.',
        nameLabel: 'Họ và tên',
        namePlaceholder: 'VD: Nguyễn Văn A',
        departmentLabel: 'Phòng ban / Đơn vị',
        departmentPlaceholder: 'VD: Ban Biên tập Chính trị',
        buttonText: 'Xác nhận điểm danh & Kết nối',
        dialogTheme: 'luxury_gold',
        dialogSize: 'normal',
        borderRadius: '24px',
        overlayBlur: 'blur(10px)',
        shadow: 'glow',
        successMessage: 'Điểm danh thành công! Đang cấp quyền truy cập Internet...',
      };
      layoutHeight = 360;
      break;
    case 'video_gate':
      element = { ...base, type, videoUrl: '', skipAfter: 5, poster: '', aspectRatio: 'auto', objectFit: 'contain', objectPosition: 'center center', frameWidth: '100%', dialogTitle: 'Xem video để kết nối WiFi', dialogMessage: 'Vui lòng xem video ngắn trước khi truy cập WiFi tốc độ cao.', buttonText: 'Tiếp tục kết nối WiFi', muted: true };
      layoutHeight = 320;
      break;
    case 'announcement':
      element = { ...base, type, title: 'Thông báo & Ưu đãi đặc biệt', message: 'Nhận ngay ưu đãi hấp dẫn khi kết nối hôm nay.', bgColor: '#ffffff', buttonText: 'Tiếp tục truy cập', buttonBgColor: '#2563eb', buttonTextColor: '#ffffff', skipAfter: 0, borderRadius: '16px' };
      layoutHeight = 280;
      break;
    case 'spacer':
      element = { ...base, type, height: '24px' };
      layoutHeight = 24;
      break;
    case 'container':
      element = {
        ...base,
        type: 'container',
        color: 'rgba(255,255,255,0.08)',
        borderRadius: '16px',
        borderStyle: 'solid',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.22)',
        backdropBlur: 8,
        shadow: 'sm',
      };
      layoutHeight = 180;
      break;
    case 'divider':
      element = {
        ...base,
        type: 'divider',
        color: 'rgba(255,255,255,0.3)',
        borderRadius: '2px',
        borderStyle: 'solid',
      };
      layoutHeight = 16;
      break;
    case 'shape':
      element = {
        ...base,
        type: 'shape',
        color: '#2563eb',
        borderRadius: '12px',
        shadow: 'sm',
      };
      layoutWidth = 120;
      layoutHeight = 120;
      break;
    default:
      element = { ...base, type: type as 'container' | 'divider' | 'shape', color: type === 'divider' ? '#cbd5e1' : '#2563eb', borderRadius: '8px' };
      layoutHeight = type === 'divider' ? 2 : 80;
  }
  return {
    id,
    name: COMPONENT_LABELS[type],
    element,
    layout: {
      x: 24,
      y: 24,
      width: layoutWidth,
      height: layoutHeight,
      rotation: 0,
    },
    locked: false,
    hidden: false,
    media: {},
    ...(type === 'container' ? { children: [] } : {}),
  };
}
export function createSection(viewport: Viewport, mode: DesignSection['mode'] = 'flow'): DesignSection {
  return { id: uid(), name: mode === 'flow' ? 'Section responsive' : 'Section tự do', mode, ...viewport, gap: 16, padding: 24, columns: 1, align: 'center', background: 'transparent', locked: false, hidden: false, nodes: [] };
}
function migrateElement(el: TemplateElement, device: DeviceVariant, viewport: Viewport): DesignNode {
  const element = clone(el) as unknown as Record<string, unknown>;
  if (device !== 'mobile') {
    for (const key of Object.keys(element)) if (key.endsWith('Desktop') && element[key]) element[key.slice(0, -7)] = element[key];
  }
  for (const key of Object.keys(element)) if (key.endsWith('Desktop')) delete element[key];
  const cp = element.canvasPosition as { x: number; y: number } | undefined;
  delete element.canvasPosition;
  const targetW = viewport.width >= 1200 ? 520 : viewport.width >= 768 ? 480 : Math.min(340, viewport.width - 32);
  const node = createNode(el.type, viewport.width);
  node.id = el.id;
  node.name = COMPONENT_LABELS[el.type];
  node.element = element as unknown as TemplateElement;
  node.hidden = !el.enabled;
  const width = typeof element.width === 'string' && element.width.endsWith('px') ? parseFloat(element.width) : targetW;
  node.layout.width = width;
  if (cp) { node.layout.x = cp.x / 100 * viewport.width - width / 2; node.layout.y = cp.y / 100 * viewport.height - node.layout.height / 2; }
  for (const field of MEDIA_FIELDS) if (typeof element[field] === 'string' && element[field]) setNodeMedia(node, field, element[field] as string);
  return node;
}
export function toDocument(value: unknown): TemplateDocumentV2 {
  if (isTemplateDocumentV2(value)) return ensureScreens(clone(value));
  if (!isTemplateConfig(value) || !Array.isArray(value.elements)) throw new Error('Định dạng mẫu cũ chưa được hỗ trợ. Dữ liệu gốc được giữ nguyên.');
  const variants = {} as Record<DeviceVariant, DesignVariant>;
  for (const device of DEVICE_KEYS) {
    const viewport = clone(DEVICES[device].presets[0]); const bg = value.background;
    const image = device === 'mobile' ? bg.imageMobile || bg.imageDesktop : bg.imageDesktop || bg.imageMobile;
    const video = device === 'mobile' ? bg.videoMobile || bg.videoDesktop : bg.videoDesktop || bg.videoMobile;
    const normal = createSection(viewport); normal.padding = parseFloat(bg.padding) || 0;
    const free = createSection(viewport, 'freeform'); free.name = 'Vị trí canvas cũ';
    const flow: DesignVariant['flow'] = {};
    for (const element of value.elements) {
      if (!(element.type in COMPONENT_LABELS)) throw new Error(`Thành phần cũ chưa hỗ trợ: ${element.type}`);
      const node = migrateElement(element, device, viewport);
      if (element.type === 'video_gate') flow.videoGate = node;
      else if (element.type === 'announcement') flow.announcement = node;
      else if (element.type === 'attendance_gate') flow.attendanceGate = node;
      else if ('canvasPosition' in element && element.canvasPosition) free.nodes.push(node);
      else normal.nodes.push(node);
    }
    variants[device] = { viewport, background: { ...clone(bg), imageMobile: '', imageDesktop: '', videoMobile: '', videoDesktop: '', padding: '0px', focalX: 50, focalY: 50, color: '#0f172a' }, backgroundMedia: { ...(image ? { image: mediaRef(image)! } : {}), ...(video ? { video: mediaRef(video)! } : {}) }, sections: [...(normal.nodes.length || !free.nodes.length ? [normal] : []), ...(free.nodes.length ? [free] : [])], flow };
  }
  return ensureScreens({ schemaVersion: 2, variants, brandColors: ['#2563eb', '#0f172a', '#ffffff', '#10b981', '#f59e0b'] });
}
export function createDocument(): TemplateDocumentV2 { return toDocument(createDefaultTemplateConfig()); }
export function isTemplateDocumentV2(value: unknown): value is TemplateDocumentV2 {
  return !!value && typeof value === 'object' && (value as TemplateDocumentV2).schemaVersion === 2 && !!(value as TemplateDocumentV2).variants;
}
export function findNode(nodes: DesignNode[], id: string): DesignNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const child = findNode(node.children || [], id);
    if (child) return child;
  }
}
/** Returns the actual sibling array so nested layer operations retain their parent. */
export function nodeSiblings(nodes: DesignNode[], id: string): DesignNode[] | undefined {
  if (nodes.some(node => node.id === id)) return nodes;
  for (const node of nodes) {
    const siblings = node.children && nodeSiblings(node.children, id);
    if (siblings) return siblings;
  }
}
export function flowKey(screen: GateScreenId): keyof DesignVariant['flow'] {
  return screen === 'video_gate' ? 'videoGate' : screen === 'attendance_gate' ? 'attendanceGate' : 'announcement';
}
export function flowNode(variant: DesignVariant, screen: GateScreenId): DesignNode | undefined {
  return variant.flow[flowKey(screen)] || variant.sections.flatMap(s => flattenNodes(s.nodes)).find(n => n.element.type === screen);
}
export function flattenNodes(nodes: DesignNode[]): DesignNode[] {
  return nodes.flatMap(n => [n, ...flattenNodes(n.children || [])]);
}
export function visibleNodes(nodes: DesignNode[]): DesignNode[] {
  return nodes.filter(n => !n.hidden && n.element.enabled).flatMap(n => [n, ...visibleNodes(n.children || [])]);
}
export function screenSurface(variant: DesignVariant, screen: ScreenId): DesignSurface {
  if (screen === 'portal') return variant;
  const surface = variant.screens?.[screen];
  if (surface) return surface;
  return createScreenSurface(variant, screen);
}
export function createScreenSurface(variant: DesignVariant, screen: GateScreenId): DesignSurface {
  const section = createSection(variant.viewport);
  section.name = SCREEN_LABELS[screen];
  const core = createNode('flow_content', variant.viewport.width);
  core.element = { id: core.id, type: 'flow_content', enabled: true, screen };
  core.name = SCREEN_LABELS[screen];
  core.layout.height = screen === 'attendance_gate' ? 420 : screen === 'video_gate' ? 440 : 340;
  section.nodes = [core];
  return { background: { ...clone(variant.background), color: '#f8fafc', overlayOpacity: 0 }, backgroundMedia: {}, sections: [section] };
}
/** Canonicalize an editable copy only; never call on a stored immutable snapshot. */
export function ensureScreens(document: TemplateDocumentV2): TemplateDocumentV2 {
  for (const device of DEVICE_KEYS) {
    const variant = document.variants[device];
    if (!variant || !variant.viewport || !Array.isArray(variant.sections) || !variant.flow || !variant.background) throw new Error('Cấu trúc mẫu không hợp lệ. Dữ liệu gốc được giữ nguyên.');
    const removeGates = (nodes: DesignNode[]): DesignNode[] => nodes.filter(node => {
      if (GATE_SCREENS.includes(node.element.type as GateScreenId)) {
        const key = flowKey(node.element.type as GateScreenId);
        if (!variant.flow[key]) variant.flow[key] = clone(node);
        return false;
      }
      if (node.children) node.children = removeGates(node.children);
      return true;
    });
    variant.sections.forEach(section => { section.nodes = removeGates(section.nodes); });
    variant.screens ||= {};
    for (const screen of GATE_SCREENS) {
      const key = flowKey(screen);
      if (!variant.flow[key]) {
        const controller = createNode(screen, variant.viewport.width);
        controller.element.enabled = false;
        variant.flow[key] = controller;
      }
      variant.screens[screen] ||= createScreenSurface(variant, screen);
    }
  }
  return document;
}
export function allNodes(variant: DesignVariant): DesignNode[] {
  return [...variant.sections.flatMap(s => flattenNodes(s.nodes)), ...Object.values(variant.screens || {}).flatMap(surface => surface?.sections.flatMap(s => flattenNodes(s.nodes)) || []), ...Object.values(variant.flow).filter(Boolean) as DesignNode[]];
}
export function copyVariant(doc: TemplateDocumentV2, from: DeviceVariant, to: DeviceVariant, append: boolean): TemplateDocumentV2 {
  const next = clone(doc); const source = clone(doc.variants[from]);
  const regenerate = (nodes: DesignNode[]) => nodes.forEach(n => { n.id = uid(); n.element.id = n.id; if (n.children) regenerate(n.children); });
  source.sections.forEach(s => { s.id = uid(); regenerate(s.nodes); });
  Object.values(source.screens || {}).forEach(surface => surface?.sections.forEach(s => { s.id = uid(); regenerate(s.nodes); }));
  Object.values(source.flow).forEach(n => { if (n) { n.id = uid(); n.element.id = n.id; } });
  const targetViewport = next.variants[to].viewport;
  const fitSurface = (surface: DesignSurface) => surface.sections.forEach(section => {
    const ratio = targetViewport.width / section.width;
    const fitNodes = (nodes: DesignNode[]) => nodes.forEach(node => {
      node.layout = { ...node.layout, x: node.layout.x * ratio, y: node.layout.y * ratio, width: Math.max(1, node.layout.width * ratio), height: Math.max(1, node.layout.height * ratio) };
      if (node.children) fitNodes(node.children);
    });
    if (section.mode === 'freeform') { fitNodes(section.nodes); section.height = Math.max(1, section.height * ratio); }
    section.width = targetViewport.width;
    section.padding = Math.min(section.padding, targetViewport.width / 4);
    if (section.paddingX !== undefined) section.paddingX = Math.min(section.paddingX, targetViewport.width / 4);
    section.columns = Math.min(section.columns, Math.max(1, Math.floor(targetViewport.width / 240)));
  });
  fitSurface(source);
  Object.values(source.screens || {}).forEach(surface => { if (surface) fitSurface(surface); });
  source.viewport = clone(targetViewport);
  if (append) {
    next.variants[to].sections.push(...source.sections);
    // A gate canvas has exactly one functional block. Append only decorative content.
    for (const screen of GATE_SCREENS) {
      const target = next.variants[to].screens?.[screen];
      const decorations = (nodes: DesignNode[]): DesignNode[] => nodes.filter(n => n.element.type !== 'flow_content').map(n => n.children ? { ...n, children: decorations(n.children) } : n);
      if (target) target.sections.push(...(source.screens?.[screen]?.sections || []).map(s => ({ ...s, nodes: decorations(s.nodes) })));
    }
  } else next.variants[to] = source;
  return next;
}
export function validateDocument(value: unknown): DocumentIssue[] {
  const issues: DocumentIssue[] = [];
  const error = (message: string, variant?: DeviceVariant, nodeId?: string) => issues.push({ severity: 'error', message, variant, nodeId });
  if (!isTemplateDocumentV2(value)) return [{ severity: 'error', message: 'Document schemaVersion phải bằng 2.' }];
  for (const device of DEVICE_KEYS) {
    const v = value.variants[device];
    if (!v || !v.viewport || !Array.isArray(v.sections) || !v.background || !v.flow || !v.backgroundMedia) { error('Thiếu cấu hình thiết bị.', device); continue; }
    if (![v.viewport.width, v.viewport.height].every(n => Number.isFinite(n) && n >= 240 && n <= 4096)) error('Viewport phải trong khoảng 240–4096px.', device);
    const ids = new Set<string>(); let connect = false;
    let checkingPortal = true;
    const walk = (nodes: DesignNode[], section: DesignSection, ancestorHidden = false, depth = 0) => {
      if (depth > 10 || !Array.isArray(nodes) || nodes.length > 500) { error('Cây thành phần quá lớn hoặc không hợp lệ.', device); return; }
      for (const node of nodes) {
        if (!node || typeof node.id !== 'string' || !node.element || !(node.element.type in COMPONENT_LABELS) || !node.layout || !node.media) { error('Thành phần không hợp lệ.', device); continue; }
        for(const message of validateStudioPresentation((node as unknown as {studio?:unknown}).studio))error(message,device,node.id);
        if (ids.has(node.id)) error('ID thành phần trùng lặp.', device, node.id); ids.add(node.id);
        if (node.contentId !== undefined && (typeof node.contentId !== 'string' || !node.contentId || node.contentId.length > 200)) error('Liên kết nội dung không hợp lệ.', device, node.id);
        if (node.group && (node.element.type !== 'container' || ![node.group.width,node.group.height].every(n=>Number.isFinite(n)&&n>0&&n<=10000))) error('Nhóm không hợp lệ.', device, node.id);
        if (node.grid && (!Number.isInteger(node.grid.column) || !Number.isInteger(node.grid.row) || Object.values(node.grid).some(n => !Number.isInteger(n) || n < 1 || n > 100))) error('Vị trí lưới không hợp lệ.', device, node.id);
        if (!Object.values(node.layout).every(n => typeof n === 'number' && Number.isFinite(n)) || node.layout.width <= 0 || node.layout.height <= 0) error('Kích thước hoặc tọa độ không hợp lệ.', device, node.id);
        if (node.element.type === 'video_gate' || node.element.type === 'attendance_gate') {
          const gateErrors = validateGateElementConfig(
            node.element as unknown as Record<string, unknown>,
            SCREEN_LABELS[node.element.type],
            DEVICES[device].label
          );
          for (const msg of gateErrors) error(msg, device, node.id);
        }
        const visible = !ancestorHidden && !node.hidden && node.element.enabled;
        if(node.element.type==='connect_button')for(const message of validateConnectCountdown(node.element))error(message,device,node.id);
        if (checkingPortal && visible && node.element.type === 'connect_button') connect = true;
        if (visible) {
          const el = materializeElement(node) as unknown as Record<string, unknown>;
          const required = node.element.type === 'image' || node.element.type === 'logo' || node.element.type === 'video' ? 'src' : node.element.type === 'video_gate' ? 'videoUrl' : '';
          if (required && !el[required]) error(`${node.name}: chưa chọn media.`, device, node.id);
          if (node.element.type === 'image' && !el.alt) issues.push({ severity: 'warning', message: `${node.name}: thiếu mô tả ảnh.`, variant: device, nodeId: node.id });
          if (section.mode === 'freeform' && (node.layout.x < 0 || node.layout.y < 0 || node.layout.x + node.layout.width > section.width || node.layout.y + node.layout.height > section.height)) issues.push({ severity: 'warning', message: `${node.name}: vượt khỏi section.`, variant: device, nodeId: node.id });
          if (node.element.type === 'connect_button' && node.layout.height < 44) issues.push({ severity: 'warning', message: 'Nút kết nối thấp hơn vùng bấm 44px.', variant: device, nodeId: node.id });
        }
        for (const ref of Object.values(node.media)) {
          if (!validMediaRef(ref)) error('Tham chiếu media không hợp lệ.', device, node.id);
        }
        if (node.children) walk(node.children, section, !visible, depth + 1);
      }
    };
    for (const section of v.sections) {
      if (!section || !['flow', 'freeform'].includes(section.mode) || !Array.isArray(section.nodes) || ![section.width, section.height].every(n => Number.isFinite(n) && n > 0)) { error('Section không hợp lệ.', device); continue; }
      if(section.heightMode !== undefined && !['fixed','content'].includes(section.heightMode)) error('Chiều cao section không hợp lệ.',device);
      walk(section.nodes, section, section.hidden);
    }
    for (const node of Object.values(v.flow)) if (node) walk([node], createSection(v.viewport));
    checkingPortal = false;
    for (const [key, surface] of Object.entries(v.screens || {})) {
      const screen = key as GateScreenId;
      if (!GATE_SCREENS.includes(screen) || !surface || !surface.background || !surface.backgroundMedia || !Array.isArray(surface.sections)) { error('Màn hình không hợp lệ.', device); continue; }
      const core = surface.sections.filter(s => !s.hidden).flatMap(s => visibleNodes(s.nodes)).filter(n => n.element.type === 'flow_content');
      if (core.length !== 1 || (core[0]?.element as FlowContentElement)?.screen !== screen) error(`${SCREEN_LABELS[screen]} cần đúng một khối chức năng.`, device);
      for (const section of surface.sections) {
        if (!section || !['flow', 'freeform'].includes(section.mode) || !Array.isArray(section.nodes) || ![section.width, section.height].every(n => Number.isFinite(n) && n > 0)) { error('Section không hợp lệ.', device); continue; }
        if (flattenNodes(section.nodes).some(n => GATE_SCREENS.includes(n.element.type as GateScreenId))) error('Không được lồng gate trong màn hình phụ.', device);
        walk(section.nodes, section, section.hidden || !flowNode(v, screen)?.element.enabled);
      }
      for (const ref of Object.values(surface.backgroundMedia)) if (!validMediaRef(ref)) error('Media nền màn hình không hợp lệ.', device);
    }
    for (const ref of Object.values(v.backgroundMedia)) if (!validMediaRef(ref)) error('Ảnh nền không hợp lệ.', device);
    if (!connect) error('Thiết bị cần ít nhất một nút kết nối đang hiển thị.', device);
  }
  return issues;
}
export function validMediaRef(ref: MediaRef): boolean {
  if (!ref || typeof ref !== 'object') return false;
  if (ref.kind === 'object') return isSafeMediaKey(ref.key);
  return ref.kind === 'external' && typeof ref.url === 'string' && (
    /^https?:\/\//i.test(ref.url) ||
    ref.url.startsWith('/') ||
    ref.url.startsWith('data:')
  );
}
