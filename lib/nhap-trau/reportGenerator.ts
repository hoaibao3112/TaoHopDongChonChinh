import ExcelJS from 'exceljs'
import type { ShipmentEntry, WorkbookMetadata } from './types'
import { SHEET_NAMES } from './config'
import { normalizeDate, safeFormatDate } from './validator'
import { findActualMainLastRow, findSummaryBoxStartRow, isDateLikeCell } from './excelReader'
import {
  buildDailyHuskExportReport,
  formatDateDDMMYYYY,
  formatViNumber,
  HuskShipmentRow,
  isCoSoRow,
  isOutsideContractRow,
  normalizeRowWithOutsideColumn,
  pad2,
  resolveXuatTrauCtyColumnIndices,
} from './dailyExportReport'

export { formatDateDDMMYYYY, formatViNumber }

export interface DailyReportResult {
  dateDisplay: string // DD/MM/YYYY
  dailyShipmentText: string
  contractBalanceText: string
  combinedText: string
  totalKg: number
  hdKg: number
  csKg: number
  totalRemainingKg: number
  contractCount: number
}

interface ParsedQ3ContractMeta {
  index: number
  displayName: string
  expiryText: string
}

/**
 * Tìm worksheet an toàn bất kể chuẩn Unicode NFD/NFC hay khoảng trắng thừa.
 */
export function findWorksheetSafe(
  workbook: ExcelJS.Workbook,
  targetName: string
): ExcelJS.Worksheet | undefined {
  const normTarget = targetName.normalize('NFC').trim().toLowerCase()
  return workbook.worksheets.find(
    (ws) => ws.name.normalize('NFC').trim().toLowerCase() === normTarget
  )
}

function readNumericCell(cellValue: ExcelJS.CellValue): number {
  if (typeof cellValue === 'number') {
    return Number.isFinite(cellValue) ? cellValue : 0
  }
  if (cellValue && typeof cellValue === 'object' && 'result' in cellValue) {
    const res = (cellValue as { result?: unknown }).result
    return typeof res === 'number' && Number.isFinite(res) ? res : Number(res) || 0
  }
  return Number(cellValue) || 0
}

/**
 * Đọc bảng tên hiển thị và ngày hết HĐ từ ô Q3 (mẫu báo cáo cũ trong sheet Tổng HĐ)
 */
function parseQ3TemplateMeta(q3Text: string): ParsedQ3ContractMeta[] {
  const results: ParsedQ3ContractMeta[] = []
  if (!q3Text) return results

  const lines = q3Text.split(/\r?\n/)
  for (const line of lines) {
    // Pattern: 1_Chị Bé Bảy (Châu Thị Chi): 416.779 (kg) x 1.700đ =>(ngày hết HĐ 15/10/2026)
    const match = line.match(
      /^\s*(\d+)_\s*([^:]+?):\s*[\d.,]+\s*\(kg\).*?(?:\(\s*(?:ngày hết\s*HĐ[^)]*)\)|=>\s*(.*))/i
    )
    if (match) {
      const idx = parseInt(match[1], 10)
      const displayName = match[2].trim()
      // Lấy nguyên phần ngày hết HĐ ở cuối dòng
      const expMatch = line.match(/(=>\s*\([^)]+\).*)$/)
      const expiryText = expMatch ? expMatch[1].trim() : ''
      results.push({ index: idx, displayName, expiryText })
    }
  }
  return results
}

/**
 * Khớp hợp đồng trong sheet Tổng HĐ với thông tin phụ (tên gọi đẹp, ngày hết HĐ) từ Q3 theo tên khách
 * (tránh bị lệch khi người dùng thêm hoặc xóa bớt dòng hợp đồng trong tương lai).
 */
