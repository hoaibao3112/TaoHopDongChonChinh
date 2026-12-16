import { RecoveryRowWithXayDate } from './engine';
import { normalizeHeader } from './vn-text';

export type QualityStatus = 'good' | 'warn' | 'bad';

export interface VarietyBenchmark {
  variety: string;
  avgTyLeLuaKho: number | null;
  avgTlDauVao: number | null;
  customThreshold: number;
  lotCount: number;
  totalLuaKhoKg: number;
}

export interface EvaluatedRecoveryRow extends RecoveryRowWithXayDate {
  effectiveKcs: string;
  effectiveSupplier: string;
  effectiveRegion: string;
  effectiveVariety: string;
  effectiveDryer: string;
  expectedThreshold: number;
  varietyAvgLuaKho: number | null;
  diffFromThreshold: number | null;
  diffFromVarietyAvg: number | null;
  status: QualityStatus;
  alertReasons: string[];
}

export interface GroupStatsRow {
  groupKey: string;
  lotCount: number;
  totalLuaKhoKg: number;
  totalDauVaoKg: number;
  totalChenhLechKg: number;
  avgTyLeLuaKho: number | null;
  avgTlDauVao: number | null;
  avgBenchmark: number | null;
  diffFromBenchmark: number | null;
  badCount: number;
  warnCount: number;
  goodCount: number;
  varieties: string[];
  status: QualityStatus;
}

export interface KcsRecoveryAnalyticsResult {
  rows: EvaluatedRecoveryRow[];
  varietyBenchmarks: VarietyBenchmark[];
  byKcs: GroupStatsRow[];
  bySupplier: GroupStatsRow[];
  byRegion: GroupStatsRow[];
  byVariety: GroupStatsRow[];
  byDryer: GroupStatsRow[];
  summary: {
    totalLots: number;
    totalLuaKhoKg: number;
    totalDauVaoKg: number;
    totalChenhLechKg: number;
    avgTyLeLuaKho: number | null;
    avgTlDauVao: number | null;
    badCount: number;
    warnCount: number;
    goodCount: number;
    worstKcs: GroupStatsRow | null;
    worstSupplier: GroupStatsRow | null;
    worstRegion: GroupStatsRow | null;
  };
}

export const DEFAULT_VARIETY_THRESHOLDS: Record<string, number> = {
  OM18: 66,
  '5451': 66,
  'ĐT8': 66,
  ST24: 65,
  'NẾP': 67,
  DEFAULT: 65,
};

/** Tìm ngưỡng chuẩn (%) phù hợp nhất cho một tên giống lúa. */
export function resolveVarietyThreshold(
  varietyRaw: string,
  thresholds: Record<string, number>
): number {
  const norm = normalizeHeader(varietyRaw);
  const defaultVal = thresholds.DEFAULT ?? 65;
  if (!norm) return defaultVal;

  for (const [key, val] of Object.entries(thresholds)) {
    if (key === 'DEFAULT') continue;
    const keyNorm = normalizeHeader(key);
    if (keyNorm && norm.includes(keyNorm)) return val;
  }
  if (norm.includes('DAI THOM') || norm.includes('DT8')) {
    return thresholds['ĐT8'] ?? defaultVal;
  }
  if (norm.includes('NEP')) {
    return thresholds['NẾP'] ?? defaultVal;
  }
  return defaultVal;
}

function cleanLabel(raw: string, fallback: string): string {
  const cleaned = (raw || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' · ');
  return cleaned || fallback;
}

function calcWeightedAvg(
  items: { value: number | null; weight: number | null }[]
): number | null {
  let sumValWeight = 0;
  let sumWeight = 0;
  let simpleSum = 0;
  let simpleCount = 0;

  for (const it of items) {
    if (it.value == null || Number.isNaN(it.value)) continue;
    if (it.weight != null && it.weight > 0) {
      sumValWeight += it.value * it.weight;
      sumWeight += it.weight;
    } else {
      simpleSum += it.value;
      simpleCount += 1;
    }
  }

  if (sumWeight > 0) return sumValWeight / sumWeight;
  if (simpleCount > 0) return simpleSum / simpleCount;
  return null;
}

