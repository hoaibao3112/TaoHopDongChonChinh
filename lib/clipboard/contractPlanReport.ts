import {
  StyledLine,
  StyledSegment,
  renderStyledLinesToHtml,
} from './richZaloCopy';

export interface ParsedContractPlanReport {
  normalizedPlainText: string;
  html: string;
  lines: StyledLine[];
  stats: {
    dayCount: number;
    totalKg: number;
  };
}

export const SAMPLE_CONTRACT_REPORT_TEXT = `Dạ em gửi BÁO CÁO ngày 01/12/2026 về kế hoạch nhận lúa theo HỢP ĐỒNG từ ngày 02/12/2026 đến 27/12/2026.Thay đổi kế hoạch nhận từ ngày 03/12/2026 đến ngày 07/12/2026 do phát sinh hợp đồng ký mới ngày 30/11/2026.
👉 Trong đó: 🌾 🌾 🌾

1. Kế hoạch nhận lúa THỨ 4 ngày 02/12/2026 là 585.000 kg
- Lúa tươi OM18: 100.000 kg
- Lúa tươi ST24: 75.000 kg ( LÚA NHÀ )
- Lúa khô OM18: 200.000 Kg
- Lúa khô OM18: 140.000 Kg (dự kiến)
- Nếp khô 4625: 70.000 kg

2. Kế hoạch nhận lúa THỨ 5 ngày 03/12/2026 là 721.000 kg (dự kiến)
- Lúa tươi OM18: 100.000 kg
- Lúa tươi OM18: 36.000 kg ( LÚA NHÀ )
- Lúa khô OM18: 585.000 Kg

3. Kế hoạch nhận lúa THỨ 6 ngày 04/12/2026 là 290.000 kg (dự kiến)
- Lúa tươi OM18: 150.000 kg
- Lúa khô OM18: 140.000 kg

4. Kế hoạch nhận lúa THỨ 2 ngày 07/12/2026 là 285.000 kg (dự kiến)
- Lúa khô OM18: 285.000 kg

5. Kế hoạch nhận lúa CHỦ NHẬT ngày 13/12/2026 là 100.000 kg (dự kiến)
- Lúa tươi OM18: 100.000 kg

6. Kế hoạch nhận lúa THỨ 2 ngày 14/12/2026 là 100.000 kg (dự kiến)
- Lúa tươi OM18: 100.000 kg

7. Kế hoạch nhận lúa THỨ 3 ngày 15/12/2026 là 50.000 kg (dự kiến)
- Lúa tươi OM18: 50.000 kg

8. Kế hoạch nhận lúa THỨ 5 ngày 17/12/2026 là 170.000 kg (dự kiến)
- Nếp tươi 4625: 100.000 kg
- Lúa tươi OM18: 70.000 kg

9. Kế hoạch nhận lúa THỨ 6 ngày 18/12/2026 là 100.000 kg
- Nếp tươi 4625: 50.000 kg (dự kiến)
- Lúa tươi OM18: 50.000 kg

10. Kế hoạch nhận lúa THỨ 7 ngày 19/12/2026 là 100.000 kg
- Nếp tươi 4625: 50.000 kg
- Lúa tươi OM18: 50.000 kg

11. Kế hoạch nhận lúa CHỦ NHẬT ngày 20/12/2026 là 50.000 kg
- Nếp tươi 4625: 50.000 kg

12. Kế hoạch nhận lúa THỨ 2 ngày 21/12/2026 là 100.000 kg
- Nếp tươi 4625: 50.000 kg
- Lúa tươi OM18: 50.000 kg

13. Kế hoạch nhận lúa THỨ 3 ngày 22/12/2026 là 50.000 kg
- Lúa tươi OM18: 50.000 kg

14. Kế hoạch nhận lúa THỨ 4 ngày 23/12/2026 là 50.000 kg
- Nếp tươi 4625: 50.000 kg

15. Kế hoạch nhận lúa THỨ 5 ngày 24/12/2026 là 50.000 kg
- Nếp tươi 4625: 50.000 kg

16. Kế hoạch nhận lúa THỨ 6 ngày 25/12/2026 là 50.000 kg
- Nếp tươi 4625: 50.000 kg

17. Kế hoạch nhận lúa THỨ 7 ngày 26/12/2026 là 50.000 kg
- Nếp tươi 4625: 50.000 kg

18. Kế hoạch nhận lúa CHỦ NHẬT ngày 27/12/2026 là 50.000 kg
- Nếp tươi 4625: 50.000 kg

GHI CHÚ:
- Ngày 02/12/2026: lúa khô OM18 140.000 kg là lượng dự kiến, các loại còn lại đã chốt.
- Từ ngày 03/12 đến 17/12/2026: toàn bộ lượng nhận là lượng dự kiến.`;

