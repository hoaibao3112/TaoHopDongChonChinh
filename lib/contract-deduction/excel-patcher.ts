import PizZip from 'pizzip';
import * as XLSX from 'xlsx';
import { CellPatchInstruction } from './types';

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function isoToExcelSerial(isoDate: string): number {
  const m = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    throw new Error(`Ngày không hợp lệ (cần YYYY-MM-DD): ${isoDate}`);
  }
  const yyyy = Number(m[1]);
  const mm = Number(m[2]);
  const dd = Number(m[3]);
  const utcMs = Date.UTC(yyyy, mm - 1, dd);
  return Math.round(utcMs / 86400000) + 25569;
}

function colLettersToIndex(letters: string): number {
  let n = 0;
  for (let i = 0; i < letters.length; i++) {
    n = n * 26 + (letters.charCodeAt(i) - 64);
  }
  return n;
}

function findSheetXmlPath(zip: PizZip, targetSheetName: string): string {
  const wbFile = zip.file('xl/workbook.xml');
  const relsFile = zip.file('xl/_rels/workbook.xml.rels');
  if (!wbFile || !relsFile) {
    throw new Error('File Excel thiếu xl/workbook.xml hoặc xl/_rels/workbook.xml.rels');
  }

  const wbXml = wbFile.asText();
  const relsXml = relsFile.asText();

  const sheetTags = wbXml.match(/<sheet\s+[^>]+>/g) || [];
  let matchedRid = '';

  const normalizeName = (s: string) => s.normalize('NFC').trim().toUpperCase();
  const targetNorm = normalizeName(targetSheetName);

  for (const tag of sheetTags) {
    const nameMatch = tag.match(/name="([^"]+)"/);
    const ridMatch = tag.match(/r:id="([^"]+)"/);
    if (!nameMatch || !ridMatch) continue;
    const rawName = nameMatch[1];
    if (normalizeName(rawName) === targetNorm) {
      matchedRid = ridMatch[1];
      break;
    }
  }

  if (!matchedRid) {
    for (const tag of sheetTags) {
      const nameMatch = tag.match(/name="([^"]+)"/);
      const ridMatch = tag.match(/r:id="([^"]+)"/);
      if (nameMatch && ridMatch && normalizeName(nameMatch[1]).includes('CHI TIẾT HĐ')) {
        matchedRid = ridMatch[1];
        break;
      }
    }
  }

  if (!matchedRid) {
    throw new Error(`Không tìm thấy sheet "${targetSheetName}" trong workbook.xml`);
  }

  const relRegex = new RegExp(`<Relationship[^>]*Id="${matchedRid}"[^>]*Target="([^"]+)"`, 'i');
  const relMatch = relsXml.match(relRegex) ||
    relsXml.match(new RegExp(`<Relationship[^>]*Target="([^"]+)"[^>]*Id="${matchedRid}"`, 'i'));

  if (!relMatch) {
    throw new Error(`Không tìm thấy Relationship cho r:id=${matchedRid}`);
  }

  let target = relMatch[1].replace(/^\/+/, '');
  if (!target.startsWith('xl/')) {
    target = `xl/${target}`;
  }
  return target;
}

function extractSharedStrings(zip: PizZip): string[] {
  const ssFile = zip.file('xl/sharedStrings.xml');
  if (!ssFile) return [];
  const ssXml = ssFile.asText();
  const items = ssXml.match(/<si>[\s\S]*?<\/si>/g) || [];
  return items.map((si) => {
    const parts = Array.from(si.matchAll(/<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/g)).map((m) =>
      m[1]
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
    );
    return parts.join('');
  });
}

