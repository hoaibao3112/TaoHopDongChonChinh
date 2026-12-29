import { removeVietnameseTones } from '@/lib/dang-tai/unaccent';
import {
  ContractWorkbookEntry,
  contractEntryToLichRow,
} from '@/lib/lich-hop-dong/contract-workbook';
import { LichHopDongRow } from '@/lib/lich-hop-dong/types';

export interface ParsedVehicleStatement {
  rawText: string;
  supplierQuery: string;
  vehicles: string[];
  formattedVehicle: string;
  kcs: string;
}

export interface AppliedVehicleDetail {
  action: 'updated' | 'added';
  rowId: string;
  supplier: string;
  kcs: string;
  receiveVehicle: string;
  contractNo: string;
}

export interface ApplyVehicleChatResult {
  nextRows: LichHopDongRow[];
  parsedCount: number;
  updatedCount: number;
  addedCount: number;
  details: AppliedVehicleDetail[];
  unmatchedLines: string[];
}

function normalizeForSearch(value: string): string {
  return removeVietnameseTones(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeWhitespace(value: string): string {
  return (value || '').replace(/\s+/g, ' ').trim();
}

/**
 * Chuẩn hóa tên phương tiện:
 * - NN01 / NN 1 -> NGUYÊN NGUYÊN 01
 * - bỏ đánh số đầu dòng (1., 2), -, *)
 * - viết hoa sạch sẽ
 */
export function normalizeScheduleVehicleName(raw: string): string {
  let clean = normalizeWhitespace(raw)
    .replace(/^[\-\*\•\+]\s*/, '')
    .replace(/^\d+[.)]\s*/, '')
    .trim();

  if (!clean) return '';

  clean = clean.replace(/\bNN[\s\-_.]*0*(\d{1,2})\b/gi, (_, num: string) => {
    return `NGUYÊN NGUYÊN ${num.padStart(2, '0')}`;
  });

  return clean.toUpperCase();
}

/**
 * Định dạng danh sách phương tiện thành chuỗi đánh số từng dòng giống ảnh mẫu:
 * `1. TÀU TỚI\n2. GHE BÉ 5`
 */
export function formatVehicleNumberedLines(vehicles: string[]): string {
  const seen = new Set<string>();
  const unique: string[] = [];

  for (const raw of vehicles) {
    const normalized = normalizeScheduleVehicleName(raw);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    unique.push(normalized);
  }

  return unique.map((name, idx) => `${idx + 1}. ${name}`).join('\n');
}

function splitVehicleTokens(rawSegment: string): string[] {
  const expanded = (rawSegment || '')
    .replace(/\s+(?=\d+[.)]\s*[^\d\s])/g, '\n')
    .replace(/\s*(?:\+|&|\bvà\b)\s*/gi, '\n');

  return expanded
    .split(/[\n,;\/]+/)
    .map((part) => normalizeScheduleVehicleName(part))
    .filter(Boolean);
}

function isNoiseLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (/^\d{1,2}:\d{2}(\s|$)/.test(trimmed)) return true;
  if (/^(hôm nay|ngày mai|hôm qua)$/i.test(trimmed)) return true;
  if (/^[\-_=.•*]+$/.test(trimmed)) return true;
  return false;
}

function looksLikeVehicleContinuation(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.includes(':')) return false;
  if (/^(?:\d+[.)]|[\-\*\•])\s*\S+/.test(trimmed)) return true;
  const low = normalizeForSearch(trimmed);
  return (
    /^(nn\s*0*\d{1,2}|nguyen nguyen\s*0*\d{1,2}|ghe\b|tau\b|sa lan\b|xe\b)/i.test(low) &&
    !low.includes('nhan nhom') &&
    !low.includes('nhom ')
  );
}

/**
 * Gom các dòng rời trong tin nhắn Zalo thành từng mệnh đề điều phương tiện độc lập:
 * - Gộp nhiều dòng `@tag` trước dòng `nhận nhóm ...`
 * - Gộp dòng tiêu đề `Tên Nhóm:` với danh sách phương tiện bên dưới
 * - Gộp dòng tên NCC ngay trên danh sách `1. Ghe...` / `NN01`
 */