const NUMBERED_DAY_RE = /^\d+\.\s*Kế hoạch\b/i;
const NOTE_HEADER_RE = /^GHI CHÚ\s*:/i;
const TRONG_DO_RE = /^(?:👉\s*)?Trong đó\s*:/i;

function parseVietnameseKgNumber(numStr: string): number {
  const digits = numStr.replace(/[.,\s]/g, '');
  const val = parseInt(digits, 10);
  return Number.isFinite(val) ? val : 0;
}

/**
 * Chuẩn hóa khoảng cách dòng cho báo cáo kế hoạch nhận lúa theo hợp đồng:
 * - Gỡ khoảng trắng kép thừa trong dòng (vd "ngày  03/12/2026" -> "ngày 03/12/2026")
 * - Đảm bảo dấu gạch đầu dòng có 1 khoảng trắng ("-Lúa" -> "- Lúa")
 * - Đảm bảo luôn có đúng 1 dòng trống trước mỗi mục "1. Kế hoạch...", "2. Kế hoạch...", sau "Trong đó:", và trước "GHI CHÚ:"
 */
export function normalizeContractPlanSpacing(rawText: string): string[] {
  const rawLines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim().replace(/\s{2,}/g, ' '))
    .map((l) => l.replace(/^-([^\s])/, '- $1'));

  const out: string[] = [];
  let seenTrongDo = false;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (!line) {
      // Giữ tối đa 1 dòng trống liên tiếp (không đặt dòng trống ở đầu file)
      if (out.length > 0 && out[out.length - 1] !== '') {
        out.push('');
      }
      continue;
    }

    const isNumbered = NUMBERED_DAY_RE.test(line);
    const isNoteHeader = NOTE_HEADER_RE.test(line);
    const isTrongDo = TRONG_DO_RE.test(line);

    if ((isNumbered || isNoteHeader) && out.length > 0 && out[out.length - 1] !== '') {
      out.push('');
    }

    out.push(line);

    if (isTrongDo) {
      seenTrongDo = true;
      // Kiểm tra dòng tiếp theo nếu không phải dòng trống thì chèn 1 dòng trống sau "👉 Trong đó: 🌾 🌾 🌾"
      const nextNonEmpty = rawLines[i + 1];
      if (nextNonEmpty && nextNonEmpty !== '') {
        out.push('');
      }
    } else if (seenTrongDo && out.length >= 2 && out[out.length - 2] === '' && line === '') {
      out.pop();
    }
  }

  while (out.length > 0 && out[out.length - 1] === '') {
    out.pop();
  }

  return out;
}

/**
 * Tô màu dòng mở đầu ("Dạ em gửi BÁO CÁO ngày ... về kế hoạch nhận lúa theo HỢP ĐỒNG từ ngày ... đến ..."):
 * - Toàn dòng in đậm
 * - "BÁO CÁO", "HỢP ĐỒNG": Đỏ đậm
 * - Ngày nằm trong đoạn "từ ngày DD/MM/YYYY đến DD/MM/YYYY" ngay sau HỢP ĐỒNG: Xanh lá đậm
 * - Các ngày còn lại (ngày gửi báo cáo, ngày trong "Thay đổi kế hoạch...", "ký mới ngày..."): Đỏ đậm
 */