function learnStatusStyleIds(
  sheetXml: string,
  sharedStrings: string[]
): Map<string, string> {
  const counts = new Map<string, Map<string, number>>();
  const cellRe = /<c\s+r="W(\d+)"([^>]*)>(?:[\s\S]*?<v>(\d+)<\/v>)?/g;

  for (const m of sheetXml.matchAll(cellRe)) {
    const rowNum = Number(m[1]);
    if (rowNum < 3) continue;
    const attrs = m[2] || '';
    const styleMatch = attrs.match(/s="(\d+)"/);
    if (!styleMatch) continue;
    const styleId = styleMatch[1];
    const tMatch = attrs.match(/t="([^"]+)"/);
    if (tMatch && tMatch[1] === 's' && m[3] !== undefined) {
      const label = (sharedStrings[Number(m[3])] || '').trim().toUpperCase();
      if (!label) continue;
      if (!counts.has(label)) counts.set(label, new Map());
      const styleMap = counts.get(label)!;
      // Ưu tiên style ở các dòng hợp đồng mới (row >= 1800) hơn dòng rất cũ
      const weight = rowNum >= 1800 ? 10 : 1;
      styleMap.set(styleId, (styleMap.get(styleId) || 0) + weight);
    }
  }

  const dominant = new Map<string, string>();
  for (const [label, styleMap] of counts.entries()) {
    let bestStyle = '';
    let bestScore = -1;
    for (const [sid, score] of styleMap.entries()) {
      if (score > bestScore) {
        bestScore = score;
        bestStyle = sid;
      }
    }
    if (bestStyle) dominant.set(label, bestStyle);
  }
  return dominant;
}

function learnColumnDefaultStyles(sheetXml: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const col of ['H', 'Q', 'R', 'S', 'U', 'V', 'W']) {
    const re = new RegExp(`<c\\s+r="${col}21\\d\\d"[^>]*s="(\\d+)"`, 'g');
    const matches = Array.from(sheetXml.matchAll(re));
    if (matches.length > 0) {
      result.set(col, matches[matches.length - 1][1]);
      continue;
    }
    const fallback = sheetXml.match(new RegExp(`<c\\s+r="${col}\\d+"[^>]*s="(\\d+)"`));
    if (fallback) {
      result.set(col, fallback[1]);
    }
  }
  return result;
}

function findRowRange(
  sheetXml: string,
  rowNumber: number
): { start: number; end: number; openTag: string; inner: string } | null {
  const match = new RegExp(`<row\\s+r="${rowNumber}"(?=\\s|\\/?\\>)`).exec(sheetXml);
  if (!match) return null;
  const start = match.index;

  const openEnd = sheetXml.indexOf('>', start);
  if (openEnd === -1) return null;

  if (sheetXml[openEnd - 1] === '/') {
    return {
      start,
      end: openEnd + 1,
      openTag: sheetXml.slice(start, openEnd).replace(/\/$/, '') + '>',
      inner: '',
    };
  }

  const closeStart = sheetXml.indexOf('</row>', openEnd);
  if (closeStart === -1) return null;

  return {
    start,
    end: closeStart + '</row>'.length,
    openTag: sheetXml.slice(start, openEnd + 1),
    inner: sheetXml.slice(openEnd + 1, closeStart),
  };
}

function findCellInRowInner(
  inner: string,
  cellAddr: string
): { start: number; end: number; attrs: string; body: string } | null {
  const re = new RegExp(
    `<c\\s+r="${cellAddr}"([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/c>)`
  );
  const m = re.exec(inner);
  if (!m) return null;
  return {
    start: m.index,
    end: m.index + m[0].length,
    attrs: m[1] || '',
    body: m[2] || '',
  };
}

function extractAttrStyle(attrs: string, fallbackStyle?: string): string {
  const m = attrs.match(/\bs="(\d+)"/);
  if (m) return m[1];
  return fallbackStyle || '';
}

