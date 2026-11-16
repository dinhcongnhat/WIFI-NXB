import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';

interface PresetConfig {
  id: string;
  name: string;
  category: string;
  badge: string;
  heading: string;
  heading2: string;
  description: string;
  description2: string;
  perks: string;
  buttonText: string;
  buttonFrom: string;
  buttonTo: string;
  buttonTextCol: string;
  bgGrad1: string;
  bgGrad2: string;
  cardBg: string;
  cardBorder: string;
  textCol: string;
  mutedCol: string;
  pillBg: string;
  pillCol: string;
  heroImg: string;
  isDark: boolean;
}

const PRESETS: PresetConfig[] = [
  {
    id: 'van-hoa-doc',
    name: 'Mẫu 1',
    category: 'Văn hóa đọc',
    badge: 'KHÔNG GIAN VĂN HÓA ĐỌC',
    heading: 'Lan tỏa tri thức cách mạng,',
    heading2: 'bồi đắp văn hóa đọc Việt Nam',
    description: 'Không gian Sách & Văn hóa Đọc Sự Thật.',
    description2: 'Tra cứu ấn phẩm mới và đọc sách trực tuyến.',
    perks: '✦ Tác phẩm kinh điển  •  Tủ sách Di sản  •  WiFi miễn phí',
    buttonText: 'Kết nối WiFi & Khám phá Sách mới',
    buttonFrom: '#b91c1c',
    buttonTo: '#7f1d1d',
    buttonTextCol: '#ffffff',
    bgGrad1: '#ece4d4',
    bgGrad2: '#d8cbba',
    cardBg: '#ffffff',
    cardBorder: 'rgba(217, 119, 6, 0.25)',
    textCol: '#1c1917',
    mutedCol: '#57534e',
    pillBg: '#fef3c7',
    pillCol: '#b45309',
    heroImg: 'public/nxb-templates/van-hoa-doc-hero.jpg',
    isDark: false,
  },
  {
    id: 'xuat-ban-so',
    name: 'Mẫu 2',
    category: 'Xuất bản số',
    badge: 'HỆ SINH THÁI XUẤT BẢN SỐ',
    heading: 'Chuyển đổi số xuất bản.',
    heading2: 'Đọc sách trên mọi thiết bị.',
    description: 'Nền tảng sách điện tử Stbook.vn chính thống.',
    description2: 'Sách kinh tế số, đổi mới sáng tạo và chuyển đổi xanh.',
    perks: '✦ Sách chuyên khảo số  •  Đọc đa nền tảng  •  24/7',
    buttonText: 'Kết nối WiFi & Trải nghiệm Stbook.vn',
    buttonFrom: '#06b6d4',
    buttonTo: '#0284c7',
    buttonTextCol: '#060d1b',
    bgGrad1: '#060d1b',
    bgGrad2: '#0b192e',
    cardBg: '#0d1b2e',
    cardBorder: 'rgba(56, 189, 248, 0.35)',
    textCol: '#f8fafc',
    mutedCol: '#94a3b8',
    pillBg: 'rgba(6, 182, 212, 0.15)',
    pillCol: '#38bdf8',
    heroImg: 'public/nxb-templates/stbook-hero.jpg',
    isDark: true,
  },
  {
    id: 'hoi-nghi',
    name: 'Mẫu 3',
    category: 'Hội nghị - Tọa đàm',
    badge: 'HỘI NGHỊ KHOA HỌC QUỐC GIA',
    heading: 'Diễn đàn học thuật uy tín.',
    heading2: 'Kết nối lý luận với thực tiễn.',
    description: 'Hội thảo Khoa học Quốc gia & Tọa đàm chuyên gia.',
    description2: 'Xác nhận tham dự để kết nối WiFi và nhận kỷ yếu số.',
    perks: '✦ Điểm danh đại biểu  •  Kỷ yếu PDF  •  WiFi ưu tiên',
    buttonText: 'Xác nhận Đại biểu & Kết nối WiFi',
    buttonFrom: '#991b1b',
    buttonTo: '#7f1d1d',
    buttonTextCol: '#ffffff',
    bgGrad1: '#26060c',
    bgGrad2: '#180307',
    cardBg: '#ffffff',
    cardBorder: 'rgba(185, 28, 28, 0.20)',
    textCol: '#18181b',
    mutedCol: '#52525b',
    pillBg: '#fef2f2',
    pillCol: '#991b1b',
    heroImg: 'public/nxb-templates/hoi-nghi-hero.jpg',
    isDark: false,
  },
  {
    id: 'trien-lam',
    name: 'Mẫu 4',
    category: 'Triển lãm - Sự kiện',
    badge: 'TRƯNG BÀY ẤN PHẨM TIÊU BIỂU',
    heading: 'Dấu ấn lịch sử trên từng',
    heading2: 'trang sách Sự Thật qua các thời kỳ',
    description: 'Không gian trưng bày các tác phẩm kinh điển.',
    description2: 'Sách Giải thưởng Quốc gia và tài liệu quý giá.',
    perks: '✦ Điện Biên Phủ  •  Vân Đài Loại Ngữ  •  Voucher 20%',
    buttonText: 'Kết nối WiFi & Xem Ấn phẩm Trưng bày',
    buttonFrom: '#dc2626',
    buttonTo: '#b91c1c',
    buttonTextCol: '#ffffff',
    bgGrad1: '#ede9e1',
    bgGrad2: '#ded8cb',
    cardBg: '#ffffff',
    cardBorder: 'rgba(0, 0, 0, 0.10)',
    textCol: '#0f172a',
    mutedCol: '#475569',
    pillBg: '#fee2e2',
    pillCol: '#991b1b',
    heroImg: 'public/nxb-templates/trien-lam-hero.jpg',
    isDark: false,
  },
  {
    id: 'ly-luan-chinh-tri',
    name: 'Mẫu 5',
    category: 'Nghiên cứu lý luận',
    badge: 'HỌC LIỆU LÝ LUẬN & NGHIÊN CỨU',
    heading: 'Chuẩn mực tư liệu lý luận.',
    heading2: 'Nền tảng tri thức phục vụ nghiên cứu.',
    description: 'Kho tư liệu chính trị, kinh tế - xã hội chính thống.',
    description2: 'Dành cho cán bộ, giảng viên, nghiên cứu sinh và bạn đọc.',
    perks: '✦ Tư tưởng Hồ Chí Minh  •  Xây dựng Đảng  •  Tra cứu nhanh',
    buttonText: 'Kết nối WiFi & Tra cứu Học liệu',
    buttonFrom: '#059669',
    buttonTo: '#047857',
    buttonTextCol: '#ffffff',
    bgGrad1: '#07251e',
    bgGrad2: '#031410',
    cardBg: '#ffffff',
    cardBorder: 'rgba(5, 150, 105, 0.22)',
    textCol: '#064e3b',
    mutedCol: '#475569',
    pillBg: '#ecfdf5',
    pillCol: '#059669',
    heroImg: 'public/nxb-templates/ly-luan-hero.jpg',
    isDark: false,
  },
];