function findMatchingQ3Meta(
  rawName: string,
  unusedQ3: ParsedQ3ContractMeta[]
): ParsedQ3ContractMeta | undefined {
  const norm = rawName.normalize('NFC').toLowerCase().trim()

  const matchByKeyword = (kw: string): number =>
    unusedQ3.findIndex((item) => item.displayName.normalize('NFC').toLowerCase().includes(kw))

  let foundIdx = -1
  if (norm.includes('bé bảy')) foundIdx = matchByKeyword('bé bảy')
  else if (norm.includes('lý minh anh')) foundIdx = matchByKeyword('lý minh anh')
  else if (norm.includes('bé ba')) foundIdx = matchByKeyword('bé ba')
  else if (norm.includes('liễu')) foundIdx = matchByKeyword('liễu')
  else if (norm.includes('anh tý') && norm.includes('giang')) foundIdx = matchByKeyword('anh tý')
  else if (norm.includes('giang thanh bình')) foundIdx = matchByKeyword('giang')
  else if (norm.includes('my tâm')) foundIdx = matchByKeyword('my tâm')
  else if (norm.includes('cẩm')) foundIdx = matchByKeyword('cẩm')
  else if (norm.includes('trang')) foundIdx = matchByKeyword('trang')
  else if (norm.includes('mai')) foundIdx = matchByKeyword('mai')
  else if (norm.includes('trâm anh')) foundIdx = matchByKeyword('trâm anh')
  else if (norm.includes('được phường')) foundIdx = matchByKeyword('được phường')
  else if (norm.includes('đăng thành phát')) foundIdx = matchByKeyword('đăng')
  else if (norm.includes('tiến')) foundIdx = matchByKeyword('tiến')
  else if (norm.includes('nam hoàng')) foundIdx = matchByKeyword('nam hoàng')
  else {
    // Fallback: tìm bất kỳ chữ đầu trùng nhau
    const firstWord = norm.split(/\s+/)[0]
    if (firstWord && firstWord.length >= 2) {
      foundIdx = matchByKeyword(firstWord)
    }
  }

  if (foundIdx !== -1) {
    const matched = unusedQ3[foundIdx]
    unusedQ3.splice(foundIdx, 1)
    return matched
  }
  return undefined
}

/**
 * Cộng 1 tháng từ ngày ký HĐ để suy ra ngày hết HĐ mặc định nếu chưa có trong mẫu.
 */
function computeDefaultExpiryDate(signDate: Date | null): string {
  if (!signDate || isNaN(signDate.getTime())) return ''
  const d = new Date(signDate.getTime())
  d.setUTCMonth(d.getUTCMonth() + 1)
  const day = pad2(d.getUTCDate())
  const month = pad2(d.getUTCMonth() + 1)
  const year = d.getUTCFullYear()
  return `=>(ngày hết HĐ ${day}/${month}/${year})`
}

/**
 * Sinh toàn bộ 2 đoạn báo cáo văn bản tự động theo đúng mẫu thực tế của người dùng.
 */
