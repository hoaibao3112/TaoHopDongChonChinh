Kế Hoạch Lưu Toàn Bộ Dữ Liệu Tính Lương Vào Cơ Sở Dữ Liệu (DB)
1. Bối Cảnh & Vấn Đề Hiện Tại

Hiện tại hệ thống đã có sẵn bảng PostgreSQL payroll_tab_states (lib/db.ts#L117-L123), lớp lưu trữ lib/rice-payroll/state-store.ts, API app/api/rice-payroll/state/route.ts, và hook hooks/usePayrollAutoSave.ts gắn vào 6 tab tính lương. Tuy nhiên vẫn còn 4 lỗ hổng lớn khiến dữ liệu bị mất hoặc quay về mặc định khi tải lại trang / đổi máy:

Chưa lưu file Excel lúa đã nạp (allBatches) vào DB ở 5/6 tab:
RicePayrollView.tsx (xuat_cs1), RiceNhapCS1View.tsx (nhap_cs1), RiceNhapCS2View.tsx (cs2_duong), RiceXuatNSXTMView.tsx (xuat_nsx_tm), và RiceChumLoView.tsx (chum_lo) đều gọi POST /api/rice-payroll/parse với { useSample: true } khi mở trang, nên sau khi F5 hoặc mở trên máy khác sẽ quay về file tĩnh data/sample-batches.json, làm mất dữ liệu file lúa mới nạp.
Chỉ duy nhất RiceNhapNSXTMView.tsx (nhap_nsx_tm) đang lưu allEntries + tên file trong DB.
Chưa có lịch sử xuất Excel & chốt kỳ lương trong DB:
Khi bấm Xuất Excel trên 6 tab tính lương (/api/rice-payroll/export-monthly, cs1-export, cs2-unified-export, nsx-tm-export, xuat-nsx-tm-export, chum-lo-export) và tab Nhập Trấu, file chỉ được tải về máy client mà không ghi snapshot kết quả đã tính / đã xuất vào DB để tra cứu, khôi phục hay tải lại sau này.
Nguy cơ mất dữ liệu đang nhập dở khi bấm Xuất Excel ngay (do debounce 500ms):
usePayrollAutoSave hiện không trả ra hàm flushNow() đồng bộ để ép ghi DB xong trước khi gọi API xuất Excel.
Tab Nhập Trấu (husk_draft) & lựa chọn tháng/cơ sở gần nhất chưa đồng bộ DB:
ALLOWED_PAYROLL_TAB_KEYS đã khai báo 'husk_draft' nhưng NhapTrauView.tsx chưa gắn usePayrollAutoSave (chỉ lưu husk_monthly_records khi bấm lưu/xuất).
Tháng / cơ sở đang chọn (selectedMonthKey, selectedFacilityKey) hiện chỉ lưu ở localStorage của trình duyệt.
2. Kiến Trúc Dữ Liệu Mới Trong PostgreSQL
A. Tận dụng & mở rộng bảng payroll_tab_states
Bổ sung các tabKey hợp lệ trong ALLOWED_PAYROLL_TAB_KEYS (lib/rice-payroll/state-store.ts#L9-L17):
'master_batches' (monthKey = 'global'): lưu dữ liệu phân tích mới nhất từ file Excel lúa tươi (fileName, batches, dates, uploadedAt) dùng chung cho cả 5 tab gọi /api/rice-payroll/parse.
'tab_preferences' (monthKey = 'global' hoặc theo tab): lưu selectedMonthKey, selectedFacilityKey đang làm việc gần nhất.
Giữ nguyên 6 tab chỉnh sửa theo tháng (xuat_cs1, nhap_cs1, cs2_duong, nhap_nsx_tm, xuat_nsx_tm, chum_lo) và kích hoạt 'husk_draft' cho NhapTrauView.tsx.
B. Thêm bảng payroll_export_history trong lib/db.ts
sql
CREATE TABLE IF NOT EXISTS payroll_export_history (
  id VARCHAR(80) PRIMARY KEY,
  tab_key VARCHAR(40) NOT NULL,
  month_key VARCHAR(32) NOT NULL,
  facility_key VARCHAR(20) NOT NULL DEFAULT '',
  file_name VARCHAR(255) NOT NULL,
  source_file_name VARCHAR(255) NOT NULL DEFAULT '',
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  state_snapshot JSONB NOT NULL,
  export_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  exported_by VARCHAR(64) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_payroll_export_history_tab_created
  ON payroll_export_history (tab_key, created_at DESC);
summary: { totalBatches, totalTons, totalAmount, rowCount } để hiển thị nhanh danh sách lịch sử không cần giải nén snapshot nặng.
state_snapshot: bản chụp cấu hình + chỉnh sửa tay của tab tại đúng thời điểm xuất -> bấm "Khôi phục bản này" là khôi phục nguyên trạng vào bảng làm việc & DB.
export_payload: payload đã gửi tới route xuất Excel tương ứng -> bấm "Tải lại file Excel" là gọi lại route export và tải về đúng file đã xuất mà không cần tính lại.
3. Các Quyết Định Thiết Kế Chính (Key Decisions)
Lưu kho file lúa gốc tập trung (master_batches) thay vì nhét allBatches (~1 MB) vào từng lần auto-save của 5 tab:
Lý do: Dữ liệu sample-batches.json nặng ~1 MB. Nếu nhét allBatches vào autoSavePayload của mỗi tab, mỗi lần người dùng sửa 1 ô giá hoặc 1 số tấn sẽ gửi 1 MB JSON lên PostgreSQL/Redis/localStorage (chậm, dễ vượt quota localStorage). Tách master_batches chỉ ghi 1 lần khi nạp file Excel mới giữ cho auto-save từng lần chỉnh sửa chỉ còn ~5–20 KB và tự đồng bộ file lúa mới giữa cả 5 tab.
Nạp DB tự động ngay trong POST /api/rice-payroll/parse:
Khi client upload file mới (FormData): parse workbook -> lưu { fileName, batches, dates, uploadedAt } vào master_batches trong DB -> trả về cho UI.
Khi các tab mở lên với { useSample: true }: server kiểm tra master_batches trong DB trước; nếu có dữ liệu đã nạp trước đó -> trả về ngay dữ liệu DB (source: 'db'); nếu DB chưa từng lưu file nào mới fallback về data/sample-batches.json (source: 'sample'). Hỗ trợ cờ { forceSample: true } cho nút "Khôi phục về file mẫu gốc".
Lưu lịch sử xuất file thống nhất qua 1 API (/api/rice-payroll/history) + ép flush trước khi xuất:
Thêm hàm flushNow(): Promise<void> vào hooks/usePayrollAutoSave.ts để mọi hàm handleExport... gọi await flushNow() trước, đảm bảo bảng payroll_tab_states cập nhật tức thì trước khi tải file.
Sau khi route xuất Excel thành công (res.ok), client ghi 1 bản snapshot vào POST /api/rice-payroll/history (chỉ ~10–30 KB không cần lặp lại 1 MB allBatches).
Gắn giao diện Lịch Sử Đã Lưu & Khôi Phục ngay trong PayrollSaveStatusBadge:
Bổ sung nút 📜 Lịch sử đã xuất + Modal xem danh sách các tháng/lần đã lưu trong DB, tải lại file Excel cũ, hoặc khôi phục lại state cũ lên giao diện dùng chung cho toàn bộ các tab tính lương.
Chế độ an toàn đa lớp (PostgreSQL -> Upstash Redis -> Local JSON):
Theo đúng mô hình fallback 3 lớp của lib/rice-payroll/state-store.ts để chạy ổn định cả trên Vercel (PostgreSQL/Redis) lẫn chạy local.
4. Lộ Trình & Danh Sách File Cần Sửa / Tạo Mới
Nhóm 1 — Lớp DB & API lưu trữ dùng chung
lib/db.ts:
Khai báo bảng payroll_export_history trong ensureTables().
Thêm các hàm insertPayrollExportHistoryToDb, listPayrollExportHistoryFromDb, getPayrollExportHistoryByIdFromDb, deletePayrollExportHistoryFromDb, và listSavedMonthsByTabFromDb (trả về danh sách month_key đã có dữ liệu trong DB của từng tab).
lib/rice-payroll/state-store.ts:
Bổ sung 'master_batches' và 'tab_preferences' vào ALLOWED_PAYROLL_TAB_KEYS.
Tạo lib/rice-payroll/history-store.ts (theo chuẩn 3 lớp PostgreSQL -> Redis -> file cục bộ) để lưu/đọc PayrollExportRecord.
app/api/rice-payroll/parse/route.ts:
POST với file: parse xong gọi savePayrollTabState('master_batches', 'global', ...) lưu vào DB.
POST với { useSample: true }: đọc getPayrollTabState('master_batches', 'global') từ DB trước (trừ khi forceSample: true), trả kèm source: 'db' | 'sample' và uploadedAt.
Bổ sung DELETE (hoặc { resetMasterToSample: true }) để xóa master_batches khi người dùng muốn quay lại file mẫu gốc.
Tạo app/api/rice-payroll/history/route.ts:
GET ?tab=...&month=...: liệt kê lịch sử đã xuất (hoặc kèm id=... để lấy toàn bộ state_snapshot và export_payload) + danh sách tháng đã có dữ liệu trong payroll_tab_states.
POST: lưu bản ghi lịch sử xuất Excel mới (có kiểm tra isRequestAuthenticated + isSameOrigin).
DELETE ?id=...: xóa một bản ghi lịch sử.
Nhóm 2 — Hook Auto-Save & Component UI dùng chung
hooks/usePayrollAutoSave.ts:
Xuất thêm flushNow(): Promise<void> để xả ngay gói đang chờ debounce lên DB trước khi xuất Excel hoặc chuyển tab.
Xuất thêm thông tin savedMonths: string[] (từ DB) để người dùng biết những tháng nào đang có dữ liệu đã lưu ngay cả khi file hiện tại chỉ lọc vài tháng.
components/PayrollSaveStatusBadge.tsx:
Thêm nút 📜 Lịch sử đã lưu mở panel xem các lần đã xuất Excel / chốt lương từ DB, kèm 2 nút hành động trên từng dòng: "Khôi phục vào bảng" và "Tải lại Excel" (và nút Xóa).
Bổ sung badge nhỏ hiển thị nguồn file lúa (Đang dùng file DB: ... / Dữ liệu mẫu gốc) + nút khôi phục file mẫu khi cần.
Nhóm 3 — Tích hợp đầy đủ vào toàn bộ 7 tab tính lương
components/RicePayrollView.tsx (tabKey: 'xuat_cs1'):
Khi tải file mới hoặc reset về mẫu, cập nhật qua /api/rice-payroll/parse (tự lưu master_batches vào DB).
Lưu/khôi phục selectedFacilityKey & selectedMonthKey qua tab_preferences.
Trong handleExportExcel: gọi await flushNow() trước khi fetch /api/rice-payroll/export-monthly, sau khi xuất xong lưu snapshot vào POST /api/rice-payroll/history (kèm handler khôi phục snapshot & tải lại Excel từ export_payload).
components/RiceNhapCS1View.tsx (tabKey: 'nhap_cs1'):
Di chuyển manualBatches vào DB qua cs1AutoSavePayload (bổ sung fallback/hydrate chuẩn từ DB thay vì lệch giữa cs1_manual_batches ở localStorage).
Lưu selectedMonthKey vào DB tab_preferences.
Trong exportSingleTeamExcel / handleExportBothTeams: gọi await flushNow() và ghi lịch sử cs1-export vào payroll_export_history (lưu theo đội NGHỊ / NGUYÊN).
components/RiceNhapCS2View.tsx (tabKey: 'cs2_duong'):
Đọc/lưu file lúa qua /api/rice-payroll/parse (hưởng đồng bộ master_batches từ DB).
Trong handleExport... (gọi /api/rice-payroll/cs2-unified-export): gọi await flushNow() và lưu snapshot lịch sử vào DB.
components/RiceNhapNSXTMView.tsx (tabKey: 'nhap_nsx_tm'):
Mở trang ưu tiên đọc allEntries, fileTuoiName, fileKhoName, selectedMonthKey đã lưu trong nhap_nsx_tm DB (tránh ghi đè bởi dữ liệu mẫu nếu DB đã có bản người dùng nạp).
Khi xuất Excel (/api/rice-payroll/nsx-tm-export): gọi await flushNow() và ghi snapshot vào payroll_export_history.
components/RiceXuatNSXTMView.tsx (tabKey: 'xuat_nsx_tm'):
Hưởng đồng bộ master_batches từ DB qua /api/rice-payroll/parse.
Nếu tab có upload thêm bảng tổng hợp riêng qua /api/rice-payroll/xuat-nsx-tm-parse, lưu phần parsedGroups đó vào DB (xuat_nsx_tm_source).
Khi xuất Excel (/api/rice-payroll/xuat-nsx-tm-export): gọi await flushNow() và ghi snapshot vào payroll_export_history.
components/RiceChumLoView.tsx (tabKey: 'chum_lo'):
Hưởng đồng bộ master_batches từ DB + lưu selectedMonthKey qua tab_preferences.
Khi xuất Excel (/api/rice-payroll/chum-lo-export): gọi await flushNow() và ghi snapshot vào payroll_export_history.
components/NhapTrauView.tsx (tabKey: 'husk_draft' + husk_monthly_records):
Gắn usePayrollAutoSave với tabKey: 'husk_draft' lưu các dòng nhập trấu chưa chốt (entries, reportDate, defaultTeam, defaultType, defaultNote, fileName — không lưu raw ArrayBuffer file Excel nặng vì trình duyệt chỉ ghi vào file khi người dùng chọn lại file hoặc lưu phần báo cáo/mẻ).
Khi xuất Excel hoặc lưu CSDL trấu: lưu xong gọi thêm POST /api/rice-payroll/history để lưu lại báo cáo & danh sách mẻ trấu đã xuất vào lịch sử DB.
5. Ngoài Phạm Vi (Out of Scope)
Không thay đổi logic công thức tính tiền, làm tròn 600 kg hay định dạng biểu mẫu Excel của các route *-export (chỉ tái sử dụng nguyên payload của chúng).
Không lưu raw nhị phân .xlsx (ArrayBuffer) vào cột JSONB PostgreSQL (chỉ lưu dữ liệu JSON đã parse batches/entries và export_payload, tránh phình kích thước bảng DB).
Không đụng tới các tab báo cáo Zalo (Báo Cáo Chưa Xay, Báo Cáo Thu Mua Lúa, Báo Cáo Lức Xay, Báo Cáo Hợp Đồng) vốn nằm ở phân hệ báo cáo nhanh, không thuộc phân hệ tính lương.
6. Kế Hoạch Kiểm Thử & Xác Nhận (Verification)
Unit & Store Tests (__tests__/payroll-db-persistence.test.ts):
Kiểm tra savePayrollTabState / getPayrollTabState cho 'master_batches', 'tab_preferences', 'husk_draft' với mock PostgreSQL/Redis + fallback file JSON cục bộ.
Kiểm tra history-store (save, list, getById, delete) và kiểm tra tính bất biến của state_snapshot & export_payload.
Kiểm tra /api/rice-payroll/parse: upload file giả lập lưu vào master_batches, lần gọi { useSample: true } kế tiếp trả source: 'db' đúng dữ liệu vừa upload; truyền { forceSample: true } quay về sample-batches.json.
Kiểm tra usePayrollAutoSave.flushNow() và thứ tự ưu tiên pickNewerState.
Typecheck & Chạy toàn bộ test liên quan:
Chạy node node_modules/typescript/bin/tsc --noEmit -> kỳ vọng thoát mã 0, 0 lỗi type.
Chạy node node_modules/vitest/vitest.mjs run __tests__/payroll-db-persistence.test.ts __tests__/state-store.test.ts (và các test tính lương hiện có) -> kỳ vọng tất cả case pass 100%.
Kiểm tra thực tế trên UI từng tab:
Upload 1 file Excel lúa mới ở Tính Lương Xuất CS1 -> F5 tải lại trang -> mở sang Nhập Sấy CS1, Đội Đường CS2, Xuất NSX TM, Chụm Lò CS1 xác nhận vẫn còn đúng tên file & số liệu mới nạp.
Chỉnh sửa số liệu -> bấm Xuất Excel -> mở modal 📜 Lịch sử đã lưu xác nhận có bản ghi vừa xuất, test bấm Tải lại Excel và Khôi phục vào bảng.

STOP / Điều kiện kiểm tra trước khi code: Khi triển khai cần kiểm tra kết nối biến môi trường DATABASE_URL / DIRECT_URL (PostgreSQL) hoặc fallback local JSON (data/payroll-state/) và giới hạn body JSON của Next.js (~4–4.5 MB trên Vercel cho payload upload master_batches qua /api/rice-payroll/parse).