function styleOpeningLine(line: string): StyledSegment[] {
  // Tìm khoảng chữ thuộc "từ ngày ... đến ..." ngay trong mệnh đề kế hoạch hợp đồng đầu tiên
  const greenRangeMatch = line.match(
    /HỢP ĐỒNG\s+từ\s+ngày\s+\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s+đến(?:\s+ngày)?\s+\d{1,2}\/\d{1,2}(?:\/\d{2,4})?/i
  );
  const greenStart = greenRangeMatch && greenRangeMatch.index !== undefined ? greenRangeMatch.index : -1;
  const greenEnd = greenRangeMatch ? greenStart + greenRangeMatch[0].length : -1;

  const tokenRe = /(BÁO CÁO|HỢP ĐỒNG|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/g;
  const segments: StyledSegment[] = [];
  let lastIndex = 0;

  for (const match of line.matchAll(tokenRe)) {
    const idx = match.index ?? 0;
    const token = match[0];

    if (idx > lastIndex) {
      segments.push({ text: line.slice(lastIndex, idx), color: 'dark', bold: true });
    }

    const isDate = /^\d{1,2}\/\d{1,2}/.test(token);
    const inGreenRange = isDate && greenStart !== -1 && idx >= greenStart && idx + token.length <= greenEnd;

    segments.push({
      text: token,
      color: inGreenRange ? 'green' : 'red',
      bold: true,
    });

    lastIndex = idx + token.length;
  }

  if (lastIndex < line.length) {
    segments.push({ text: line.slice(lastIndex), color: 'dark', bold: true });
  }

  return segments.length > 0 ? segments : [{ text: line, color: 'dark', bold: true }];
}

/**
 * Tô màu dòng kế hoạch theo ngày:
 * vd: "1. Kế hoạch nhận lúa THỨ 4 ngày 02/12/2026 là 585.000 kg (dự kiến)"
 */
function styleNumberedPlanLine(line: string): { segments: StyledSegment[]; kg: number } {
  const segments: StyledSegment[] = [];
  let extractedKg = 0;

  // Tách phần ghi chú trong ngoặc ở cuối dòng như "(dự kiến)"
  let mainPart = line;
  let trailingParen = '';
  const parenMatch = line.match(/(\s*\([^)]+\)\s*)$/);
  if (parenMatch) {
    trailingParen = parenMatch[1];
    mainPart = line.slice(0, line.length - trailingParen.length);
  }

  // Tách các token đặc biệt trong mainPart: Thứ (THỨ 2..7 / CHỦ NHẬT) và số lượng trước kg ("585.000")
  const tokenRe = /(CHỦ NHẬT|THỨ\s+[2-7]|THỨ\s+(?:HAI|BA|TƯ|NĂM|SÁU|BẢY)|(?<=là\s+)\d[\d.,]*(?=\s*(?:kg|Kg|KG|tấn)))/gi;
  let lastIdx = 0;

  for (const match of mainPart.matchAll(tokenRe)) {
    const idx = match.index ?? 0;
    const token = match[0];

    if (idx > lastIdx) {
      segments.push({ text: mainPart.slice(lastIdx, idx), color: 'dark', bold: true });
    }

    if (/^\d/.test(token)) {
      extractedKg = parseVietnameseKgNumber(token);
      segments.push({ text: token, color: 'green', bold: true });
    } else {
      segments.push({ text: token, color: 'red', bold: true });
    }

    lastIdx = idx + token.length;
  }

  if (lastIdx < mainPart.length) {
    segments.push({ text: mainPart.slice(lastIdx), color: 'dark', bold: true });
  }

  if (trailingParen) {
    const leadingSpaces = trailingParen.match(/^\s*/)?.[0] || '';
    const inner = trailingParen.trim();
    if (leadingSpaces) {
      segments.push({ text: leadingSpaces, color: 'dark', bold: true });
    }
    segments.push({
      text: inner,
      color: 'red',
      bold: /LÚA NHÀ/i.test(inner),
      italic: true,
    });
  }

  return { segments, kg: extractedKg };
}

