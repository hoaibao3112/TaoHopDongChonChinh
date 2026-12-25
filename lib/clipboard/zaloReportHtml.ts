import { escapeHtml } from './richZaloCopy';

interface ZaloStyleSpec {
  color?: string;
  rgb?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

const ZALO_COLORS: Record<string, ZaloStyleSpec> = {
  greenBold: { color: '#15a85f', rgb: 'rgb(21, 168, 95)', bold: true },
  greenBoldUnderline: { color: '#15a85f', rgb: 'rgb(21, 168, 95)', bold: true, underline: true },
  green: { color: '#15803d', rgb: 'rgb(21, 128, 61)' },
  red: { color: '#db342e', rgb: 'rgb(219, 52, 46)' },
  redBold: { color: '#db342e', rgb: 'rgb(219, 52, 46)', bold: true },
  redBoldItalic: { color: '#db342e', rgb: 'rgb(219, 52, 46)', bold: true, italic: true },
  blueBold: { color: '#15a85f', rgb: 'rgb(21, 168, 95)', bold: true },
  amberBold: { color: '#0f172a', rgb: 'rgb(15, 23, 42)', bold: true },
  tealBold: { color: '#15a85f', rgb: 'rgb(21, 168, 95)', bold: true },
  navyBold: { color: '#0f172a', rgb: 'rgb(15, 23, 42)', bold: true },
  darkBold: { color: '#0f172a', rgb: 'rgb(15, 23, 42)', bold: true },
  darkBoldItalicUnderline: {
    color: '#0f172a',
    rgb: 'rgb(15, 23, 42)',
    bold: true,
    italic: true,
    underline: true,
  },
  muted: { color: '#64748b', rgb: 'rgb(100, 116, 139)' },
};

function wrapZaloHtml(htmlLines: string[]): string {
  const body = htmlLines
    .map((line) => (line === '' ? '<div><br></div>' : `<div>${line}</div>`))
    .join('');
  return `<div style="font-family: 'Segoe UI', Arial, sans-serif; font-size: 14px; line-height: 1.55; color: rgb(30, 41, 59);">${body}</div>`;
}

function span(spec: ZaloStyleSpec, text: string): string {
  let content = escapeHtml(text);
  if (spec.italic) content = `<i>${content}</i>`;
  if (spec.underline) content = `<u>${content}</u>`;
  if (spec.bold) content = `<b>${content}</b>`;
  if (spec.color && spec.rgb) {
    const styleParts = [`color: ${spec.rgb}`];
    if (spec.bold) styleParts.push('font-weight: bold');
    if (spec.italic) styleParts.push('font-style: italic');
    if (spec.underline) styleParts.push('text-decoration: underline');
    return `<span style="${styleParts.join('; ')};"><font color="${spec.color}">${content}</font></span>`;
  }
  return content;
}

/**
 * 1. Báo Cáo Lượng Lúa Khô CHƯA XAY — khớp mẫu màu xanh lá / đỏ / đậm / nghiêng
 */
export function formatUngroundZaloHtml(plainText: string): string {
  const lines = plainText.split(/\r?\n/);
  const htmlLines = lines.map((line) => {
    // Dòng tiêu đề: "Dạ, e gửi Báo cáo Lượng Lúa khô CHƯA XAY đến ngày 03/12/2026"
    const headerMatch = line.match(
      /^(Dạ,\s*e(?:m)?\s*gửi\s+)(Báo cáo Lượng Lúa khô)(\s+)(CHƯA XAY)(\s+đến ngày\s+)(.+)$/i
    );
    if (headerMatch) {
      return (
        escapeHtml(headerMatch[1]) +
        span(ZALO_COLORS.greenBold, headerMatch[2]) +
        escapeHtml(headerMatch[3]) +
        span(ZALO_COLORS.red, headerMatch[4]) +
        escapeHtml(headerMatch[5]) +
        span(ZALO_COLORS.red, headerMatch[6])
      );
    }

    // Dòng tổng lượng: "Tổng lượng: 1.954 tấn (ước tính theo đầu lúa khô). 🌾 🌾 🌾"
    const totalMatch = line.match(/^(Tổng lượng:)(\s*)([^🌾]+?)(\s*🌾.*)?$/);
    if (totalMatch) {
      return (
        span(ZALO_COLORS.darkBold, totalMatch[1]) +
        escapeHtml(totalMatch[2]) +
        span(ZALO_COLORS.red, totalMatch[3]) +
        escapeHtml(totalMatch[4] || '')
      );
    }

    // "Trong đó:"
    if (/^Trong đó:\s*$/i.test(line)) {
      return span(ZALO_COLORS.darkBold, line);
    }

    // "Ghi chú: ..."
    if (/^Ghi chú:/i.test(line)) {
      return span(ZALO_COLORS.redBoldItalic, line);
    }

    return escapeHtml(line);
  });

  return wrapZaloHtml(htmlLines);
}

/**
 * 2. Báo Cáo Thu Mua / Lúa Tươi & Lúa Khô Nhập Ngày — khớp mẫu Zalo chuẩn:
 *    - Dòng 1: 🌾 🌾 + toàn bộ chữ đỏ đậm
 *    - Dòng 2: Tổng lượng xanh lá đậm + gạch chân
 *    - Các mục * Tổng lượng...: xanh lá đậm
 *    - Dòng  + Nhập sấy...: thụt 1 khoảng trắng + in nghiêng
 *    - * Ghi chú: & nội dung ghi chú: đỏ đậm + in nghiêng
 *    - Giữ nguyên các dòng trống phân đoạn
 */
export function formatDailyIntakeZaloHtml(plainText: string): string {
  const lines = plainText.split(/\r?\n/);
  let inNoteSection = false;

  const htmlLines = lines.map((line) => {
    if (!line.trim()) {
      inNoteSection = false;
      return '';
    }

    // "🌾 🌾 Dạ, e gửi Báo cáo Lúa tươi và Lúa khô nhập ngày 03/12/2026:"
    const headerMatch = line.match(
      /^((?:🌾\s*)*)(Dạ,\s*e(?:m)?\s*gửi\s+Báo cáo Lúa tươi và Lúa khô nhập ngày\s+.+)$/i
    );
    if (headerMatch) {
      return escapeHtml(headerMatch[1]) + span(ZALO_COLORS.redBold, headerMatch[2]);
    }

    // "Tổng lượng: 566.150 kg" -> xanh lá đậm + gạch chân
    if (/^Tổng lượng:/i.test(line)) {
      return span(ZALO_COLORS.greenBoldUnderline, line);
    }

    // "* Tổng lượng lúa tươi: ..." hoặc "* Tổng lượng Lúa khô ...:" -> xanh lá đậm
    if (/^\*\s*Tổng lượng\b/i.test(line)) {
      return span(ZALO_COLORS.greenBold, line);
    }

    // " + Nhập sấy CS1: 175.681 kg" -> giữ 1 khoảng trắng thụt đầu dòng + in nghiêng
    const facMatch = line.match(/^(\s*)(\+\s+.+)$/);
    if (facMatch) {
      const indent = facMatch[1] ? '&nbsp;'.repeat(facMatch[1].length) : '';
      return `${indent}<i>${escapeHtml(facMatch[2])}</i>`;
    }

    // "* Ghi chú:"
    if (/^\*\s*Ghi chú:/i.test(line)) {
      inNoteSection = true;
      return span(ZALO_COLORS.redBoldItalic, line);
    }

    if (inNoteSection) {
      return span(ZALO_COLORS.redBoldItalic, line);
    }

    return escapeHtml(line);
  });

  return wrapZaloHtml(htmlLines);
}

/**
 * 3. Báo Cáo Lức Xay (LỨC 1 / LỨC 2 / LỨC NSX)
 */
export function formatLucXayZaloHtml(plainText: string): string {
  const lines = plainText.split(/\r?\n/);
  const htmlLines = lines.map((line) => {
    // "Thứ Hai- Ngày 09/11/2026"
    const dateMatch = line.match(/^(.+?-\s*Ngày\s+)(.+)$/i);
    if (dateMatch) {
      return span(ZALO_COLORS.darkBold, dateMatch[1]) + span(ZALO_COLORS.redBold, dateMatch[2]);
    }

    // "* LỨC 1: Ca: KHÔI"
    const machineMatch = line.match(/^(\*\s*[^:]+:)(\s*Ca:\s*)(.*)$/i);
    if (machineMatch) {
      return (
        span(ZALO_COLORS.greenBold, machineMatch[1]) +
        escapeHtml(machineMatch[2]) +
        span(ZALO_COLORS.blueBold, machineMatch[3])
      );
    }

    // "- Lúa khô ... xay trong ca: 100.000 kg (Bồn: ... | Ghe: ...)"
    const luaKhoMatch = line.match(/^(- Lúa khô\s+)(.+?)(\s+xay trong ca:\s*)([\d.,]+\s*kg)(.*)$/i);
    if (luaKhoMatch) {
      return (
        escapeHtml(luaKhoMatch[1]) +
        span(ZALO_COLORS.amberBold, luaKhoMatch[2]) +
        escapeHtml(luaKhoMatch[3]) +
        span(ZALO_COLORS.redBold, luaKhoMatch[4]) +
        escapeHtml(luaKhoMatch[5])
      );
    }

    // "- Số lượng gạo sầy trong ca: 68.000 kg"
    const gaoMatch = line.match(/^(- Số lượng gạo sầy trong ca:\s*)([\d.,]+\s*kg.*)$/i);
    if (gaoMatch) {
      return escapeHtml(gaoMatch[1]) + span(ZALO_COLORS.blueBold, gaoMatch[2]);
    }

    // "- Bình quân: 15.000 kg/h"
    const avgMatch = line.match(/^(- Bình quân:\s*)(.+)$/i);
    if (avgMatch) {
      return escapeHtml(avgMatch[1]) + span(ZALO_COLORS.tealBold, avgMatch[2]);
    }

    // "- Số lượng trấu thu hồi: 20.000 kg"
    const trauMatch = line.match(/^(- Số lượng trấu thu hồi:\s*)([\d.,]+\s*kg.*)$/i);
    if (trauMatch) {
      return escapeHtml(trauMatch[1]) + span(ZALO_COLORS.greenBold, trauMatch[2]);
    }

    return escapeHtml(line);
  });

  return wrapZaloHtml(htmlLines);
}

/**
 * 4. Báo Cáo Xuất Trấu & Hợp Đồng (NhapTrauView)
 */
export function formatNhapTrauZaloHtml(plainText: string): string {
  const lines = plainText.split(/\r?\n/);
  let inContractSection = false;

  const htmlLines = lines.map((line) => {
    if (!line.trim()) return '';

    // Đoạn 1 header: "Dạ em gửi báo cáo xuất trấu ngày 22/12/2026" -> toàn dòng chữ đỏ đậm
    if (/^Dạ\s+em\s+gửi\s+báo cáo xuất trấu\s+ngày\s+.+$/i.test(line)) {
      inContractSection = false;
      return span(ZALO_COLORS.redBold, line);
    }

    // Đoạn 2 header: "Dạ em gửi báo cáo hợp đồng & xuất trấu:"
    const hdHeaderMatch = line.match(
      /^(Dạ\s+em\s+gửi\s+)(báo cáo hợp đồng\s*&\s*xuất trấu:.*)$/i
    );
    if (hdHeaderMatch) {
      inContractSection = true;
      return escapeHtml(hdHeaderMatch[1]) + span(ZALO_COLORS.blueBold, hdHeaderMatch[2]);
    }

    // "Ngày 10/11/2026"
    if (/^Ngày\s+\d{1,2}\/\d{1,2}\/\d{4}/i.test(line)) {
      return span(ZALO_COLORS.redBold, line);
    }

    // Đoạn 2 metrics ("Tổng tồn: ..." hoặc "Xuất HĐ: ... (kg)")
    if (inContractSection) {
      const contractMetricMatch = line.match(
        /^((?:Tổng tồn|Xuất HĐ):)(\s*)(.+)$/i
      );
      if (contractMetricMatch) {
        const isTotal = /^tổng/i.test(contractMetricMatch[1]);
        return (
          span(ZALO_COLORS.darkBold, contractMetricMatch[1]) +
          escapeHtml(contractMetricMatch[2]) +
          span(isTotal ? ZALO_COLORS.redBold : ZALO_COLORS.blueBold, contractMetricMatch[3])
        );
      }
    }

    // Đoạn 1 metrics: "Tổng lượng:", "Xuất HĐ:", "Xuất Cơ sở:", "Xuất Ngoài HĐ:"
    // -> Nhãn đỏ đậm + giá trị xanh lá đậm (khớp ảnh mẫu Zalo)
    const dailyMetricMatch = line.match(
      /^((?:Tổng lượng|Xuất HĐ|Xuất Cơ sở|Xuất Ngoài HĐ):)(\s*)(.+)$/i
    );
    if (dailyMetricMatch) {
      return (
        span(ZALO_COLORS.redBold, dailyMetricMatch[1]) +
        escapeHtml(dailyMetricMatch[2]) +
        span(ZALO_COLORS.greenBold, dailyMetricMatch[3])
      );
    }

    // "1_Xuất xe: ..." | "2_Xuất ghe: ..." -> đen đậm
    if (/^[12]_\s*Xuất\s+(?:xe|ghe):/i.test(line)) {
      return span(ZALO_COLORS.darkBold, line);
    }

    // "* Trong đó:" -> đen đậm nghiêng gạch chân (Đoạn 1) hoặc đen đậm (Đoạn 2)
    if (/^\*\s*Trong đó:/i.test(line)) {
      return inContractSection
        ? span(ZALO_COLORS.darkBold, line)
        : span(ZALO_COLORS.darkBoldItalicUnderline, line);
    }

    // "Tổng: 12 hợp đồng"
    if (/^Tổng:\s*\d+\s*hợp đồng/i.test(line)) {
      return span(ZALO_COLORS.darkBold, line);
    }

    // "* Xe ..." | "* Ghe ..."
    const vehicleGroupMatch = line.match(/^(\*\s*(?:Xe|Ghe)[^:]*:)(\s*)(.*)$/i);
    if (vehicleGroupMatch) {
      return (
        span(ZALO_COLORS.amberBold, vehicleGroupMatch[1]) +
        escapeHtml(vehicleGroupMatch[2]) +
        (vehicleGroupMatch[3] ? span(ZALO_COLORS.darkBold, vehicleGroupMatch[3]) : '')
      );
    }

    // Dòng chi tiết hợp đồng: "1_Chị Bé Bảy: 416.779 (kg) x 1.700đ =>(ngày hết HĐ 15/10/2026)"
    const contractLineMatch = line.match(/^(\d+_[^:]+:\s*)([\d.,]+\s*\(kg\))(.*?)(=>\s*\(.*\))?$/i);
    if (contractLineMatch) {
      return (
        span(ZALO_COLORS.darkBold, contractLineMatch[1]) +
        span(ZALO_COLORS.blueBold, contractLineMatch[2]) +
        escapeHtml(contractLineMatch[3] || '') +
        (contractLineMatch[4]
          ? span(ZALO_COLORS.redBoldItalic, contractLineMatch[4])
          : '')
      );
    }

    // Giữ khoảng trắng thụt lề đầu dòng (&nbsp;) cho "+ XNK:", "+ NSX:", "1_Trang Bến Tre: ..."
    const indentMatch = line.match(/^(\s+)(.+)$/);
    if (indentMatch) {
      return '&nbsp;'.repeat(indentMatch[1].length) + escapeHtml(indentMatch[2]);
    }

    return escapeHtml(line);
  });

  return wrapZaloHtml(htmlLines);
}

/**
 * 5. Báo Cáo Đăng Tài & Nhập Lúa (DangTaiView)
 */
export function formatDangTaiZaloHtml(plainText: string): string {
  const lines = plainText.split(/\r?\n/);
  const htmlLines = lines.map((line) => {
    if (!line.trim()) return '';

    // "🚛 BÁO CÁO ĐĂNG TÀI & NHẬP LÚA (...) - NGÀY 20/11/2026"
    const headerMatch = line.match(/^(🚛\s*BÁO CÁO ĐĂNG TÀI[^-]+-\s*)(NGÀY\s+.+)$/i);
    if (headerMatch) {
      return (
        span(ZALO_COLORS.greenBold, headerMatch[1]) +
        span(ZALO_COLORS.redBold, headerMatch[2])
      );
    }

    // "🏢 Đơn vị: CÔNG TY XNK CHƠN CHÍNH"
    if (/^🏢/.test(line)) {
      return span(ZALO_COLORS.navyBold, line);
    }

    // Đường kẻ phân cách
    if (/^-{5,}$/.test(line.trim())) {
      return span(ZALO_COLORS.muted, line);
    }

    // "• Đã cân hoàn tất: ..."
    const doneMatch = line.match(/^(•\s*Đã cân hoàn tất:)(\s*)(.+)$/i);
    if (doneMatch) {
      return (
        span(ZALO_COLORS.greenBold, doneMatch[1]) +
        escapeHtml(doneMatch[2]) +
        span(ZALO_COLORS.green, doneMatch[3])
      );
    }

    // "• Xe chưa cân / Đang chờ cân / Xe còn tồn: ..."
    const waitMatch = line.match(
      /^(•\s*(?:Xe chưa cân \/ còn tồn|Đang chờ cân|Xe còn tồn \/ chưa cân):)(\s*)(.+)$/i
    );
    if (waitMatch) {
      const isNone = /đã cân hết|không có xe tồn/i.test(waitMatch[3]);
      return (
        span(isNone ? ZALO_COLORS.greenBold : ZALO_COLORS.redBold, waitMatch[1]) +
        escapeHtml(waitMatch[2]) +
        span(isNone ? ZALO_COLORS.green : ZALO_COLORS.red, waitMatch[3])
      );
    }

    // "• Tổng xe..."
    const totalMatch = line.match(/^(•\s*Tổng xe[^:]*:)(\s*)(.+)$/i);
    if (totalMatch) {
      return (
        span(ZALO_COLORS.darkBold, totalMatch[1]) +
        escapeHtml(totalMatch[2]) +
        span(ZALO_COLORS.blueBold, totalMatch[3])
      );
    }

    // "🌾 CHI TIẾT THEO LOẠI LÚA:"
    if (/^🌾/.test(line)) {
      return span(ZALO_COLORS.amberBold, line);
    }

    return escapeHtml(line);
  });

  return wrapZaloHtml(htmlLines);
}

/**
 * 5. Báo Cáo Tiến Độ & Thu Mua Tổng Hợp (gửi Sếp Duy / nhóm Thu Mua)
 */
export function formatProgressZaloHtml(plainText: string): string {
  const lines = plainText.split(/\r?\n/);
  const htmlLines = lines.map((line) => {
    if (!line.trim()) return '';

    if (/^(?:🌾\s*)*Dạ\s+(?:sếp|em|,)/i.test(line)) {
      return span(ZALO_COLORS.redBold, line);
    }
    if (/^Tổng thực nhận:|^-\s*(?:Đạt tổng thể|Thực tế nhận tổng lượng):/i.test(line)) {
      return span(ZALO_COLORS.greenBoldUnderline, line);
    }
    if (/^\*\s*Lưu ý:|^\*\s*Ghi chú:|^\*\s*Thiếu tab/i.test(line)) {
      return span(ZALO_COLORS.redBoldItalic, line);
    }
    if (/^\*\s*Cơ cấu|^\*\s*Đối chiếu|^Theo từng ngày:/i.test(line)) {
      return span(ZALO_COLORS.greenBold, line);
    }
    if (/^-\s*/.test(line)) {
      return span(ZALO_COLORS.darkBold, line);
    }
    return escapeHtml(line);
  });
  return wrapZaloHtml(htmlLines);
}