export function segmentVehicleChatMessages(rawText: string): string[] {
  const rawLines = (rawText || '').replace(/\r\n/g, '\n').split('\n');
  const segments: string[] = [];

  let i = 0;
  while (i < rawLines.length) {
    const line = rawLines[i].trim();
    if (isNoiseLine(line)) {
      i += 1;
      continue;
    }

    // Trường hợp 1: Nhiều dòng @tag nối tiếp trước dòng "nhận nhóm ..."
    if (
      line.startsWith('@') &&
      !line.includes(':') &&
      !/\b(?:nhận\s+nhóm|nhận\s+hàng|nhận)\b/i.test(line)
    ) {
      const collected = [line];
      let j = i + 1;
      while (j < rawLines.length) {
        const nextLine = rawLines[j].trim();
        if (isNoiseLine(nextLine)) break;
        collected.push(nextLine);
        if (/\b(?:nhận\s+nhóm|nhận\s+hàng|nhận)\b/i.test(nextLine)) {
          j += 1;
          break;
        }
        if (!nextLine.startsWith('@')) {
          j += 1;
          break;
        }
        j += 1;
      }
      segments.push(collected.join(' '));
      i = j;
      continue;
    }

    // Trường hợp 2: "Nhóm Hằng Kiên Giang:" ở cuối dòng, phương tiện liệt kê ở các dòng dưới
    if (/^[^:]{2,}:\s*$/.test(line)) {
      const header = line;
      const items: string[] = [];
      let j = i + 1;
      while (j < rawLines.length) {
        const nextLine = rawLines[j].trim();
        if (!nextLine) break;
        if (nextLine.includes(':') || nextLine.startsWith('@')) break;
        items.push(nextLine);
        j += 1;
      }
      if (items.length > 0) {
        segments.push(`${header} ${items.join(', ')}`);
        i = j;
        continue;
      }
    }

    // Trường hợp 3: Dòng tên NCC thuần, ngay dưới là dòng phương tiện (1. Ghe..., NN01...)
    if (
      !line.includes(':') &&
      !line.startsWith('@') &&
      !/\s+[-–—]\s+/.test(line) &&
      !/\b(?:nhận\s+nhóm|nhận\s+hàng)\b/i.test(line)
    ) {
      const items: string[] = [];
      let j = i + 1;
      while (j < rawLines.length) {
        const nextLine = rawLines[j].trim();
        if (!nextLine || !looksLikeVehicleContinuation(nextLine)) break;
        items.push(nextLine);
        j += 1;
      }
      if (items.length > 0) {
        segments.push(`${line}: ${items.join(', ')}`);
        i = j;
        continue;
      }
    }

    segments.push(line);
    i += 1;
  }

  return segments;
}

function cleanKcsName(raw: string): string {
  return normalizeWhitespace(raw)
    .replace(/\b(?:liên\s+hệ|lh|nhận\s+nhóm|nhận\s+hàng|nhận|nhóm)\b.*$/i, '')
    .replace(/^[:\-–—\s]+|[:\-–—\s]+$/g, '')
    .toUpperCase();
}

function cleanSupplierQuery(raw: string): string {
  let clean = normalizeWhitespace(raw);
  // Bỏ tiền tố thường gặp trong chat
  clean = clean.replace(/^(?:(?:của|bên|cho|tại|nhận\s+hàng|nhận\s+nhóm|nhận|nhóm|ncc)\s*)+/i, '');
  clean = clean.replace(/\s*\([^)]*\)\s*$/, '');
  clean = clean.replace(/^[:\-–—.,;\s]+|[:\-–—.,;\s]+$/g, '');
  return normalizeWhitespace(clean);
}

/**
 * Phân tích 1 mệnh đề/dòng chat thành: { supplierQuery, vehicles, formattedVehicle, kcs }.
 */