function aggregateByDimension(
  rows: EvaluatedRecoveryRow[],
  keySelector: (row: EvaluatedRecoveryRow) => string
): GroupStatsRow[] {
  const buckets = new Map<string, EvaluatedRecoveryRow[]>();
  for (const r of rows) {
    const key = keySelector(r);
    const list = buckets.get(key) ?? [];
    list.push(r);
    buckets.set(key, list);
  }

  const out: GroupStatsRow[] = [];
  for (const [groupKey, groupRows] of buckets.entries()) {
    const totalLuaKhoKg = groupRows.reduce(
      (s, r) => s + (r.tongLuaKhoForWeight && r.tongLuaKhoForWeight > 0 ? r.tongLuaKhoForWeight : 0),
      0
    );
    const totalDauVaoKg = groupRows.reduce(
      (s, r) => s + (r.canDauVaoForWeight && r.canDauVaoForWeight > 0 ? r.canDauVaoForWeight : 0),
      0
    );
    const totalChenhLechKg = groupRows.reduce(
      (s, r) => s + (r.chenhLech ?? 0),
      0
    );

    const avgTyLeLuaKho = calcWeightedAvg(
      groupRows.map((r) => ({ value: r.tyLeThuHoiLuaKho, weight: r.tongLuaKhoForWeight }))
    );
    const avgTlDauVao = calcWeightedAvg(
      groupRows.map((r) => ({ value: r.tlThuHoiDauVao, weight: r.canDauVaoForWeight }))
    );
    const avgBenchmark = calcWeightedAvg(
      groupRows.map((r) => ({ value: r.expectedThreshold, weight: r.tongLuaKhoForWeight }))
    );

    const diffFromBenchmark =
      avgTyLeLuaKho != null && avgBenchmark != null ? avgTyLeLuaKho - avgBenchmark : null;

    let badCount = 0;
    let warnCount = 0;
    let goodCount = 0;
    for (const r of groupRows) {
      if (r.status === 'bad') badCount += 1;
      else if (r.status === 'warn') warnCount += 1;
      else goodCount += 1;
    }

    let status: QualityStatus = 'good';
    if (diffFromBenchmark != null && diffFromBenchmark <= -1.0) {
      status = 'bad';
    } else if ((diffFromBenchmark != null && diffFromBenchmark < 0) || badCount > 0) {
      status = 'warn';
    }

    const varieties = Array.from(
      new Set(groupRows.map((r) => r.effectiveVariety).filter(Boolean))
    );

    out.push({
      groupKey,
      lotCount: groupRows.length,
      totalLuaKhoKg,
      totalDauVaoKg,
      totalChenhLechKg,
      avgTyLeLuaKho,
      avgTlDauVao,
      avgBenchmark,
      diffFromBenchmark,
      badCount,
      warnCount,
      goodCount,
      varieties,
      status,
    });
  }

  // Sắp xếp nhóm có tỷ lệ thu hồi thấp nhất / âm chuẩn nhiều nhất lên đầu để dễ kiểm soát
  return out.sort((a, b) => {
    const da = a.diffFromBenchmark ?? 999;
    const db = b.diffFromBenchmark ?? 999;
    if (da !== db) return da - db;
    return b.lotCount - a.lotCount;
  });
}

/**
 * Tổng hợp & đánh giá hao hụt sấy / tỷ lệ thu hồi theo KCS, Nhà cung cấp, Vùng lúa, Giống lúa.
 * Kết hợp kiểm tra: (1) ngưỡng chuẩn tùy chỉnh theo giống lúa và (2) trung bình cùng giống trong kỳ.
 */