/**
 * Tô màu dòng chi tiết loại lúa ("- Lúa tươi ST24: 75.000 kg ( LÚA NHÀ )", "(dự kiến)", "(trong đó 170 tấn lượng đã chốt)")
 */
function styleBulletDetailLine(line: string): StyledSegment[] {
  const segments: StyledSegment[] = [];
  const parenRe = /(\([^)]+\))/g;
  let lastIdx = 0;

  for (const match of line.matchAll(parenRe)) {
    const idx = match.index ?? 0;
    const token = match[0];
    if (idx > lastIdx) {
      segments.push({ text: line.slice(lastIdx, idx), color: 'default' });
    }
    segments.push({
      text: token,
      color: 'red',
      bold: /LÚA NHÀ/i.test(token),
      italic: true,
    });
    lastIdx = idx + token.length;
  }

  if (lastIdx < line.length) {
    segments.push({ text: line.slice(lastIdx), color: 'default' });
  }

  return segments.length > 0 ? segments : [{ text: line, color: 'default' }];
}

/**
 * Tô màu một dòng trong mục GHI CHÚ sao cho dễ đọc, không bị toàn bộ màu đỏ:
 * - Nhãn đầu dòng trước ":" (vd "- Ngày 06/12/2026:", "- Từ ngày 07/12 đến 17/12/2026:", "- Nếp tươi:"): chữ đen đậm, riêng ngày tô cam đậm (nằm trong bảng 5 màu chuẩn của Zalo PC).
 * - Nội dung sau ":": chữ đen thường dễ đọc; nhấn mạnh:
 *   + "đã chốt": xanh lá đậm
 *   + "lượng dự kiến" / "dự kiến": đỏ nghiêng
 *   + Ngày (09/12, 11/12...): cam đậm
 *   + Khối lượng (50.000 kg...): đen đậm
 *   + Phần trong ngoặc (...): in nghiêng nhẹ để phân biệt ghi chú phụ
 */
function tokenizeNoteText(text: string, baseItalic = false): StyledSegment[] {
  const tokenRe =
    /(lượng dự kiến|dự kiến|đã chốt|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|\d[\d.,]*\s*(?:kg|Kg|KG|tấn))/gi;
  const segments: StyledSegment[] = [];
  let lastIdx = 0;

  for (const match of text.matchAll(tokenRe)) {
    const idx = match.index ?? 0;
    const token = match[0];
    if (idx > lastIdx) {
      segments.push({ text: text.slice(lastIdx, idx), color: 'default', italic: baseItalic });
    }

    if (/^(?:lượng )?dự kiến$/i.test(token)) {
      segments.push({ text: token, color: 'red', italic: true });
    } else if (/^đã chốt$/i.test(token)) {
      segments.push({ text: token, color: 'green', bold: true, italic: baseItalic });
    } else if (/^\d{1,2}\/\d{1,2}/.test(token)) {
      segments.push({ text: token, color: 'orange', bold: true, italic: baseItalic });
    } else {
      segments.push({ text: token, color: 'dark', bold: true, italic: baseItalic });
    }

    lastIdx = idx + token.length;
  }

  if (lastIdx < text.length) {
    segments.push({ text: text.slice(lastIdx), color: 'default', italic: baseItalic });
  }

  return segments.length > 0 ? segments : [{ text, color: 'default', italic: baseItalic }];
}