async function generate() {
  const width = 1080;
  const height = 675;

  for (const preset of PRESETS) {
    const cardW = 900;
    const cardH = 550;
    const cardX = Math.round((width - cardW) / 2);
    const cardY = Math.round((height - cardH) / 2);

    const heroW = 380;
    const heroH = 470;
    const heroX = Math.round(cardX + 35);
    const heroY = Math.round(cardY + 40);

    // Resize hero image with rounded frame
    const heroBuffer = await sharp(preset.heroImg)
      .resize(heroW, heroH, { fit: 'cover', position: 'center' })
      .png()
      .toBuffer();

    const heroMask = Buffer.from(`
      <svg width="${heroW}" height="${heroH}">
        <rect width="${heroW}" height="${heroH}" rx="18" fill="#ffffff"/>
      </svg>
    `);

    const roundedHero = await sharp(heroBuffer)
      .composite([{ input: heroMask, blend: 'dest-in' }])
      .png()
      .toBuffer();

    const escapeXml = (str: string) => str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    // Prepare SVG layout
    const svgOverlay = Buffer.from(`
      <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="${preset.bgGrad1}"/>
            <stop offset="100%" stop-color="${preset.bgGrad2}"/>
          </linearGradient>
          <filter id="cardShadow" x="-10%" y="-10%" width="125%" height="130%">
            <feDropShadow dx="0" dy="16" stdDeviation="24" flood-color="#000000" flood-opacity="${preset.isDark ? '0.5' : '0.14'}"/>
          </filter>
          <linearGradient id="btnGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="${preset.buttonFrom}"/>
            <stop offset="100%" stop-color="${preset.buttonTo}"/>
          </linearGradient>
        </defs>

        <!-- Background -->
        <rect width="${width}" height="${height}" fill="url(#bgGrad)"/>

        <!-- Main Card -->
        <rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="24" fill="${preset.cardBg}" stroke="${preset.cardBorder}" stroke-width="1.5" filter="url(#cardShadow)"/>

        <!-- Hero image border highlight -->
        <rect x="${heroX - 1}" y="${heroY - 1}" width="${heroW + 2}" height="${heroH + 2}" rx="19" fill="none" stroke="${preset.isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.06)'}" stroke-width="1"/>

        <!-- Right Side: Content -->
        <!-- Pill Badge -->
        <g transform="translate(${cardX + 440}, ${cardY + 50})">
          <rect width="280" height="28" rx="14" fill="${preset.pillBg}"/>
          <text x="140" y="18" text-anchor="middle" font-family="'Be Vietnam Pro', system-ui, sans-serif" font-size="11" font-weight="700" letter-spacing="0.08em" fill="${preset.pillCol}">✦ ${escapeXml(preset.badge)}</text>
        </g>

        <!-- Headings -->
        <text x="${cardX + 440}" y="${cardY + 120}" font-family="'Playfair Display', Georgia, serif" font-size="23" font-weight="700" fill="${preset.textCol}">${escapeXml(preset.heading)}</text>
        <text x="${cardX + 440}" y="${cardY + 152}" font-family="'Playfair Display', Georgia, serif" font-size="23" font-weight="700" fill="${preset.textCol}">${escapeXml(preset.heading2)}</text>

        <!-- Descriptions -->
        <text x="${cardX + 440}" y="${cardY + 205}" font-family="'Be Vietnam Pro', system-ui, sans-serif" font-size="13" font-weight="400" fill="${preset.mutedCol}">${escapeXml(preset.description)}</text>
        <text x="${cardX + 440}" y="${cardY + 228}" font-family="'Be Vietnam Pro', system-ui, sans-serif" font-size="13" font-weight="400" fill="${preset.mutedCol}">${escapeXml(preset.description2)}</text>

        <!-- Perks divider & items -->
        <line x1="${cardX + 440}" y1="${cardY + 265}" x2="${cardX + 850}" y2="${cardY + 265}" stroke="${preset.isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.07)'}" stroke-width="1"/>
        <text x="${cardX + 440}" y="${cardY + 295}" font-family="'Be Vietnam Pro', system-ui, sans-serif" font-size="11.5" font-weight="500" fill="${preset.mutedCol}">${escapeXml(preset.perks)}</text>

        <!-- Connect Button -->
        <g transform="translate(${cardX + 440}, ${cardY + 340})">
          <rect width="400" height="52" rx="15" fill="url(#btnGrad)"/>
          <!-- WiFi icon SVG -->
          <g transform="translate(30, 17) scale(0.75)" fill="none" stroke="${preset.buttonTextCol}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M5 12.55a11 11 0 0 1 14.08 0"/>
            <path d="M1.42 9a16 16 0 0 1 21.16 0"/>
            <path d="M8.53 16.11a6 6 0 0 1 6.95 0"/>
            <line x1="12" y1="20" x2="12.01" y2="20"/>
          </g>
          <text x="215" y="32" text-anchor="middle" font-family="'Be Vietnam Pro', system-ui, sans-serif" font-size="14.5" font-weight="700" fill="${preset.buttonTextCol}">${escapeXml(preset.buttonText)}</text>
        </g>

        <!-- Footer info -->
        <text x="${cardX + 440}" y="${cardY + 440}" font-family="'Be Vietnam Pro', system-ui, sans-serif" font-size="11" font-weight="500" fill="${preset.mutedCol}">Nhà xuất bản Chính trị quốc gia Sự thật · stbook.vn</text>
      </svg>
    `);

    // Composite background, rounded hero, and SVG text/graphics
    const finalImg = await sharp(svgOverlay)
      .composite([
        { input: roundedHero, left: heroX, top: heroY },
      ])
      .webp({ quality: 90 })
      .toBuffer();

    const outPath = path.resolve(`public/nxb-templates/${preset.id}-redesign.webp`);
    await fs.writeFile(outPath, finalImg);
    console.log(`Generated thumbnail: ${outPath} (${finalImg.length} bytes)`);
  }
}

generate().catch(console.error);