export function parseSingleVehicleStatement(segment: string): ParsedVehicleStatement | null {
  const rawText = normalizeWhitespace(segment);
  if (!rawText) return null;

  const vehicles: string[] = [];
  let working = rawText;
  let kcs = '';

  // 1) Tách các mention kiểu Zalo (@Đông-NN01, @Nguyễn Đông-NN25, @Tài-Ghe Trình)
  const mentionRegex =
    /@[^@\n]+?(?=\s+@|\s+(?:liên\s+hệ|lh|kcs|nhận\s+nhóm|nhận\s+hàng|nhận)\b|[:,;\n]|$)/gi;
  const mentions = working.match(mentionRegex);
  if (mentions && mentions.length > 0) {
    for (const mention of mentions) {
      const nnHits = Array.from(mention.matchAll(/\bNN[\s\-_.]*0*(\d{1,2})\b/gi));
      if (nnHits.length > 0) {
        for (const hit of nnHits) {
          vehicles.push(normalizeScheduleVehicleName(`NN${hit[1]}`));
        }
      } else {
        const dashIdx = mention.lastIndexOf('-');
        if (dashIdx !== -1 && dashIdx < mention.length - 1) {
          const afterDash = mention.slice(dashIdx + 1).trim();
          for (const token of splitVehicleTokens(afterDash)) {
            vehicles.push(token);
          }
        }
      }
    }
    working = normalizeWhitespace(working.replace(mentionRegex, ' '));
  }

  // 2) Tách KCS nếu có (vd: "liên hệ KCS Khánh", "KCS: Đô", "KCS Nhân")
  const kcsInlineRegex =
    /(?:liên\s+hệ|lh)?\s*\bkcs\s*[:\-]?\s*([^\n,;.\/\-–—]+?)(?=\s+(?:nhận\s+nhóm|nhận\s+hàng|nhận|nhóm)\b|\s*[-–—,:]|$)/i;
  const kcsHit = working.match(kcsInlineRegex);
  if (kcsHit) {
    const candidateKcs = cleanKcsName(kcsHit[1]);
    if (candidateKcs) {
      kcs = candidateKcs;
      working = normalizeWhitespace(working.replace(kcsInlineRegex, ' ')).replace(
        /^[:\-–—.,;\s]+/,
        ''
      );
    }
  }

  // 3) Trường hợp tin nhắn có cụm "nhận nhóm ..." / "nhận ..."
  const receiveGroupMatch = working.match(
    /\b(?:nhận\s+nhóm|nhận\s+hàng|nhóm|nhận)\s*[:\-]?\s*(.+)$/i
  );
  if (receiveGroupMatch && (vehicles.length > 0 || rawText.includes('@'))) {
    let tail = receiveGroupMatch[1].trim();
    // Nếu cuối dòng có kèm phương tiện sau dấu ":" (vd: "nhận nhóm Út Bắc Hòa: Ghe Trình")
    const colonInTail = tail.indexOf(':');
    if (colonInTail > 0) {
      const leftTail = tail.slice(0, colonInTail);
      const rightTail = tail.slice(colonInTail + 1);
      tail = leftTail;
      for (const token of splitVehicleTokens(rightTail)) {
        vehicles.push(token);
      }
    }

    const supplierQuery = cleanSupplierQuery(tail);
    const formattedVehicle = formatVehicleNumberedLines(vehicles);
    if (supplierQuery && formattedVehicle) {
      return {
        rawText,
        supplierQuery,
        vehicles: formattedVehicle.split('\n').map((s) => s.replace(/^\d+\.\s*/, '')),
        formattedVehicle,
        kcs,
      };
    }
  }

  // 4) Trường hợp tách bằng dấu ":" -> "NCC: Phương tiện" hoặc "KCS X - NCC: Phương tiện"
  const colonIdx = working.indexOf(':');
  if (colonIdx > 0) {
    let left = working.slice(0, colonIdx).trim();
    let right = working.slice(colonIdx + 1).trim();

    // Nếu trước dấu ":" là chuỗi dash kiểu "KCS Đô - Út Bắc Hòa" hoặc "Đô - Út Bắc Hòa"
    const leftDashParts = left.split(/\s+[-–—]\s+/).map((p) => p.trim()).filter(Boolean);
    if (leftDashParts.length >= 2) {
      if (!kcs && /^kcs\b/i.test(rawText)) {
        kcs = cleanKcsName(leftDashParts[0]);
      }
      left = leftDashParts[leftDashParts.length - 1];
    }

    // Nếu bên phải có "KCS ..." ở cuối hoặc đầu
    const rightKcs = right.match(/\b(?:liên\s+hệ\s+)?kcs\s*[:\-]?\s*([^\n,;]+)$/i);
    if (rightKcs) {
      if (!kcs) kcs = cleanKcsName(rightKcs[1]);
      right = normalizeWhitespace(right.replace(rightKcs[0], ' '));
    }

    const supplierQuery = cleanSupplierQuery(left);
    const parsedVehicles = [...vehicles, ...splitVehicleTokens(right)];
    const formattedVehicle = formatVehicleNumberedLines(parsedVehicles);
    if (supplierQuery && formattedVehicle) {
      return {
        rawText,
        supplierQuery,
        vehicles: formattedVehicle.split('\n').map((s) => s.replace(/^\d+\.\s*/, '')),
        formattedVehicle,
        kcs,
      };
    }
  }

  // 5) Trường hợp tách bằng " - " / " – ": "NCC - Phương tiện" hoặc "KCS Đô - NCC - Phương tiện"
  const dashParts = working.split(/\s+[-–—]\s+/).map((p) => p.trim()).filter(Boolean);
  if (dashParts.length >= 2) {
    let supplierRaw = dashParts[0];
    let vehiclePartStartIdx = 1;

    if (!kcs && /^kcs\b/i.test(rawText) && dashParts.length >= 2) {
      // Nếu ban đầu KCS Đô bị strip khỏi đầu câu (leaving 2 parts: NCC + PT) thì parts[0] đã là NCC;
      // ngược lại nếu còn 3 parts và parts[0] rất ngắn (tên KCS): lấy parts[1] là NCC.
      if (dashParts.length >= 3 && dashParts[0].split(/\s+/).length <= 2) {
        kcs = cleanKcsName(dashParts[0]);
        supplierRaw = dashParts[1];
        vehiclePartStartIdx = 2;
      }
    }

    const supplierQuery = cleanSupplierQuery(supplierRaw);
    const parsedVehicles = [
      ...vehicles,
      ...splitVehicleTokens(dashParts.slice(vehiclePartStartIdx).join(', ')),
    ];
    const formattedVehicle = formatVehicleNumberedLines(parsedVehicles);
    if (supplierQuery && formattedVehicle) {
      return {
        rawText,
        supplierQuery,
        vehicles: formattedVehicle.split('\n').map((s) => s.replace(/^\d+\.\s*/, '')),
        formattedVehicle,
        kcs,
      };
    }
  }

  // 6) Fallback nếu vừa tách được @tag vừa còn chuỗi tên NCC đứng riêng
  if (vehicles.length > 0 && working) {
    const supplierQuery = cleanSupplierQuery(working);
    const formattedVehicle = formatVehicleNumberedLines(vehicles);
    if (supplierQuery && formattedVehicle) {
      return {
        rawText,
        supplierQuery,
        vehicles: formattedVehicle.split('\n').map((s) => s.replace(/^\d+\.\s*/, '')),
        formattedVehicle,
        kcs,
      };
    }
  }

  return null;
}