export function generateDailyReports(
  workbook: ExcelJS.Workbook,
  pendingEntries: ShipmentEntry[],
  targetDateStr: string,
  metadata?: WorkbookMetadata
): DailyReportResult {
  const normTargetDate = normalizeDate(targetDateStr)
  const dateDisplay = formatDateDDMMYYYY(normTargetDate)

  // ─── 1. TỔNG HỢP BÁO CÁO XUẤT TRẤU TRONG NGÀY (ĐOẠN 1) ──────────────────────
  const dailyRows: HuskShipmentRow[] = []

  // A. Quét các chuyến ĐÃ CÓ trong sổ tổng "Xuat Trấu Cty" của ngày targetDateStr
  const mainSheet = findWorksheetSafe(workbook, SHEET_NAMES.MAIN)
  if (mainSheet) {
    const lastRow = findActualMainLastRow(mainSheet)
    const scanStart = Math.max(4, lastRow - 400)
    const headerCells: unknown[] = []
    const headerExcelRow = mainSheet.getRow(3)
    for (let c = 1; c <= 20; c++) {
      headerCells.push(headerExcelRow.getCell(c).value)
    }
    const cols = resolveXuatTrauCtyColumnIndices(headerCells)

    for (let r = scanStart; r <= lastRow; r++) {
      const row = mainSheet.getRow(r)
      const dateVal = row.getCell(cols.colDate + 1).value
      if (!isDateLikeCell(dateVal)) continue

      let rowDateNorm = ''
      if (dateVal instanceof Date) {
        rowDateNorm = safeFormatDate(dateVal)
      } else {
        rowDateNorm = normalizeDate(String(dateVal))
      }

      if (rowDateNorm === normTargetDate) {
        const team = String(row.getCell(cols.colTeam + 1).value || '').trim()
        const vehicleName = String(row.getCell(cols.colVehicle + 1).value || '').trim()
        const rawXe = readNumericCell(row.getCell(cols.colXe + 1).value)
        const rawGhe = readNumericCell(row.getCell(cols.colGhe + 1).value)
        const customer = String(row.getCell(cols.colCustomer + 1).value || '').trim()
        const note = String(row.getCell(cols.colNote + 1).value || '').trim()
        const rawOutsideCell =
          cols.colOutside >= 0 ? row.getCell(cols.colOutside + 1).value : undefined

        const normalized = normalizeRowWithOutsideColumn({
          rawOutsideCell,
          vehicleName,
          kgXe: rawXe,
          kgGhe: rawGhe,
          customer,
          note,
        })

        if (normalized.kgXe > 0 || normalized.kgGhe > 0) {
          dailyRows.push({
            rowNumber: r,
            dateIso: rowDateNorm,
            dateDisplay,
            team,
            vehicleName,
            kgXe: normalized.kgXe,
            kgGhe: normalized.kgGhe,
            customer,
            note,
            outsideKg: normalized.outsideKg,
            isOutsideExplicit: normalized.isOutsideExplicit,
          })
        }
      }
    }
  }

  // B. Cộng thêm các phiếu ĐANG NHẬP MỚI trong pendingEntries có ngày = targetDateStr
  for (let i = 0; i < pendingEntries.length; i++) {
    const entry = pendingEntries[i]
    if (normalizeDate(entry.date) !== normTargetDate) continue
    const kg = Number(entry.weightKg) || 0
    if (kg <= 0) continue

    const sheetMeta = metadata?.customerSheets.find(
      (s) => s.sheetName === entry.targetSheetName
    )
    const customerName =
      sheetMeta?.mainCustomerName || entry.customer || entry.targetSheetName

    dailyRows.push({
      rowNumber: 100000 + i,
      dateIso: normTargetDate,
      dateDisplay,
      team: entry.team || '',
      vehicleName: entry.vehicleName || '',
      kgXe: entry.type === 'Xe' ? kg : 0,
      kgGhe: entry.type === 'Ghe' ? kg : 0,
      customer: customerName,
      note: entry.note || 'HĐ',
    })
  }

  // C. Tổng hợp chuẩn dùng chung với trang /bao-cao-xuat-trau
  const dailyReport = buildDailyHuskExportReport(dailyRows, normTargetDate)
  const dailyShipmentText = dailyReport.plainText
  const totalKg = dailyReport.totalKg
  const hdKg = dailyReport.hdKg
  const csKg = dailyReport.csKg

  // ─── 2. TỔNG HỢP BÁO CÁO HỢP ĐỒNG & TỒN KHO (ĐOẠN 2) ──────────────────────
  const tongHdSheet = findWorksheetSafe(workbook, SHEET_NAMES.SUMMARY)
  const lines2: string[] = []
  let totalRemainingKg = 0
  let contractCount = 0

  if (tongHdSheet) {
    const q3Raw = String(tongHdSheet.getCell('Q3').value || '')
    const parsedQ3 = parseQ3TemplateMeta(q3Raw)

    // Tính số kg mới xuất theo từng (sheetName, sumCell) từ pendingEntries (chỉ tính các phiếu xuất HĐ)
    const addedByTarget = new Map<string, number>()
    for (const entry of pendingEntries) {
      if (
        isCoSoRow(entry.note || '', entry.customer || '') ||
        isOutsideContractRow(entry.note || '')
      ) {
        continue
      }
      const kg = Number(entry.weightKg) || 0
      if (kg <= 0 || !entry.targetSheetName) continue

      const sheetMeta = metadata?.customerSheets.find(
        (s) => s.sheetName === entry.targetSheetName
      )
      const contractMeta = sheetMeta?.contracts.find((c) => c.row === entry.contractRow)
      if (contractMeta) {
        const cellUpper = contractMeta.sumCell.toUpperCase()
        const key1 = `${entry.targetSheetName.normalize('NFC').trim().toUpperCase()}!${cellUpper}`
        addedByTarget.set(key1, (addedByTarget.get(key1) || 0) + kg)

        if (sheetMeta?.sheetName) {
          const keySheet = `${sheetMeta.sheetName.normalize('NFC').trim().toUpperCase()}!${cellUpper}`
          addedByTarget.set(keySheet, (addedByTarget.get(keySheet) || 0) + kg)
        }
        if (sheetMeta?.customerName) {
          const keyCust = `${sheetMeta.customerName.normalize('NFC').trim().toUpperCase()}!${cellUpper}`
          addedByTarget.set(keyCust, (addedByTarget.get(keyCust) || 0) + kg)
        }
        if (sheetMeta?.mainCustomerName) {
          const keyMain = `${sheetMeta.mainCustomerName.normalize('NFC').trim().toUpperCase()}!${cellUpper}`
          addedByTarget.set(keyMain, (addedByTarget.get(keyMain) || 0) + kg)
        }
      }
    }

    const unusedQ3 = [...parsedQ3]
    const contractDetailLines: string[] = []
    let lastSeenCustomerName = ''

    for (let r = 4; r <= 50; r++) {
      const row = tongHdSheet.getRow(r)
      let rawName = row.getCell('B').value
      const qtyContract = Number(row.getCell('G').value) || 0
      const statusStr = String(row.getCell('J').value || '').trim()

      if (rawName) {
        lastSeenCustomerName = String(rawName).trim()
      } else if (qtyContract > 0 && lastSeenCustomerName) {
        rawName = lastSeenCustomerName
      }

      if (!rawName || qtyContract <= 0 || /đã\s*xong|hết|hủy/i.test(statusStr)) continue

      const idx = contractDetailLines.length + 1
      const price = Number(row.getCell('E').value) || 0
      const signDateVal = row.getCell('D').value
      const signDate = signDateVal instanceof Date ? signDateVal : null

      // Đọc giá trị tồn hiện có ở cột I hoặc tính từ G - H
      const hCell = row.getCell('H')
      const iCell = row.getCell('I')

      let currentExported = 0
      if (typeof hCell.result === 'number') {
        currentExported = hCell.result
      } else if (typeof hCell.value === 'number') {
        currentExported = hCell.value
      }

      let currentRemaining = 0
      if (typeof iCell.result === 'number') {
        currentRemaining = iCell.result
      } else if (typeof iCell.value === 'number') {
        currentRemaining = iCell.value
      } else {
        currentRemaining = Math.max(0, qtyContract - currentExported)
      }

      // Kiểm tra công thức liên kết ở cột H: ví dụ ='CHỊ 7 (CTC)'!F6
      let linkFormula = ''
      if (hCell.formula) {
        linkFormula = hCell.formula
      } else if (typeof hCell.value === 'object' && hCell.value !== null && 'formula' in hCell.value) {
        linkFormula = (hCell.value as { formula: string }).formula
      }

      let addedKg = 0
      if (linkFormula) {
        const refMatch = linkFormula.match(/^'?([^'!]+)'?!([A-Z]+\d+)$/i)
        if (refMatch) {
          const refSheet = refMatch[1].normalize('NFC').trim().toUpperCase()
          const refCell = refMatch[2].toUpperCase()
          addedKg = addedByTarget.get(`${refSheet}!${refCell}`) || 0
        }
      }

      const finalRemaining = Math.max(0, currentRemaining - addedKg)
      totalRemainingKg += finalRemaining

      // Khớp thông tin tên hiển thị & ngày hết HĐ từ mẫu theo tên khách (an toàn khi thêm/xóa HĐ)
      const q3Match = findMatchingQ3Meta(String(rawName), unusedQ3)
      const displayName = q3Match?.displayName || String(rawName).trim()
      const expiryStr = q3Match?.expiryText || computeDefaultExpiryDate(signDate)

      contractDetailLines.push(
        `${idx}_${displayName}: ${formatViNumber(finalRemaining)} (kg) x ${formatViNumber(price)}đ ${expiryStr}`.trim()
      )
    }

    contractCount = contractDetailLines.length
    lines2.push(`Dạ em gửi báo cáo hợp đồng & xuất trấu:`)
    lines2.push(`Ngày ${dateDisplay}`)
    lines2.push(`Xuất HĐ: ${formatViNumber(hdKg)} (kg)`)
    lines2.push(`Tổng tồn: ${formatViNumber(totalRemainingKg)} (kg)`)
    lines2.push(`Tổng: ${contractCount} hợp đồng`)
    lines2.push(`* Trong đó:`)
    lines2.push(...contractDetailLines)
  }

  const contractBalanceText = lines2.join('\n')
  const combinedText = [dailyShipmentText, contractBalanceText].filter(Boolean).join('\n\n')

  return {
    dateDisplay,
    dailyShipmentText,
    contractBalanceText,
    combinedText,
    totalKg,
    hdKg,
    csKg,
    totalRemainingKg,
    contractCount,
  }
}