export function buildKcsRecoveryAnalytics(
  rawRows: RecoveryRowWithXayDate[],
  options: {
    thresholds?: Record<string, number>;
    dropBelowAvgPct?: number;
  } = {}
): KcsRecoveryAnalyticsResult {
  const thresholds = { ...DEFAULT_VARIETY_THRESHOLDS, ...(options.thresholds ?? {}) };
  const dropBelowAvgPct = options.dropBelowAvgPct ?? 1.5;

  // Bước 1: Chuẩn hóa nhãn và tính trung bình chung theo từng loại lúa trong kỳ
  const byVarietyBuckets = new Map<string, RecoveryRowWithXayDate[]>();
  const normalizedMeta = rawRows.map((r) => {
    const effectiveVariety = cleanLabel(r.loaiLua, '(Chưa rõ giống)');
    const arr = byVarietyBuckets.get(effectiveVariety) ?? [];
    arr.push(r);
    byVarietyBuckets.set(effectiveVariety, arr);

    return {
      raw: r,
      effectiveKcs: cleanLabel(r.ksc, '(Chưa rõ KCS)'),
      effectiveSupplier: cleanLabel(r.nhaCungCap, '(Chưa rõ NCC)'),
      effectiveRegion: cleanLabel(r.diaDiemCan || r.diemSay, '(Chưa rõ vùng)'),
      effectiveVariety,
      effectiveDryer: cleanLabel(r.diemSay, '(Chưa rõ điểm sấy)'),
    };
  });

  const varietyAvgMap = new Map<string, VarietyBenchmark>();
  for (const [variety, vRows] of byVarietyBuckets.entries()) {
    const avgTyLeLuaKho = calcWeightedAvg(
      vRows.map((r) => ({ value: r.tyLeThuHoiLuaKho, weight: r.tongLuaKhoForWeight }))
    );
    const avgTlDauVao = calcWeightedAvg(
      vRows.map((r) => ({ value: r.tlThuHoiDauVao, weight: r.canDauVaoForWeight }))
    );
    const totalLuaKhoKg = vRows.reduce(
      (s, r) => s + (r.tongLuaKhoForWeight && r.tongLuaKhoForWeight > 0 ? r.tongLuaKhoForWeight : 0),
      0
    );
    varietyAvgMap.set(variety, {
      variety,
      avgTyLeLuaKho,
      avgTlDauVao,
      customThreshold: resolveVarietyThreshold(variety, thresholds),
      lotCount: vRows.length,
      totalLuaKhoKg,
    });
  }

  // Bước 2: Chấm điểm từng lô theo 2 tiêu chí kết hợp
  const evaluatedRows: EvaluatedRecoveryRow[] = normalizedMeta.map((m) => {
    const r = m.raw;
    const bench = varietyAvgMap.get(m.effectiveVariety);
    const expectedThreshold = bench?.customThreshold ?? resolveVarietyThreshold(m.effectiveVariety, thresholds);
    const varietyAvgLuaKho = bench?.avgTyLeLuaKho ?? null;

    const val = r.tyLeThuHoiLuaKho;
    const diffFromThreshold = val != null ? val - expectedThreshold : null;
    const diffFromVarietyAvg =
      val != null && varietyAvgLuaKho != null ? val - varietyAvgLuaKho : null;

    const alertReasons: string[] = [];
    const belowThreshold = diffFromThreshold != null && diffFromThreshold < 0;
    const belowVarietyAvg =
      diffFromVarietyAvg != null && diffFromVarietyAvg <= -dropBelowAvgPct;

    if (belowThreshold && diffFromThreshold != null) {
      alertReasons.push(
        `Thấp hơn chuẩn ${expectedThreshold.toFixed(1)}% (${diffFromThreshold.toFixed(2)}%)`
      );
    }
    if (belowVarietyAvg && varietyAvgLuaKho != null && diffFromVarietyAvg != null) {
      alertReasons.push(
        `Thấp hơn TB giống ${varietyAvgLuaKho.toFixed(2)}% (${diffFromVarietyAvg.toFixed(2)}%)`
      );
    }

    let status: QualityStatus = 'good';
    if (
      (belowThreshold && belowVarietyAvg) ||
      (diffFromThreshold != null && diffFromThreshold <= -1.0)
    ) {
      status = 'bad';
    } else if (belowThreshold || belowVarietyAvg) {
      status = 'warn';
    }

    return {
      ...r,
      effectiveKcs: m.effectiveKcs,
      effectiveSupplier: m.effectiveSupplier,
      effectiveRegion: m.effectiveRegion,
      effectiveVariety: m.effectiveVariety,
      effectiveDryer: m.effectiveDryer,
      expectedThreshold,
      varietyAvgLuaKho,
      diffFromThreshold,
      diffFromVarietyAvg,
      status,
      alertReasons,
    };
  });

  // Bước 3: Tổng hợp theo 5 chiều
  const byKcs = aggregateByDimension(evaluatedRows, (r) => r.effectiveKcs);
  const bySupplier = aggregateByDimension(evaluatedRows, (r) => r.effectiveSupplier);
  const byRegion = aggregateByDimension(evaluatedRows, (r) => r.effectiveRegion);
  const byVariety = aggregateByDimension(evaluatedRows, (r) => r.effectiveVariety);
  const byDryer = aggregateByDimension(evaluatedRows, (r) => r.effectiveDryer);

  const totalLuaKhoKg = evaluatedRows.reduce(
    (s, r) => s + (r.tongLuaKhoForWeight && r.tongLuaKhoForWeight > 0 ? r.tongLuaKhoForWeight : 0),
    0
  );
  const totalDauVaoKg = evaluatedRows.reduce(
    (s, r) => s + (r.canDauVaoForWeight && r.canDauVaoForWeight > 0 ? r.canDauVaoForWeight : 0),
    0
  );
  const totalChenhLechKg = evaluatedRows.reduce((s, r) => s + (r.chenhLech ?? 0), 0);
  const avgTyLeLuaKho = calcWeightedAvg(
    evaluatedRows.map((r) => ({ value: r.tyLeThuHoiLuaKho, weight: r.tongLuaKhoForWeight }))
  );
  const avgTlDauVao = calcWeightedAvg(
    evaluatedRows.map((r) => ({ value: r.tlThuHoiDauVao, weight: r.canDauVaoForWeight }))
  );

  let badCount = 0;
  let warnCount = 0;
  let goodCount = 0;
  for (const r of evaluatedRows) {
    if (r.status === 'bad') badCount += 1;
    else if (r.status === 'warn') warnCount += 1;
    else goodCount += 1;
  }

  return {
    rows: evaluatedRows,
    varietyBenchmarks: Array.from(varietyAvgMap.values()).sort(
      (a, b) => b.totalLuaKhoKg - a.totalLuaKhoKg
    ),
    byKcs,
    bySupplier,
    byRegion,
    byVariety,
    byDryer,
    summary: {
      totalLots: evaluatedRows.length,
      totalLuaKhoKg,
      totalDauVaoKg,
      totalChenhLechKg,
      avgTyLeLuaKho,
      avgTlDauVao,
      badCount,
      warnCount,
      goodCount,
      worstKcs: byKcs.find((g) => g.groupKey !== '(Chưa rõ KCS)' && g.avgTyLeLuaKho != null) ?? byKcs[0] ?? null,
      worstSupplier: bySupplier.find((g) => g.groupKey !== '(Chưa rõ NCC)' && g.avgTyLeLuaKho != null) ?? bySupplier[0] ?? null,
      worstRegion: byRegion.find((g) => g.groupKey !== '(Chưa rõ vùng)' && g.avgTyLeLuaKho != null) ?? byRegion[0] ?? null,
    },
  };
}