export function parseVehicleChatInput(rawText: string): {
  statements: ParsedVehicleStatement[];
  unparsedSegments: string[];
} {
  const segments = segmentVehicleChatMessages(rawText);
  const statements: ParsedVehicleStatement[] = [];
  const unparsedSegments: string[] = [];

  for (const seg of segments) {
    const parsed = parseSingleVehicleStatement(seg);
    if (parsed) {
      statements.push(parsed);
    } else {
      unparsedSegments.push(seg);
    }
  }

  return { statements, unparsedSegments };
}

/**
 * Điểm tương đồng giữa tên Nhà Cung Cấp trong lịch/HĐ và chuỗi tìm kiếm không dấu.
 */
export function scoreSupplierMatch(candidateSupplier: string, query: string): number {
  const cNorm = normalizeForSearch(candidateSupplier);
  const qNorm = normalizeForSearch(query);
  if (!cNorm || !qNorm) return 0;

  if (cNorm === qNorm) return 1000;

  const qWords = qNorm.split(' ').filter(Boolean);
  const cWords = cNorm.split(' ').filter(Boolean);
  if (qWords.length === 0 || cWords.length === 0) return 0;

  // Tránh khớp nhầm chuỗi quá ngắn chỉ có 1 ký tự
  if (qNorm.length < 2) return 0;

  if (cNorm.startsWith(qNorm)) {
    return 850 - Math.min(200, Math.abs(cNorm.length - qNorm.length));
  }

  if (cWords.length >= 2 && qNorm.length >= 4 && qNorm.startsWith(cNorm)) {
    return 750 - Math.min(200, Math.abs(cNorm.length - qNorm.length));
  }

  const allWordsMatch = qWords.every((qw) =>
    cWords.some((cw) => cw === qw || (qw.length >= 2 && cw.startsWith(qw)))
  );
  if (allWordsMatch && (qWords.length >= 2 || qNorm.length >= 3)) {
    return (
      520 +
      qWords.length * 40 -
      Math.abs(cWords.length - qWords.length) * 15 -
      Math.min(100, Math.abs(cNorm.length - qNorm.length))
    );
  }

  if (qNorm.length >= 4 && cNorm.includes(qNorm)) {
    return 400 - Math.min(100, cNorm.length - qNorm.length);
  }

  return 0;
}

