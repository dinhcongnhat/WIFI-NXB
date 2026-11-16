import {
  createNode,
  createSection,
  setNodeMedia,
  DEVICES,
  DEVICE_KEYS,
  type DesignNode,
  type DesignVariant,
  type DeviceVariant,
  type TemplateDocumentV2,
} from '@/lib/template-document';

export interface PuckPortalPreset {
  id: string;
  name: string;
  description: string;
  category: string;
  accent: string;
  background: string;
}

interface PresetDesign extends PuckPortalPreset {
  brand: string;
  label: string;
  heading: string;
  body: string;
  benefits: string;
  button: string;
  footer: string;
  ink: string;
  muted: string;
  card: string;
  contrast: string;
  image: string;
  imageAlt: string;
  artColor: string;
  artBackground: string;
  artLabel: string;
  artDisplay: string;
  artCaption: string;
  radius: number;
  font?: string;
  pattern?: 'none' | 'dots' | 'grid' | 'diagonal';
  composition: 'editorial' | 'welcome' | 'spotlight';
}

// These are starter designs, not campaign policies. Applying a preset never
// enables advertisements, collects personal data, or publishes a revision.
const DESIGNS: readonly PresetDesign[] = [
  {
    "id": "corporate-connect",
    "name": "Đón khách tại Nhà xuất bản",
    "category": "Đón tiếp",
    "description": "Chào mừng quý khách đến Nhà xuất bản Chính trị quốc gia Sự thật. Kết nối WiFi để tra cứu ấn phẩm và thông tin hoạt động.",
    "accent": "#922b2c",
    "background": "#eee8de",
    "card": "#fffdf8",
    "ink": "#302725",
    "muted": "#6c6057",
    "contrast": "#ffffff",
    "brand": "NHÀ XUẤT BẢN CHÍNH TRỊ QUỐC GIA SỰ THẬT",
    "label": "ĐÓN TIẾP",
    "heading": "Tri thức kết nối.\nGiá trị lan tỏa.",
    "body": "Chào mừng quý khách đến Nhà xuất bản Chính trị quốc gia Sự thật. Kết nối WiFi để tra cứu ấn phẩm và thông tin hoạt động.",
    "benefits": "Ấn phẩm chọn lọc · Tri thức chính thống",
    "button": "Kết nối WiFi",
    "footer": "Nhà xuất bản Chính trị quốc gia Sự thật · stbook.vn",
    "image": "/nxb-templates/hoi-nghi-hero.jpg",
    "imageAlt": "Đón tiếp — Nhà xuất bản Chính trị quốc gia Sự thật",
    "artColor": "#302725",
    "artBackground": "#fffdf8",
    "artLabel": "Đón tiếp",
    "artDisplay": "Tri thức kết nối.\nGiá trị lan tỏa.",
    "artCaption": "Chào mừng quý khách đến Nhà xuất bản Chính trị quốc gia Sự thật. Kết nối WiFi để tra cứu ấn phẩm và thông tin hoạt động.",
    "radius": 16,
    "font": "Georgia, serif",
    "composition": "welcome"
  },
  {
    "id": "conference-forum",
    "name": "Tọa đàm khoa học",
    "category": "Diễn đàn học thuật",
    "description": "Cùng theo dõi những trao đổi về lý luận, thực tiễn và hoạt động xuất bản tại các hội nghị, tọa đàm khoa học.",
    "accent": "#b98b43",
    "background": "#1f282b",
    "card": "#283336",
    "ink": "#fff7e8",
    "muted": "#d0c7b7",
    "contrast": "#182920",
    "brand": "NHÀ XUẤT BẢN CHÍNH TRỊ QUỐC GIA SỰ THẬT",
    "label": "DIỄN ĐÀN HỌC THUẬT",
    "heading": "Đối thoại học thuật.\nMở rộng góc nhìn.",
    "body": "Cùng theo dõi những trao đổi về lý luận, thực tiễn và hoạt động xuất bản tại các hội nghị, tọa đàm khoa học.",
    "benefits": "Ấn phẩm chọn lọc · Tri thức chính thống",
    "button": "Kết nối WiFi",
    "footer": "Nhà xuất bản Chính trị quốc gia Sự thật · stbook.vn",
    "image": "/nxb-templates/hoi-nghi-slide-2.jpg",
    "imageAlt": "Diễn đàn học thuật — Nhà xuất bản Chính trị quốc gia Sự thật",
    "artColor": "#fff7e8",
    "artBackground": "#283336",
    "artLabel": "Diễn đàn học thuật",
    "artDisplay": "Đối thoại học thuật.\nMở rộng góc nhìn.",
    "artCaption": "Cùng theo dõi những trao đổi về lý luận, thực tiễn và hoạt động xuất bản tại các hội nghị, tọa đàm khoa học.",
    "radius": 6,
    "font": "Georgia, serif",
    "composition": "editorial"
  },
  {
    "id": "publisher-reading",
    "name": "Tủ sách Sự thật",
    "category": "Tủ sách chọn lọc",
    "description": "Khám phá những ấn phẩm lý luận, chính trị và lịch sử được Nhà xuất bản giới thiệu tới bạn đọc.",
    "accent": "#8e2634",
    "background": "#eee8dc",
    "card": "#fffdf6",
    "ink": "#352b26",
    "muted": "#74665b",
    "contrast": "#ffffff",
    "brand": "NHÀ XUẤT BẢN CHÍNH TRỊ QUỐC GIA SỰ THẬT",
    "label": "TỦ SÁCH CHỌN LỌC",
    "heading": "Mỗi cuốn sách,\nmột chiều sâu.",
    "body": "Khám phá những ấn phẩm lý luận, chính trị và lịch sử được Nhà xuất bản giới thiệu tới bạn đọc.",
    "benefits": "Ấn phẩm chọn lọc · Tri thức chính thống",
    "button": "Kết nối WiFi",
    "footer": "Nhà xuất bản Chính trị quốc gia Sự thật · stbook.vn",
    "image": "/nxb-templates/ly-luan-hero.jpg",
    "imageAlt": "Tủ sách chọn lọc — Nhà xuất bản Chính trị quốc gia Sự thật",
    "artColor": "#352b26",
    "artBackground": "#fffdf6",
    "artLabel": "Tủ sách chọn lọc",
    "artDisplay": "Mỗi cuốn sách,\nmột chiều sâu.",
    "artCaption": "Khám phá những ấn phẩm lý luận, chính trị và lịch sử được Nhà xuất bản giới thiệu tới bạn đọc.",
    "radius": 6,
    "font": "Georgia, serif",
    "composition": "editorial"
  },
  {
    "id": "hospitality-stay",
    "name": "Mẫu 6 · Dấu ấn Sự thật",
    "category": "Di sản xuất bản",
    "description": "Đọc lại những trang lịch sử qua các ấn phẩm của Nhà xuất bản Chính trị quốc gia Sự thật.",
    "accent": "#852e30",
    "background": "#ede4d7",
    "card": "#fffcf5",
    "ink": "#3b2d25",
    "muted": "#726357",
    "contrast": "#ffffff",
    "brand": "NHÀ XUẤT BẢN CHÍNH TRỊ QUỐC GIA SỰ THẬT",
    "label": "DI SẢN XUẤT BẢN",
    "heading": "Dấu ấn thời đại.\nGiá trị bền lâu.",
    "body": "Đọc lại những trang lịch sử qua các ấn phẩm của Nhà xuất bản Chính trị quốc gia Sự thật.",
    "benefits": "Ấn phẩm chọn lọc · Tri thức chính thống",
    "button": "Kết nối WiFi",
    "footer": "Nhà xuất bản Chính trị quốc gia Sự thật · stbook.vn",
    "image": "/nxb-templates/trien-lam-slide-2.jpg",
    "imageAlt": "Di sản xuất bản — Nhà xuất bản Chính trị quốc gia Sự thật",
    "artColor": "#3b2d25",
    "artBackground": "#fffcf5",
    "artLabel": "Di sản xuất bản",
    "artDisplay": "Dấu ấn thời đại.\nGiá trị bền lâu.",
    "artCaption": "Đọc lại những trang lịch sử qua các ấn phẩm của Nhà xuất bản Chính trị quốc gia Sự thật.",
    "radius": 16,
    "font": "Georgia, serif",
    "composition": "spotlight"
  },
  {
    "id": "cafe-slow-morning",
    "name": "Mẫu 7 · Tác phẩm kinh điển",
    "category": "Ấn phẩm kinh điển",
    "description": "Tiếp cận kho tàng tư tưởng và tri thức qua những tác phẩm kinh điển trong tủ sách lý luận chính trị.",
    "accent": "#ab813e",
    "background": "#152c27",
    "card": "#1c3831",
    "ink": "#fff5df",
    "muted": "#c1cfc5",
    "contrast": "#182920",
    "brand": "NHÀ XUẤT BẢN CHÍNH TRỊ QUỐC GIA SỰ THẬT",
    "label": "ẤN PHẨM KINH ĐIỂN",
    "heading": "Đọc sâu.\nHiểu rộng.",
    "body": "Tiếp cận kho tàng tư tưởng và tri thức qua những tác phẩm kinh điển trong tủ sách lý luận chính trị.",
    "benefits": "Ấn phẩm chọn lọc · Tri thức chính thống",
    "button": "Kết nối WiFi",
    "footer": "Nhà xuất bản Chính trị quốc gia Sự thật · stbook.vn",
    "image": "/nxb-templates/ly-luan-hero.jpg",
    "imageAlt": "Ấn phẩm kinh điển — Nhà xuất bản Chính trị quốc gia Sự thật",
    "artColor": "#fff5df",
    "artBackground": "#1c3831",
    "artLabel": "Ấn phẩm kinh điển",
    "artDisplay": "Đọc sâu.\nHiểu rộng.",
    "artCaption": "Tiếp cận kho tàng tư tưởng và tri thức qua những tác phẩm kinh điển trong tủ sách lý luận chính trị.",
    "radius": 6,
    "font": "Georgia, serif",
    "composition": "editorial"
  },
  {
    "id": "retail-discover",
    "name": "Mẫu 8 · Sách số Stbook",
    "category": "Thư viện số",
    "description": "Khám phá sách điện tử và những chủ đề mới về chuyển đổi số, kinh tế và đời sống trên nền tảng Stbook.vn.",
    "accent": "#276c83",
    "background": "#eaf0f1",
    "card": "#ffffff",
    "ink": "#19313f",
    "muted": "#526a73",
    "contrast": "#ffffff",
    "brand": "NHÀ XUẤT BẢN CHÍNH TRỊ QUỐC GIA SỰ THẬT",
    "label": "THƯ VIỆN SỐ",
    "heading": "Một thư viện.\nTrong tầm tay.",
    "body": "Khám phá sách điện tử và những chủ đề mới về chuyển đổi số, kinh tế và đời sống trên nền tảng Stbook.vn.",
    "benefits": "Ấn phẩm chọn lọc · Tri thức chính thống",
    "button": "Kết nối WiFi",
    "footer": "Nhà xuất bản Chính trị quốc gia Sự thật · stbook.vn",
    "image": "/nxb-templates/stbook-hero.jpg",
    "imageAlt": "Thư viện số — Nhà xuất bản Chính trị quốc gia Sự thật",
    "artColor": "#19313f",
    "artBackground": "#ffffff",
    "artLabel": "Thư viện số",
    "artDisplay": "Một thư viện.\nTrong tầm tay.",
    "artCaption": "Khám phá sách điện tử và những chủ đề mới về chuyển đổi số, kinh tế và đời sống trên nền tảng Stbook.vn.",
    "radius": 16,
    "font": "Georgia, serif",
    "composition": "welcome"
  },
  {
    "id": "exhibition-perspective",
    "name": "Trưng bày chuyên đề",
    "category": "Trưng bày sách",
    "description": "Tìm hiểu những dấu mốc của đất nước và ngành xuất bản qua không gian giới thiệu sách chuyên đề.",
    "accent": "#a34328",
    "background": "#e9e4d8",
    "card": "#faf7ee",
    "ink": "#332b25",
    "muted": "#746557",
    "contrast": "#ffffff",
    "brand": "NHÀ XUẤT BẢN CHÍNH TRỊ QUỐC GIA SỰ THẬT",
    "label": "TRƯNG BÀY SÁCH",
    "heading": "Theo dòng lịch sử.\nQua từng trang sách.",
    "body": "Tìm hiểu những dấu mốc của đất nước và ngành xuất bản qua không gian giới thiệu sách chuyên đề.",
    "benefits": "Ấn phẩm chọn lọc · Tri thức chính thống",
    "button": "Kết nối WiFi",
    "footer": "Nhà xuất bản Chính trị quốc gia Sự thật · stbook.vn",
    "image": "/nxb-templates/trien-lam-slide-2.jpg",
    "imageAlt": "Trưng bày sách — Nhà xuất bản Chính trị quốc gia Sự thật",
    "artColor": "#332b25",
    "artBackground": "#faf7ee",
    "artLabel": "Trưng bày sách",
    "artDisplay": "Theo dòng lịch sử.\nQua từng trang sách.",
    "artCaption": "Tìm hiểu những dấu mốc của đất nước và ngành xuất bản qua không gian giới thiệu sách chuyên đề.",
    "radius": 16,
    "font": "Georgia, serif",
    "composition": "spotlight"
  },
  {
    "id": "education-campus",
    "name": "Mẫu 9 · Diễn đàn tri thức",
    "category": "Hội thảo khoa học",
    "description": "Chào mừng quý đại biểu đến hội thảo. Kết nối để theo dõi chương trình và tìm hiểu các ấn phẩm cùng chuyên đề.",
    "accent": "#813239",
    "background": "#eee9e2",
    "card": "#fffdfa",
    "ink": "#352a2c",
    "muted": "#756567",
    "contrast": "#ffffff",
    "brand": "NHÀ XUẤT BẢN CHÍNH TRỊ QUỐC GIA SỰ THẬT",
    "label": "HỘI THẢO KHOA HỌC",
    "heading": "Kết nối học thuật.\nChia sẻ tri thức.",
    "body": "Chào mừng quý đại biểu đến hội thảo. Kết nối để theo dõi chương trình và tìm hiểu các ấn phẩm cùng chuyên đề.",
    "benefits": "Ấn phẩm chọn lọc · Tri thức chính thống",
    "button": "Kết nối WiFi",
    "footer": "Nhà xuất bản Chính trị quốc gia Sự thật · stbook.vn",
    "image": "/nxb-templates/hoi-nghi-hero.jpg",
    "imageAlt": "Hội thảo khoa học — Nhà xuất bản Chính trị quốc gia Sự thật",
    "artColor": "#352a2c",
    "artBackground": "#fffdfa",
    "artLabel": "Hội thảo khoa học",
    "artDisplay": "Kết nối học thuật.\nChia sẻ tri thức.",
    "artCaption": "Chào mừng quý đại biểu đến hội thảo. Kết nối để theo dõi chương trình và tìm hiểu các ấn phẩm cùng chuyên đề.",
    "radius": 6,
    "font": "Georgia, serif",
    "composition": "editorial"
  },
  {
    "id": "healthcare-care",
    "name": "Mẫu 10 · Đồng hành bạn đọc",
    "category": "Văn hóa đọc",
    "description": "Nhà xuất bản Chính trị quốc gia Sự thật đồng hành cùng bạn đọc trong hành trình học tập và bồi đắp tri thức.",
    "accent": "#44604a",
    "background": "#e8ece2",
    "card": "#fcfcf5",
    "ink": "#2c3c2d",
    "muted": "#64715f",
    "contrast": "#ffffff",
    "brand": "NHÀ XUẤT BẢN CHÍNH TRỊ QUỐC GIA SỰ THẬT",
    "label": "VĂN HÓA ĐỌC",
    "heading": "Cùng sách hay,\nđi xa hơn.",
    "body": "Nhà xuất bản Chính trị quốc gia Sự thật đồng hành cùng bạn đọc trong hành trình học tập và bồi đắp tri thức.",
    "benefits": "Ấn phẩm chọn lọc · Tri thức chính thống",
    "button": "Kết nối WiFi",
    "footer": "Nhà xuất bản Chính trị quốc gia Sự thật · stbook.vn",
    "image": "/nxb-templates/van-hoa-doc-slide-2.jpg",
    "imageAlt": "Văn hóa đọc — Nhà xuất bản Chính trị quốc gia Sự thật",
    "artColor": "#2c3c2d",
    "artBackground": "#fcfcf5",
    "artLabel": "Văn hóa đọc",
    "artDisplay": "Cùng sách hay,\nđi xa hơn.",
    "artCaption": "Nhà xuất bản Chính trị quốc gia Sự thật đồng hành cùng bạn đọc trong hành trình học tập và bồi đắp tri thức.",
    "radius": 16,
    "font": "Georgia, serif",
    "composition": "spotlight"
  },
  {
    "id": "tech-signal",
    "name": "Xuất bản và đổi mới",
    "category": "Chuyển đổi số",
    "description": "Tìm đọc các ấn phẩm về đổi mới sáng tạo, chuyển đổi số và những vấn đề phát triển của Việt Nam.",
    "accent": "#b39a62",
    "background": "#182b3c",
    "card": "#20364a",
    "ink": "#f1f4f7",
    "muted": "#bdcbd5",
    "contrast": "#182920",
    "brand": "NHÀ XUẤT BẢN CHÍNH TRỊ QUỐC GIA SỰ THẬT",
    "label": "CHUYỂN ĐỔI SỐ",
    "heading": "Tri thức mới.\nTư duy mới.",
    "body": "Tìm đọc các ấn phẩm về đổi mới sáng tạo, chuyển đổi số và những vấn đề phát triển của Việt Nam.",
    "benefits": "Ấn phẩm chọn lọc · Tri thức chính thống",
    "button": "Kết nối WiFi",
    "footer": "Nhà xuất bản Chính trị quốc gia Sự thật · stbook.vn",
    "image": "/nxb-templates/stbook-slide-2.jpg",
    "imageAlt": "Chuyển đổi số — Nhà xuất bản Chính trị quốc gia Sự thật",
    "artColor": "#f1f4f7",
    "artBackground": "#20364a",
    "artLabel": "Chuyển đổi số",
    "artDisplay": "Tri thức mới.\nTư duy mới.",
    "artCaption": "Tìm đọc các ấn phẩm về đổi mới sáng tạo, chuyển đổi số và những vấn đề phát triển của Việt Nam.",
    "radius": 16,
    "font": "Georgia, serif",
    "composition": "welcome"
  }
];

