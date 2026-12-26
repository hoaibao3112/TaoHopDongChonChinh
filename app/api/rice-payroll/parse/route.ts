import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { requireAuthRoles } from '@/lib/auth';
import { parseRiceMasterExcel } from '@/lib/rice-payroll/excel-parser';
import { roundRiceTons } from '@/lib/rice-payroll/rounding';
import {
  deletePayrollTabState,
  getPayrollTabState,
  savePayrollTabState,
} from '@/lib/rice-payroll/state-store';
import { mergeMasterBatches } from '@/lib/rice-payroll/merge-engine';
import { RiceBatch } from '@/lib/rice-payroll/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export interface MasterBatchesPayload {
  fileName: string;
  batches: RiceBatch[];
  dates: string[];
  uploadedAt: string;
}

function loadSamplePayload(): {
  fileName: string;
  batches: RiceBatch[];
  dates: string[];
} | null {
  const jsonPath = path.join(process.cwd(), 'data', 'sample-batches.json');
  if (fs.existsSync(jsonPath)) {
    const raw = fs.readFileSync(jsonPath, 'utf-8');
    const data = JSON.parse(raw);
    const batches = Array.isArray(data.batches)
      ? (data.batches as RiceBatch[]).map((b) => ({
          ...b,
          roundedTons: roundRiceTons(b.dryWeightKg),
        }))
      : [];
    const dates = Array.isArray(data.dates) ? (data.dates as string[]) : [];
    return {
      fileName: 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026 (Dữ liệu mẫu)',
      batches,
      dates,
    };
  }

  const samplePath = path.join(process.cwd(), 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx');
  if (fs.existsSync(samplePath)) {
    const fileBuffer = fs.readFileSync(samplePath);
    const parsed = parseRiceMasterExcel(fileBuffer);
    return {
      fileName: 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx (Dữ liệu mẫu)',
      batches: parsed.batches,
      dates: parsed.dates,
    };
  }

  return null;
}

export async function POST(req: NextRequest) {
  const auth = requireAuthRoles(req, ['admin', 'payroll', 'dangtai'], { checkCsrf: true });
  if (!auth.ok) return auth.response;

  try {
    const contentType = req.headers.get('content-type') || '';

    // Trường hợp 1: Nạp dữ liệu mặc định / dữ liệu master đã lưu trong DB
    if (contentType.includes('application/json')) {
      const body = (await req.json().catch(() => ({}))) as {
        useSample?: boolean;
        forceSample?: boolean;
        resetMasterToSample?: boolean;
      };

      if (body.resetMasterToSample) {
        await deletePayrollTabState('master_batches', 'global');
        const sample = loadSamplePayload();
        if (!sample) {
          return NextResponse.json(
            { error: 'Không tìm thấy file dữ liệu mẫu trên máy chủ' },
            { status: 404 }
          );
        }
        return NextResponse.json({
          success: true,
          source: 'sample' as const,
          ...sample,
        });
      }

      if (body.useSample) {
        // Kiểm tra master_batches trong DB trước (trừ khi forceSample: true)
        if (!body.forceSample) {
          const savedMaster = await getPayrollTabState<MasterBatchesPayload>(
            'master_batches',
            'global'
          );
          if (
            savedMaster &&
            savedMaster.payload &&
            Array.isArray(savedMaster.payload.batches) &&
            savedMaster.payload.batches.length > 0
          ) {
            return NextResponse.json({
              success: true,
              source: 'db' as const,
              fileName: savedMaster.payload.fileName,
              batches: savedMaster.payload.batches,
              dates: savedMaster.payload.dates || [],
              uploadedAt: savedMaster.payload.uploadedAt || savedMaster.updatedAt,
            });
          }
        }

        const sample = loadSamplePayload();
        if (!sample) {
          return NextResponse.json(
            { error: 'Không tìm thấy file dữ liệu mẫu trên máy chủ' },
            { status: 404 }
          );
        }
        return NextResponse.json({
          success: true,
          source: 'sample' as const,
          ...sample,
        });
      }
    }

    // Trường hợp 2: Upload file mới từ máy người dùng qua FormData -> lưu vào master_batches DB
    const formData = await req.formData();
    const file = formData.get('file') as File | null;

    if (!file) {
      return NextResponse.json(
        { error: 'Vui lòng chọn hoặc tải lên một file Excel (.xlsx)' },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const parsed = parseRiceMasterExcel(buffer);
    const uploadedAt = new Date().toISOString();

    const mergeModeRaw = formData.get('mergeMode');
    const mergeMode = typeof mergeModeRaw === 'string' ? mergeModeRaw : 'merge';
    const protectedKeysRaw = formData.get('protectedKeys');
    const protectedKeys = new Set<string>();
    if (typeof protectedKeysRaw === 'string' && protectedKeysRaw.trim()) {
      try {
        const arr = JSON.parse(protectedKeysRaw);
        if (Array.isArray(arr)) {
          arr.forEach((k) => {
            if (typeof k === 'string' && k) protectedKeys.add(k);
          });
        }
      } catch {}
    }

    let finalBatches = parsed.batches;
    let finalDates = parsed.dates;
    let mergeStats = {
      addedCount: parsed.batches.length,
      updatedCount: 0,
      preservedEditedCount: 0,
      preservedArchivedCount: 0,
    };

    if (mergeMode !== 'replace') {
      const existingMaster = await getPayrollTabState<MasterBatchesPayload>(
        'master_batches',
        'global'
      );
      if (
        existingMaster?.payload?.batches &&
        Array.isArray(existingMaster.payload.batches) &&
        existingMaster.payload.batches.length > 0
      ) {
        const merged = mergeMasterBatches(
          existingMaster.payload.batches,
          parsed.batches,
          protectedKeys
        );
        finalBatches = merged.batches;
        finalDates = merged.dates;
        mergeStats = {
          addedCount: merged.addedCount,
          updatedCount: merged.updatedCount,
          preservedEditedCount: merged.preservedEditedCount,
          preservedArchivedCount: merged.preservedArchivedCount,
        };
      }
    }

    await savePayrollTabState<MasterBatchesPayload>('master_batches', 'global', {
      fileName: file.name,
      batches: finalBatches,
      dates: finalDates,
      uploadedAt,
    });

    return NextResponse.json({
      success: true,
      source: 'db' as const,
      fileName: file.name,
      uploadedAt,
      batches: finalBatches,
      totalRows: finalBatches.length,
      dates: finalDates,
      facilities: parsed.facilities,
      mergeStats,
    });
  } catch (error) {
    console.error('Lỗi khi đọc file Excel:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Lỗi không xác định khi đọc file Excel' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = requireAuthRoles(req, ['admin', 'payroll', 'dangtai'], { checkCsrf: true });
  if (!auth.ok) return auth.response;
  try {
    await deletePayrollTabState('master_batches', 'global');
    const sample = loadSamplePayload();
    return NextResponse.json({
      success: true,
      source: 'sample' as const,
      ...(sample || { fileName: '', batches: [], dates: [] }),
    });
  } catch (error) {
    console.error('Lỗi khi xóa master_batches:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Không thể khôi phục file mẫu' },
      { status: 500 }
    );
  }
}
