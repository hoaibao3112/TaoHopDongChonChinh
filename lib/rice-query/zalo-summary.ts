import { renderStyledLinesToHtml, StyledLine } from '@/lib/clipboard/richZaloCopy';
import type { RiceFilterExecutionResult } from './types';

function fmtKg(n: number): string {
  return Math.round(n).toLocaleString('vi-VN');
}

function fmtTons(kg: number): string {
  return (kg / 1000).toLocaleString('vi-VN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtMoney(n: number): string {
  return `${Math.round(n).toLocaleString('vi-VN')} đ`;
}

export interface RiceZaloSummaryResult {
  plainText: string;
  html: string;
  styledLines: StyledLine[];
}

/**
 * Tạo bản tin tóm tắt kết quả lọc lúa chuẩn màu Zalo (dùng lại renderStyledLinesToHtml).
 */
export function buildRiceFilterZaloSummary(
  result: RiceFilterExecutionResult,
  queryTitle?: string
): RiceZaloSummaryResult {
  const { totals, summaries } = result;
  const styledLines: StyledLine[] = [];

  const title = queryTitle?.trim()
    ? `🌾 BÁO CÁO LỌC LÚA: ${queryTitle.trim()}`
    : '🌾 BÁO CÁO TỔNG HỢP LỌC LÚA';
  styledLines.push({ segments: [{ text: title, color: 'red', bold: true }] });

  styledLines.push({
    segments: [
      { text: 'Điều kiện: ', color: 'dark', bold: true },
      { text: result.planExplanation, color: 'default' },
    ],
  });

  styledLines.push({
    segments: [
      { text: 'Tổng cộng: ', color: 'red', bold: true },
      {
        text: `${fmtKg(totals.totalSoLuongKg)} kg (${fmtTons(totals.totalSoLuongKg)} tấn · ${fmtKg(totals.rowCount)} phiếu)`,
        color: 'green',
        bold: true,
      },
    ],
  });

  const totalFreshKg = result.rows
    .filter((r) => r.source === 'fresh')
    .reduce((s, r) => s + r.soLuongKg, 0);
  const totalDryKg = result.rows
    .filter((r) => r.source === 'dry')
    .reduce((s, r) => s + r.soLuongKg, 0);

  styledLines.push({
    segments: [
      {
        text: `Nguồn: Lúa tươi ${fmtTons(totalFreshKg)} tấn (${totals.freshCount} phiếu) | Lúa khô ${fmtTons(totalDryKg)} tấn (${totals.dryCount} phiếu)`,
        color: 'default',
      },
    ],
  });

  const totalUnpaidAmount = summaries.bySupplier.reduce((s, item) => s + item.unpaidAmount, 0);
  styledLines.push({
    segments: [
      { text: 'Thành tiền: ', color: 'dark', bold: true },
      { text: fmtMoney(totals.totalThanhTien), color: 'blue', bold: true },
      {
        text: ` | Chưa TT: ${totals.unpaidCount} phiếu (${fmtMoney(totalUnpaidAmount)})`,
        color: totals.unpaidCount > 0 ? 'red' : 'default',
        bold: totals.unpaidCount > 0,
      },
    ],
  });

  if (summaries.byVariety.length > 0) {
    styledLines.push({
      segments: [{ text: '* Theo loại lúa:', color: 'dark', bold: true, underline: true }],
    });
    for (const v of summaries.byVariety.slice(0, 8)) {
      styledLines.push({
        segments: [
          {
            text: `  - ${v.key}: ${fmtKg(v.totalKg)} kg (${fmtTons(v.totalKg)} tấn · ${v.count} phiếu)`,
            color: 'default',
          },
        ],
      });
    }
  }

  if (summaries.bySupplier.length > 0) {
    styledLines.push({
      segments: [{ text: '* Top Nhà cung cấp:', color: 'dark', bold: true, underline: true }],
    });
    for (const sup of summaries.bySupplier.slice(0, 6)) {
      const unpaidSuffix =
        sup.unpaidCount > 0 ? ` [Chưa TT: ${fmtMoney(sup.unpaidAmount)}]` : '';
      styledLines.push({
        segments: [
          {
            text: `  - ${sup.key}: ${fmtKg(sup.totalKg)} kg (${sup.tons}T · ${sup.count} phiếu)${unpaidSuffix}`,
            color: 'default',
          },
        ],
      });
    }
  }

  const plainText = styledLines
    .map((line) => line.segments.map((s) => s.text).join(''))
    .join('\n');

  return {
    plainText,
    html: renderStyledLinesToHtml(styledLines),
    styledLines,
  };
}