/** Tạo tóm tắt đánh giá thu hồi & hao hụt gửi Zalo cho Ban Giám Đốc. */
export function buildAnalyticsZaloSummary(
  analytics: KcsRecoveryAnalyticsResult,
  periodLabel: string
): string {
  const { summary, byKcs, bySupplier, byRegion } = analytics;
  const lines: string[] = [];
  lines.push(`📊 ĐÁNH GIÁ THU HỒI & HAO HỤT (${periodLabel})`);
  lines.push(
    `• Tổng: ${summary.totalLots} lô | Lúa khô: ${Math.round(summary.totalLuaKhoKg).toLocaleString('vi-VN')} kg`
  );
  lines.push(
    `• TB Thu hồi lúa khô: ${summary.avgTyLeLuaKho != null ? `${summary.avgTyLeLuaKho.toFixed(2)}%` : '—'} | TB Đầu vào: ${summary.avgTlDauVao != null ? `${summary.avgTlDauVao.toFixed(2)}%` : '—'}`
  );
  lines.push(
    `• Phân loại lô: 🔴 Thấp hơn chuẩn: ${summary.badCount} | 🟡 Theo dõi: ${summary.warnCount} | 🟢 Đạt: ${summary.goodCount}`
  );

  const lowKcs = byKcs
    .filter((k) => k.avgTyLeLuaKho != null && k.status !== 'good')
    .slice(0, 5);
  if (lowKcs.length > 0) {
    lines.push('\n⚠️ KCS cần lưu ý (từ thấp nhất):');
    lowKcs.forEach((k, i) => {
      const diffTxt =
        k.diffFromBenchmark != null
          ? ` (${k.diffFromBenchmark >= 0 ? '+' : ''}${k.diffFromBenchmark.toFixed(2)}% so chuẩn)`
          : '';
      lines.push(
        `${i + 1}. ${k.groupKey}: ${k.avgTyLeLuaKho?.toFixed(2)}%${diffTxt} · ${k.lotCount} lô (${k.badCount} lô đỏ)`
      );
    });
  }

  const lowSup = bySupplier
    .filter((s) => s.avgTyLeLuaKho != null && s.status !== 'good')
    .slice(0, 5);
  if (lowSup.length > 0) {
    lines.push('\n⚠️ Nhà cung cấp thu hồi thấp:');
    lowSup.forEach((s, i) => {
      lines.push(
        `${i + 1}. ${s.groupKey}: ${s.avgTyLeLuaKho?.toFixed(2)}% · ${s.lotCount} lô (${s.badCount} lô đỏ)`
      );
    });
  }

  const lowReg = byRegion
    .filter((r) => r.avgTyLeLuaKho != null && r.status !== 'good')
    .slice(0, 5);
  if (lowReg.length > 0) {
    lines.push('\n📍 Vùng / Địa điểm cân thu hồi thấp:');
    lowReg.forEach((r, i) => {
      lines.push(
        `${i + 1}. ${r.groupKey}: ${r.avgTyLeLuaKho?.toFixed(2)}% · ${r.lotCount} lô`
      );
    });
  }

  return lines.join('\n');
}