function buildNumericAdditionTag(
  addr: string,
  attrs: string,
  body: string,
  addedDelta: number,
  sharedStrings: string[],
  fallbackStyle?: string
): string {
  const sid = extractAttrStyle(attrs, fallbackStyle);
  const sAttr = sid ? ` s="${sid}"` : '';
  const prev = extractNumericOrStringFromBody(attrs, body, sharedStrings);
  const nextTotal = Math.round(prev.num + addedDelta);

  // Bảo toàn <f> nếu ô vốn đang dùng công thức (vd: 10000000+35000000) để không lệch calcChain.xml
  const fMatch = body.match(/<f(?:\s+[^>]*)?>([\s\S]*?)<\/f>/);
  if (fMatch && fMatch[1].trim() && !/shared/i.test(fMatch[0])) {
    const prevExpr = fMatch[1].trim();
    const safeExpr = /^[0-9+\s.()]+$/.test(prevExpr)
      ? `${prevExpr}+${Math.round(addedDelta)}`
      : `(${prevExpr})+${Math.round(addedDelta)}`;
    return `<c r="${addr}"${sAttr}><f>${escapeXml(safeExpr)}</f><v>${nextTotal}</v></c>`;
  }

  return `<c r="${addr}"${sAttr}><v>${nextTotal}</v></c>`;
}

function upsertCellInRowInner(
  inner: string,
  col: string,
  rowNumber: number,
  buildReplacement: (existingAttrs: string, existingBody: string) => string
): string {
  const addr = `${col}${rowNumber}`;
  const found = findCellInRowInner(inner, addr);
  if (found) {
    const newTag = buildReplacement(found.attrs, found.body);
    return inner.slice(0, found.start) + newTag + inner.slice(found.end);
  }

  // Nếu cell chưa tồn tại trong <row>, chèn đúng thứ tự cột
  const targetIdx = colLettersToIndex(col);
  const cellMatches = Array.from(inner.matchAll(/<c\s+r="([A-Z]+)\d+"[\s\S]*?(?:\/>|<\/c>)/g));
  const newTag = buildReplacement('', '');

  for (const m of cellMatches) {
    if (colLettersToIndex(m[1]) > targetIdx) {
      const pos = m.index ?? 0;
      return inner.slice(0, pos) + newTag + inner.slice(pos);
    }
  }
  return inner + newTag;
}

function extractNumericOrStringFromBody(
  attrs: string,
  body: string,
  sharedStrings: string[]
): { num: number; text: string } {
  const tMatch = attrs.match(/\bt="([^"]+)"/);
  const cellType = tMatch ? tMatch[1] : '';

  if (cellType === 'inlineStr') {
    const text = Array.from(body.matchAll(/<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/g))
      .map((m) => m[1])
      .join('');
    return { num: 0, text };
  }

  const vMatch = body.match(/<v>([\s\S]*?)<\/v>/);
  const rawVal = vMatch ? vMatch[1].trim() : '';

  if (cellType === 's') {
    const idx = Number(rawVal);
    const text = Number.isFinite(idx) && sharedStrings[idx] ? sharedStrings[idx] : '';
    return { num: 0, text };
  }

  const num = Number(rawVal);
  return {
    num: Number.isFinite(num) ? num : 0,
    text: rawVal,
  };
}

/**
 * Sửa trực tiếp các ô XML cần thiết trong `CHI TIẾT HĐ 2026` bằng PizZip
 * để giữ nguyên 100% công thức SharedFormula, styles, comments và các sheet khác.
 */