/**
 * Áp dụng tin nhắn điều phương tiện vào danh sách Lên Lịch Hợp Đồng:
 * - Tìm dòng Nhà Cung Cấp đang có trên lịch để cập nhật `receiveVehicle` (và `kcs` nếu có)
 * - Hướng A: Nếu chưa có trên lịch ngày đó, tự tra trong `contractEntries` (file Hợp đồng),
 *   thêm dòng mới đầy đủ thông tin + điền phương tiện nhận hàng.
 */
export function applyVehicleChatToSchedule(
  chatText: string,
  currentRows: LichHopDongRow[],
  contractEntries: ContractWorkbookEntry[],
  targetDate?: string
): ApplyVehicleChatResult {
  const { statements, unparsedSegments } = parseVehicleChatInput(chatText);
  const workingRows = currentRows.map((row) => ({ ...row }));
  const details: AppliedVehicleDetail[] = [];
  const unmatchedLines: string[] = [...unparsedSegments];

  let updatedCount = 0;
  let addedCount = 0;

  for (const stmt of statements) {
    // 1) Tìm dòng khớp nhất trên lịch hiện tại
    let bestRowIdx = -1;
    let bestRowScore = 0;
    let bestRowEmptyVehicle = false;

    for (let idx = 0; idx < workingRows.length; idx += 1) {
      const row = workingRows[idx];
      if (!row.supplier?.trim()) continue;
      const score = scoreSupplierMatch(row.supplier, stmt.supplierQuery);
      if (score <= 0) continue;

      const isEmptyVehicle = !row.receiveVehicle?.trim();
      if (
        score > bestRowScore ||
        (score === bestRowScore && isEmptyVehicle && !bestRowEmptyVehicle)
      ) {
        bestRowScore = score;
        bestRowIdx = idx;
        bestRowEmptyVehicle = isEmptyVehicle;
      }
    }

    if (bestRowIdx !== -1) {
      const target = workingRows[bestRowIdx];
      const nextKcs = stmt.kcs || target.kcs || target.receivingKcs || '';
      workingRows[bestRowIdx] = {
        ...target,
        kcs: nextKcs,
        receivingKcs: '',
        receiveVehicle: stmt.formattedVehicle,
      };
      updatedCount += 1;
      details.push({
        action: 'updated',
        rowId: target.id,
        supplier: target.supplier,
        kcs: nextKcs,
        receiveVehicle: stmt.formattedVehicle,
        contractNo: target.contractNo,
      });
      continue;
    }

    // 2) Hướng A: chưa có trên lịch -> tra cứu trong file Hợp Đồng (MỚI / ĐANG NHẬN)
    let bestEntry: ContractWorkbookEntry | null = null;
    let bestEntryScore = -1;

    for (const entry of contractEntries) {
      const baseScore = scoreSupplierMatch(entry.supplier, stmt.supplierQuery);
      if (baseScore <= 0) continue;

      let weightedScore = baseScore;
      if (targetDate && entry.expectedDate === targetDate) {
        weightedScore += 180;
      }
      if (entry.contractStatus === 'ĐANG NHẬN') {
        weightedScore += 20;
      } else if (entry.contractStatus === 'MỚI') {
        weightedScore += 10;
      }

      if (weightedScore > bestEntryScore) {
        bestEntryScore = weightedScore;
        bestEntry = entry;
      }
    }

    if (bestEntry) {
      const newRow = contractEntryToLichRow(bestEntry);
      const uniqueId = `chat-${Date.now().toString(36)}-${workingRows.length + 1}-${Math.random()
        .toString(36)
        .slice(2, 6)}`;
      const nextKcs = stmt.kcs || newRow.kcs || '';
      const appendedRow: LichHopDongRow = {
        ...newRow,
        id: uniqueId,
        kcs: nextKcs,
        receivingKcs: '',
        receiveVehicle: stmt.formattedVehicle,
      };
      workingRows.push(appendedRow);
      addedCount += 1;
      details.push({
        action: 'added',
        rowId: appendedRow.id,
        supplier: appendedRow.supplier,
        kcs: appendedRow.kcs,
        receiveVehicle: appendedRow.receiveVehicle,
        contractNo: appendedRow.contractNo,
      });
      continue;
    }

    unmatchedLines.push(stmt.rawText);
  }

  return {
    nextRows: workingRows,
    parsedCount: statements.length,
    updatedCount,
    addedCount,
    details,
    unmatchedLines,
  };
}
