import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  deleteContractBackupFromDb,
  getContractBackupByIdFromDb,
  insertContractBackupToDb,
  listContractBackupsFromDb,
} from '../db';
import { ContractBackupMetadata } from './types';

const MAX_KEEP_BACKUPS = 15;

function getLocalBackupDir(): string {
  try {
    const dir = path.join(process.cwd(), 'data', 'contract-backups');
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  } catch {
    const tmpDir = path.join('/tmp', 'contract-backups');
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true });
    }
    return tmpDir;
  }
}

function getSafeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
}

function getLocalMetaPath(id: string): string {
  return path.join(getLocalBackupDir(), `${getSafeId(id)}.meta.json`);
}

function getLocalBinPath(id: string): string {
  return path.join(getLocalBackupDir(), `${getSafeId(id)}.xlsx`);
}

function listLocalBackups(): ContractBackupMetadata[] {
  try {
    const dir = getLocalBackupDir();
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.meta.json'));
    const list: ContractBackupMetadata[] = [];
    for (const f of files) {
      try {
        const raw = fs.readFileSync(path.join(dir, f), 'utf8');
        const meta = JSON.parse(raw) as ContractBackupMetadata;
        if (meta && meta.id) list.push(meta);
      } catch {
        // ignore corrupt meta file
      }
    }
    return list
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, MAX_KEEP_BACKUPS);
  } catch {
    return [];
  }
}

function pruneLocalBackups() {
  try {
    const all = listLocalBackups();
    const dir = getLocalBackupDir();
    const allMetas = fs.readdirSync(dir).filter((f) => f.endsWith('.meta.json'));
    if (allMetas.length <= MAX_KEEP_BACKUPS) return;

    const keepIds = new Set(all.map((a) => getSafeId(a.id)));
    for (const metaFile of allMetas) {
      const id = metaFile.replace(/\.meta\.json$/, '');
      if (!keepIds.has(id)) {
        try {
          fs.unlinkSync(path.join(dir, metaFile));
        } catch {
          // ignore
        }
        try {
          fs.unlinkSync(path.join(dir, `${id}.xlsx`));
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
}

export async function saveContractWorkbookBackup(input: {
  fileName: string;
  fileData: Buffer;
  sourceNote?: string;
  createdBy?: string;
}): Promise<ContractBackupMetadata> {
  const sha256 = crypto.createHash('sha256').update(input.fileData).digest('hex');
  const id = `ct_${Date.now()}_${sha256.slice(0, 8)}`;
  const nowIso = new Date().toISOString();

  // 1. Thử lưu vào PostgreSQL trước (bền vững trên mọi thiết bị & Vercel serverless)
  const dbSaved = await insertContractBackupToDb({
    id,
    fileName: input.fileName,
    fileSizeBytes: input.fileData.length,
    sha256,
    sourceNote: input.sourceNote || '',
    createdBy: input.createdBy || '',
    fileData: input.fileData,
    keepLimit: MAX_KEEP_BACKUPS,
  });

  const resultMeta: ContractBackupMetadata = dbSaved
    ? {
        id: dbSaved.id,
        fileName: dbSaved.file_name,
        fileSizeBytes: dbSaved.file_size_bytes,
        sha256: dbSaved.sha256,
        sourceNote: dbSaved.source_note,
        createdBy: dbSaved.created_by,
        createdAt: dbSaved.created_at,
      }
    : {
        id,
        fileName: input.fileName,
        fileSizeBytes: input.fileData.length,
        sha256,
        sourceNote: input.sourceNote || '',
        createdBy: input.createdBy || '',
        createdAt: nowIso,
      };

  // 2. Lưu thêm vào ổ đĩa local /tmp nếu ghi được để dự phòng offline/dev
  try {
    fs.writeFileSync(getLocalBinPath(resultMeta.id), input.fileData);
    fs.writeFileSync(getLocalMetaPath(resultMeta.id), JSON.stringify(resultMeta, null, 2));
    pruneLocalBackups();
  } catch {
    // Vercel read-only cwd fallback ignored
  }

  return resultMeta;
}

export async function listContractWorkbookBackups(): Promise<ContractBackupMetadata[]> {
  const fromDb = await listContractBackupsFromDb(MAX_KEEP_BACKUPS);
  if (fromDb && fromDb.length > 0) {
    return fromDb.map((r) => ({
      id: r.id,
      fileName: r.file_name,
      fileSizeBytes: r.file_size_bytes,
      sha256: r.sha256,
      sourceNote: r.source_note,
      createdBy: r.created_by,
      createdAt: r.created_at,
    }));
  }

  const fromLocal = listLocalBackups();
  if (fromLocal.length > 0) return fromLocal;

  return fromDb
    ? fromDb.map((r) => ({
        id: r.id,
        fileName: r.file_name,
        fileSizeBytes: r.file_size_bytes,
        sha256: r.sha256,
        sourceNote: r.source_note,
        createdBy: r.created_by,
        createdAt: r.created_at,
      }))
    : [];
}

export async function getContractWorkbookBackupFile(id: string): Promise<{
  meta: ContractBackupMetadata;
  fileData: Buffer;
} | null> {
  const dbRow = await getContractBackupByIdFromDb(id);
  if (dbRow && dbRow.file_data) {
    return {
      meta: {
        id: dbRow.id,
        fileName: dbRow.file_name,
        fileSizeBytes: dbRow.file_size_bytes,
        sha256: dbRow.sha256,
        sourceNote: dbRow.source_note,
        createdBy: dbRow.created_by,
        createdAt: dbRow.created_at,
      },
      fileData: dbRow.file_data,
    };
  }

  try {
    const metaPath = getLocalMetaPath(id);
    const binPath = getLocalBinPath(id);
    if (fs.existsSync(metaPath) && fs.existsSync(binPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as ContractBackupMetadata;
      const fileData = fs.readFileSync(binPath);
      return { meta, fileData };
    }
  } catch {
    // ignore
  }

  return null;
}

export async function removeContractWorkbookBackup(id: string): Promise<boolean> {
  const dbDeleted = await deleteContractBackupFromDb(id);
  let localDeleted = false;
  try {
    const metaPath = getLocalMetaPath(id);
    const binPath = getLocalBinPath(id);
    if (fs.existsSync(metaPath)) {
      fs.unlinkSync(metaPath);
      localDeleted = true;
    }
    if (fs.existsSync(binPath)) {
      fs.unlinkSync(binPath);
      localDeleted = true;
    }
  } catch {
    // ignore
  }
  return dbDeleted || localDeleted;
}