export const PUCK_PORTAL_PRESETS: readonly PuckPortalPreset[] = DESIGNS.map(({ id, name, description, category, accent, background }) => ({
  id, name, description, category, accent, background,
}));

const UI_FONT = 'Arial, sans-serif';

function textNode(type: 'title' | 'description', name: string, content: string, width: number, color: string, size: number, weight = 400, font = UI_FONT): DesignNode {
  const node = createNode(type);
  node.name = name;
  Object.assign(node.element, { content, color, fontSize: `${size}px`, fontFamily: font, fontWeight: weight, align: 'left', lineHeight: type === 'title' ? 1.18 : 1.6, paddingX: 0, paddingY: 0, textShadow: 'none' });
  node.layout = { x: 0, y: 0, width, height: type === 'title' ? size * 3 : size * 4, rotation: 0 };
  return node;
}

function artwork(design: PresetDesign, width: number, desktop: boolean): DesignNode {
  const node = createNode('image');
  node.name = `Ấn phẩm & sự kiện — ${design.category}`;
  node.layout = { x: 0, y: 0, width, height: desktop ? 400 : 200, rotation: 0 };
  Object.assign(node.element, {
    alt: design.imageAlt, objectFit: 'contain', borderRadius: `${Math.max(4, design.radius - 4)}px`,
    shadow: 'none', height: desktop ? '400px' : '200px', caption: '',
  });
  setNodeMedia(node, 'src', design.image);
  return node;
}