function styleNoteDetailLine(line: string): StyledSegment[] {
  const segments: StyledSegment[] = [];
  const colonIdx = line.indexOf(':');
  let body = line;

  if (colonIdx !== -1 && colonIdx <= 60) {
    const labelPart = line.slice(0, colonIdx + 1);
    body = line.slice(colonIdx + 1);

    // Tô phần nhãn đầu dòng: chữ đen đậm + ngày cam đậm (hỗ trợ trên Zalo PC)
    const dateRe = /(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/g;
    let last = 0;
    for (const m of labelPart.matchAll(dateRe)) {
      const idx = m.index ?? 0;
      if (idx > last) {
        segments.push({ text: labelPart.slice(last, idx), color: 'dark', bold: true });
      }
      segments.push({ text: m[0], color: 'orange', bold: true });
      last = idx + m[0].length;
    }
    if (last < labelPart.length) {
      segments.push({ text: labelPart.slice(last), color: 'dark', bold: true });
    }
  }

  // Tách các đoạn trong ngoặc (...) để in nghiêng dịu mắt mà vẫn giữ từ khóa màu
  const parenRe = /(\([^)]+\))/g;
  let lastBody = 0;
  for (const m of body.matchAll(parenRe)) {
    const idx = m.index ?? 0;
    if (idx > lastBody) {
      segments.push(...tokenizeNoteText(body.slice(lastBody, idx), false));
    }
    segments.push(...tokenizeNoteText(m[0], true));
    lastBody = idx + m[0].length;
  }
  if (lastBody < body.length) {
    segments.push(...tokenizeNoteText(body.slice(lastBody), false));
  }

  return segments.length > 0 ? segments : [{ text: line, color: 'default' }];
}

export function parseContractReportText(rawText: string): ParsedContractPlanReport {
  const normalizedLines = normalizeContractPlanSpacing(rawText);
  const styledLines: StyledLine[] = [];
  let inNoteSection = false;
  let dayCount = 0;
  let totalKg = 0;

  for (const line of normalizedLines) {
    if (!line) {
      styledLines.push({ isBlank: true, segments: [] });
      continue;
    }

    if (NOTE_HEADER_RE.test(line)) {
      inNoteSection = true;
      styledLines.push({
        segments: [{ text: line, color: 'red', bold: true }],
      });
      continue;
    }

    if (inNoteSection) {
      styledLines.push({
        segments: styleNoteDetailLine(line),
      });
      continue;
    }

    if (TRONG_DO_RE.test(line)) {
      const m = line.match(/^((?:👉\s*)?)(Trong đó:)(.*)$/i);
      if (m) {
        styledLines.push({
          segments: [
            ...(m[1] ? [{ text: m[1], color: 'default' as const }] : []),
            { text: m[2], color: 'dark' as const, bold: true },
            ...(m[3] ? [{ text: m[3], color: 'default' as const }] : []),
          ],
        });
      } else {
        styledLines.push({ segments: [{ text: line, color: 'dark', bold: true }] });
      }
      continue;
    }

    if (NUMBERED_DAY_RE.test(line)) {
      dayCount += 1;
      const parsed = styleNumberedPlanLine(line);
      totalKg += parsed.kg;
      styledLines.push({ segments: parsed.segments });
      continue;
    }

    if (
      /BÁO CÁO|HỢP ĐỒNG|Thay đổi kế hoạch|Dạ em gửi|Dạ,\s*e/i.test(line) &&
      !line.startsWith('-')
    ) {
      styledLines.push({ segments: styleOpeningLine(line) });
      continue;
    }

    if (line.startsWith('-')) {
      styledLines.push({ segments: styleBulletDetailLine(line) });
      continue;
    }

    // Các dòng mở đầu tiếp nối (vd dòng "từ ngày ... do phát sinh..." nếu người dùng tự xuống dòng)
    if (dayCount === 0 && /\d{1,2}\/\d{1,2}/.test(line)) {
      styledLines.push({ segments: styleOpeningLine(line) });
      continue;
    }

    styledLines.push({ segments: [{ text: line, color: 'default' }] });
  }

  return {
    normalizedPlainText: normalizedLines.join('\n'),
    html: renderStyledLinesToHtml(styledLines),
    lines: styledLines,
    stats: {
      dayCount,
      totalKg,
    },
  };
}