export function applyContractDeductionPatchesToWorkbook(
  contractBuffer: ArrayBuffer | Uint8Array | Buffer,
  targetSheetName: string,
  instructions: CellPatchInstruction[],
  expectedContractKgByRow?: Map<number, number>
): Uint8Array {
  const inputUint8 =
    contractBuffer instanceof Uint8Array
      ? contractBuffer
      : new Uint8Array(contractBuffer);

  const zip = new PizZip(inputUint8);
  const sheetXmlPath = findSheetXmlPath(zip, targetSheetName || 'CHI TIẾT HĐ 2026');
  const sheetFile = zip.file(sheetXmlPath);
  if (!sheetFile) {
    throw new Error(`Không đọc được XML sheet tại ${sheetXmlPath}`);
  }

  let sheetXml = sheetFile.asText();
  const sharedStrings = extractSharedStrings(zip);
  const sharedStringIndex = new Map<string, number>();
  sharedStrings.forEach((txt, idx) => {
    const norm = txt.trim().toUpperCase();
    if (norm && !sharedStringIndex.has(norm)) {
      sharedStringIndex.set(norm, idx);
    }
  });

  const statusStyleIds = learnStatusStyleIds(sheetXml, sharedStrings);
  const colDefaultStyles = learnColumnDefaultStyles(sheetXml);

  for (const instr of instructions) {
    const rowRange = findRowRange(sheetXml, instr.rowNumber);
    if (!rowRange) {
      throw new Error(`Không tìm thấy dòng ${instr.rowNumber} trong sheet ${targetSheetName}`);
    }

    let inner = rowRange.inner;

    // 1. Sửa NGÀY NHẬN HÀNG DỰ KIẾN (H) nếu user có chỉnh sửa
    if (instr.newExpectedDateIso !== undefined && instr.newExpectedDateIso !== null) {
      const trimmedIso = instr.newExpectedDateIso.trim();
      inner = upsertCellInRowInner(inner, 'H', instr.rowNumber, (attrs) => {
        const sid = extractAttrStyle(attrs, colDefaultStyles.get('H'));
        const sAttr = sid ? ` s="${sid}"` : '';
        if (!trimmedIso) {
          return `<c r="H${instr.rowNumber}"${sAttr}/>`;
        }
        const serial = isoToExcelSerial(trimmedIso);
        return `<c r="H${instr.rowNumber}"${sAttr}><v>${serial}</v></c>`;
      });
    }

    // 2. Cộng thêm TRỪ CỌC (Q)
    if (instr.addedDeposit !== undefined && instr.addedDeposit > 0) {
      inner = upsertCellInRowInner(inner, 'Q', instr.rowNumber, (attrs, body) =>
        buildNumericAdditionTag(
          `Q${instr.rowNumber}`,
          attrs,
          body,
          instr.addedDeposit || 0,
          sharedStrings,
          colDefaultStyles.get('Q')
        )
      );
    }

    // 3. Cập nhật NGÀY TRỪ CỌC (R)
    if (instr.deductDateIso) {
      const serial = isoToExcelSerial(instr.deductDateIso);
      inner = upsertCellInRowInner(inner, 'R', instr.rowNumber, (attrs) => {
        const sid = extractAttrStyle(attrs, colDefaultStyles.get('R'));
        const sAttr = sid ? ` s="${sid}"` : '';
        return `<c r="R${instr.rowNumber}"${sAttr}><v>${serial}</v></c>`;
      });
    }

    // 4. Nối PHƯƠNG TIỆN (S)
    if (instr.appendVehiclesText && instr.appendVehiclesText.trim()) {
      inner = upsertCellInRowInner(inner, 'S', instr.rowNumber, (attrs, body) => {
        const sid = extractAttrStyle(attrs, colDefaultStyles.get('S'));
        const sAttr = sid ? ` s="${sid}"` : '';
        const prev = extractNumericOrStringFromBody(attrs, body, sharedStrings);
        const mergedText = prev.text.trim()
          ? `${prev.text.trim()}\n${instr.appendVehiclesText!.trim()}`
          : instr.appendVehiclesText!.trim();
        return `<c r="S${instr.rowNumber}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${escapeXml(
          mergedText
        )}</t></is></c>`;
      });
    }

    // 5. Cộng thêm SỐ LƯỢNG THỰC TẾ NHẬN KG (U) & cập nhật cache V (giữ nguyên <f>)
    if (instr.addedKg !== undefined && instr.addedKg > 0) {
      let nextReceivedKg = 0;
      inner = upsertCellInRowInner(inner, 'U', instr.rowNumber, (attrs, body) => {
        const prev = extractNumericOrStringFromBody(attrs, body, sharedStrings);
        nextReceivedKg = Math.round(prev.num + (instr.addedKg || 0));
        return buildNumericAdditionTag(
          `U${instr.rowNumber}`,
          attrs,
          body,
          instr.addedKg || 0,
          sharedStrings,
          colDefaultStyles.get('U')
        );
      });

      const contractKg =
        instr.contractKgForRemainingCache ??
        expectedContractKgByRow?.get(instr.rowNumber);

      if (contractKg !== undefined) {
        const nextRemainingKg = Math.round(contractKg - nextReceivedKg);
        inner = upsertCellInRowInner(inner, 'V', instr.rowNumber, (attrs, body) => {
          const sid = extractAttrStyle(attrs, colDefaultStyles.get('V'));
          const sAttr = sid ? ` s="${sid}"` : '';
          // Bảo toàn nguyên vẹn thẻ <f ...>...</f> hoặc <f .../> trong cột V!
          const fMatch = body.match(/<f(?:\s+[^>]*)?(?:\/>|>[\s\S]*?<\/f>)/);
          const fTag = fMatch ? fMatch[0] : '';
          return `<c r="V${instr.rowNumber}"${sAttr}>${fTag}<v>${nextRemainingKg}</v></c>`;
        });
      }
    }

    // 6. Cập nhật TRẠNG THÁI HĐ (W)
    if (instr.newStatus && instr.newStatus.trim()) {
      const statusUpper = instr.newStatus.trim().toUpperCase();
      inner = upsertCellInRowInner(inner, 'W', instr.rowNumber, (attrs) => {
        const learnedStyle = statusStyleIds.get(statusUpper);
        const sid = learnedStyle || extractAttrStyle(attrs, colDefaultStyles.get('W'));
        const sAttr = sid ? ` s="${sid}"` : '';
        const ssIdx = sharedStringIndex.get(statusUpper);
        if (ssIdx !== undefined) {
          return `<c r="W${instr.rowNumber}"${sAttr} t="s"><v>${ssIdx}</v></c>`;
        }
        return `<c r="W${instr.rowNumber}"${sAttr} t="inlineStr"><is><t>${escapeXml(
          statusUpper
        )}</t></is></c>`;
      });
    }

    const updatedRowXml = `${rowRange.openTag}${inner}</row>`;
    sheetXml =
      sheetXml.slice(0, rowRange.start) + updatedRowXml + sheetXml.slice(rowRange.end);
  }

  zip.file(sheetXmlPath, sheetXml);

  // Bật fullCalcOnLoad="1" trên xl/workbook.xml để Excel tự động tính lại mọi công thức phụ thuộc
  const wbFile = zip.file('xl/workbook.xml');
  if (wbFile) {
    let wbXml = wbFile.asText();
    if (!/fullCalcOnLoad="1"/.test(wbXml) && /<calcPr\s+/.test(wbXml)) {
      wbXml = wbXml.replace(
        /<calcPr\s+([^>]*?)\/>/,
        (_, attrs: string) => `<calcPr ${attrs.trim()} fullCalcOnLoad="1"/>`
      );
      zip.file('xl/workbook.xml', wbXml);
    }
  }

  const outUint8 = zip.generate({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  // Tự kiểm tra toàn vẹn file sau khi đóng gói: phải đọc lại được bằng cả PizZip & SheetJS
  const verifyZip = new PizZip(outUint8);
  const verifySheetFile = verifyZip.file(sheetXmlPath);
  if (!verifySheetFile || !verifySheetFile.asText().includes('</worksheet>')) {
    throw new Error('Kiểm tra toàn vẹn XML thất bại — từ chối xuất file để tránh hỏng file gốc.');
  }
  const verifyWb = XLSX.read(outUint8, { type: 'array', sheets: [targetSheetName] });
  if (!verifyWb.Sheets[targetSheetName]) {
    throw new Error('Không đọc lại được sheet CHI TIẾT HĐ 2026 sau khi ghi — từ chối xuất file.');
  }

  return outUint8;
}