function buildVariant(design: PresetDesign, device: DeviceVariant): DesignVariant {
  const viewport = { ...DEVICES[device].presets[0] };
  const desktop = device === 'desktop';
  const mobile = device === 'mobile';
  const padding = mobile ? 20 : desktop ? 44 : 32;
  const maxWidth = desktop ? 1040 : device === 'tablet' ? 620 : 390;
  const pageInset = mobile ? 16 : 32;
  const gap = desktop ? 24 : 14;
  const cardWidth = Math.min(maxWidth, viewport.width - pageInset * 2);
  const contentWidth = cardWidth - padding * 2;
  const width = desktop ? (contentWidth - gap) / 2 : contentWidth;
  const section = createSection(viewport);
  Object.assign(section, {
    name: design.name, padding, gap, columns: desktop ? 2 : 1, align: 'start',
    background: design.card, maxWidth, borderRadius: `${design.radius}px`,
    borderWidth: 1, borderStyle: 'solid', borderColor: `${design.muted}24`, shadow: 'sm',
  });

  const brand = createNode('logo');
  brand.name = 'Logo Nhà xuất bản Chính trị quốc gia Sự thật';
  brand.layout = { x: 0, y: 0, width: desktop ? contentWidth : width, height: 48, rotation: 0 };
  Object.assign(brand.element, { width: '248px', position: 'left', borderRadius: '2px', shadow: 'none' });
  setNodeMedia(brand, 'src', '/nxb-templates/logo-nxb-su-that.png');
  const label = textNode('description', 'Nhãn chuyên đề', design.label, width, design.accent, 12, 700);
  Object.assign(label.element, { letterSpacing: '0.06em' });
  const heading = textNode('title', 'Tiêu đề chào mừng', design.heading, width, design.ink, desktop ? 42 : 30, 700, design.font || UI_FONT);
  Object.assign(heading.element, { letterSpacing: '-0.025em' });
  const body = textNode('description', 'Lời giới thiệu', design.body, width, design.muted, 14);
  const art = artwork(design, width, desktop);
  const benefits = textNode('description', 'Điểm nổi bật', design.benefits, width, design.muted, 12, 600);
  const button = createNode('connect_button');
  button.name = 'Kết nối Internet';
  button.layout = { x: 0, y: 0, width, height: 54, rotation: 0 };
  Object.assign(button.element, {
    text: design.button, color: design.contrast, bgColor: design.accent,
    radius: `${Math.min(14, design.radius)}px`, fontFamily: UI_FONT, fontSize: '14px', fontWeight: 700,
    buttonStyle: 'solid', buttonEffect: 'none', buttonIcon: 'wifi', shadow: 'none',
    showPhone: false, requireConfirm: false, termsText: '', countdownEnabled: false,
  });
  const footer = textNode('description', 'Thông tin hỗ trợ', design.footer, desktop ? contentWidth : width, design.muted, 12);

  section.nodes = design.composition === 'editorial'
    ? [brand, label, heading, art, body, benefits, button, footer]
    : design.composition === 'spotlight'
      ? [brand, art, label, heading, body, benefits, button, footer]
      : [brand, label, heading, body, art, benefits, button, footer];

  if (desktop) {
    const artColumn = design.composition === 'editorial' ? 1 : 2;
    const copyColumn = artColumn === 1 ? 2 : 1;
    brand.grid = { column: 1, row: 1, columnSpan: 2 };
    art.grid = { column: artColumn, row: 2, rowSpan: 5 };
    [label, heading, body, benefits, button].forEach((node, index) => {
      node.grid = { column: copyColumn, row: index + 2 };
    });
    footer.grid = { column: 1, row: 7, columnSpan: 2 };
  }

  return {
    viewport,
    background: {
      color: design.background, bgMode: 'solid', type: 'cover', focalX: 50, focalY: 50,
      padding: '0px', pagePadding: mobile ? '24px 16px' : desktop ? '56px 32px' : '40px 32px',
      overlayColor: '#000000', overlayOpacity: 0,
      pattern: design.pattern || 'none', patternColor: design.muted, patternOpacity: 0.06,
    },
    backgroundMedia: {}, sections: [section], flow: {},
  };
}

/** Fresh JSON document per call: selecting a starter never mutates old templates. */
export function createPuckPortalPreset(id: string): TemplateDocumentV2 {
  const design = DESIGNS.find(preset => preset.id === id);
  if (!design) throw new Error(`Mẫu Portal không tồn tại: ${id}`);
  const variants = {} as TemplateDocumentV2['variants'];
  for (const device of DEVICE_KEYS) variants[device] = buildVariant(design, device);
  return { schemaVersion: 2, deviceSync: 'content', brandColors: [design.accent, design.ink, design.background, design.muted, design.card], variants };
}
