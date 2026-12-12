import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  getActiveContractWorkbookFromDb,
  upsertActiveContractWorkbookToDb,
} from '../db';
import { saveContractWorkbookBackup } from '../contract-deduction/backup-store';

export interface ActiveContractWorkbook {
  fileName: string;
  fileSizeBytes: number;
  sha256: string;
  uploadedBy: string;
  uploadedAt: string;
  fileData: Buffer;
}

function getLocalDir(): string {
  return path.join(process.cwd(), 'data', 'active-contract');
}

/**
 * Lấy file hợp đồng đang dùng: ưu tiên PostgreSQL, dự phòng ổ đĩa local (dev).
 * Trả về null nếu chưa ai nạp file nào (khi đó dùng file mẫu trên máy chủ).
 */
export async function getActiveContractWorkbook(): Promise<ActiveContractWorkbook | null> {
  const fromDb = await getActiveContractWorkbookFromDb();
  if (fromDb) return fromDb;

  try {
    const metaPath = path.join(getLocalDir(), 'current.json');
    const binPath = path.join(getLocalDir(), 'current.xlsx');
    if (!fs.existsSync(metaPath) || !fs.existsSync(binPath)) return null;
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as Omit<ActiveContractWorkbook, 'fileData'>;
    return { ...meta, fileData: fs.readFileSync(binPath) };
  } catch {
    return null;
  }
}

/**
 * Nạp file mới làm file đang dùng. Bản đang dùng trước đó (nếu có) được lưu vào
 * lịch sử backup trước khi bị ghi đè, nên luôn có thể khôi phục.
 */
export async function setActiveContractWorkbook(input: {
  fileName: string;
  fileData: Buffer;
  uploadedBy: string;
}): Promise<ActiveContractWorkbook> {
  const previous = await getActiveContractWorkbook();
  if (previous) {
    await saveContractWorkbookBackup({
      fileName: previous.fileName,
      fileData: previous.fileData,
      sourceNote: 'Bản trước khi nạp file mới',
      createdBy: previous.uploadedBy,
    });
  }

  const record: ActiveContractWorkbook = {
    fileName: input.fileName,
    fileSizeBytes: input.fileData.length,
    sha256: crypto.createHash('sha256').update(input.fileData).digest('hex'),
    uploadedBy: input.uploadedBy,
    uploadedAt: new Date().toISOString(),
    fileData: input.fileData,
  };

  const savedToDb = await upsertActiveContractWorkbookToDb({
    fileName: record.fileName,
    fileSizeBytes: record.fileSizeBytes,
    sha256: record.sha256,
    uploadedBy: record.uploadedBy,
    fileData: record.fileData,
  });

  if (!savedToDb) {
    try {
      const dir = getLocalDir();
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'current.xlsx'), record.fileData);
      const { fileData: _omit, ...meta } = record;
      fs.writeFileSync(path.join(dir, 'current.json'), JSON.stringify(meta, null, 2));
    } catch (err) {
      throw new Error(
        'Không lưu được file: máy chủ chưa kết nối cơ sở dữ liệu và không ghi được ổ đĩa.',
        { cause: err }
      );
    }
  }

  return record;
}