/**
 * Cập nhật luôn 2 ô hộp báo cáo văn bản ngay bên trong file Excel trước khi xuất.
 */
export function updateExcelReportTextBoxes(
  workbook: ExcelJS.Workbook,
  report: DailyReportResult
): void {
  // 1. Cập nhật hộp màu xanh cuối sheet "Xuat Trấu Cty"
  const mainSheet = findWorksheetSafe(workbook, SHEET_NAMES.MAIN)
  if (mainSheet) {
    const summaryStart = findSummaryBoxStartRow(mainSheet, 4)
    if (summaryStart !== null) {
      // Hộp màu xanh được merge C{start}:F{end}, ô góc trên bên trái là C{start}
      const boxCell = mainSheet.getCell(`C${summaryStart}`)
      boxCell.value = report.dailyShipmentText
    }
  }

  // 2. Cập nhật ô Q3 và ngày tiêu đề B1 trên sheet "Tổng HĐ"
  const tongHdSheet = findWorksheetSafe(workbook, SHEET_NAMES.SUMMARY)
  if (tongHdSheet) {
    if (report.contractBalanceText) {
      tongHdSheet.getCell('Q3').value = report.contractBalanceText
    }
    const b1Val = String(tongHdSheet.getCell('B1').value || '')
    if (b1Val.includes('TÍNH ĐẾN HẾT NGÀY')) {
      tongHdSheet.getCell('B1').value = b1Val.replace(
        /TÍNH ĐẾN HẾT NGÀY\s+\d{1,2}\/\d{1,2}\/\d{4}/i,
        `TÍNH ĐẾN HẾT NGÀY ${report.dateDisplay}`
      )
    }
  }
}

