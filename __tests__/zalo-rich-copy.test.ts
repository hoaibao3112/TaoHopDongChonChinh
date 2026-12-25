import { describe, it, expect, vi, afterEach } from 'vitest';
import { escapeHtml, copyRichZaloToClipboard } from '../lib/clipboard/richZaloCopy';
import {
  formatUngroundZaloHtml,
  formatDailyIntakeZaloHtml,
  formatLucXayZaloHtml,
  formatNhapTrauZaloHtml,
  formatDangTaiZaloHtml,
} from '../lib/clipboard/zaloReportHtml';

describe('Zalo Rich Text HTML Formatters & Clipboard Helper', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('escapeHtml thoát ký tự HTML đặc biệt an toàn', () => {
    expect(escapeHtml('<script>alert("x")</script> & \'test\'')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;test&#39;'
    );
  });

  it('formatUngroundZaloHtml tô đúng màu xanh lá, đỏ, đậm, nghiêng giống mẫu Zalo', () => {
    const sampleText = [
      'Dạ, e gửi Báo cáo Lượng Lúa khô CHƯA XAY đến ngày 03/12/2026',
      'Tổng lượng: 1.954 tấn (ước tính theo đầu lúa khô). 🌾 🌾 🌾',
      'Trong đó:',
      '- Lúa NẾP: 277 tấn',
      '- Lúa OM18: 1.301 tấn',
      'Ghi chú: Số lượng trên là bao gồm lúa khô đang nằm tài và lúa tươi đang nhập sấy, chờ sấy',
    ].join('\n');

    const html = formatUngroundZaloHtml(sampleText);

    expect(html).toContain('color: rgb(21, 168, 95); font-weight: bold;');
    expect(html).toContain('<font color="#15a85f"><b>Báo cáo Lượng Lúa khô</b></font>');
    expect(html).toContain('color: rgb(219, 52, 46);');
    expect(html).toContain('<font color="#db342e">CHƯA XAY</font>');
    expect(html).toContain('<font color="#db342e">03/12/2026</font>');
    expect(html).toContain('<font color="#db342e">1.954 tấn (ước tính theo đầu lúa khô).</font>');
    expect(html).toContain('color: rgb(219, 52, 46); font-weight: bold; font-style: italic;');
    expect(html).toContain('Ghi chú: Số lượng trên');
  });

  it('formatDailyIntakeZaloHtml tô màu báo cáo thu mua nhập ngày chuẩn mẫu (đỏ tiêu đề, xanh gạch chân tổng lượng, xanh các mục tổng, nghiêng cơ sở sấy, đỏ đậm nghiêng ghi chú)', () => {
    const withPending = [
      '🌾 🌾 Dạ, e gửi Báo cáo Lúa tươi và Lúa khô nhập ngày 03/12/2026:',
      'Tổng lượng: 566.150 kg',
      '- Nhận theo hợp đồng: 425.820 kg',
      '- Nhận ngoài hợp đồng: 140.330 kg',
      '',
      '* Tổng lượng lúa tươi: 175.681 kg',
      '- Lúa tươi OM18: 35.351 kg',
      ' + Nhập sấy CS1: 175.681 kg',
      '',
      '* Tổng lượng Lúa khô OM18: 390.469 kg',
      '',
      '* Ghi chú:',
      'Từ ngày 29/11/2026 - 03/12/2026: còn tổng cộng 11 phương tiện lúa khô chưa về, chờ thanh toán',
    ].join('\n');

    const htmlPending = formatDailyIntakeZaloHtml(withPending);
    expect(htmlPending).toContain('🌾 🌾 <span style="color: rgb(219, 52, 46); font-weight: bold;"><font color="#db342e"><b>Dạ, e gửi Báo cáo Lúa tươi và Lúa khô nhập ngày 03/12/2026:</b></font></span>');
    expect(htmlPending).toContain('text-decoration: underline;');
    expect(htmlPending).toContain('<b><u>Tổng lượng: 566.150 kg</u></b>');
    expect(htmlPending).toContain('<font color="#15a85f"><b>* Tổng lượng lúa tươi: 175.681 kg</b></font>');
    expect(htmlPending).toContain('&nbsp;<i>+ Nhập sấy CS1: 175.681 kg</i>');
    expect(htmlPending).toContain('<font color="#15a85f"><b>* Tổng lượng Lúa khô OM18: 390.469 kg</b></font>');
    expect(htmlPending).toContain('<div><br></div>');
    expect(htmlPending).toContain('color: rgb(219, 52, 46); font-weight: bold; font-style: italic;');
  });

  it('formatLucXayZaloHtml tô màu máy, ngày, gạo sầy, trấu và bình quân', () => {
    const lucText = [
      'Thứ 2- Ngày 09/11/2026',
      '* LỨC 1: Ca: KHÔI',
      '- Lúa khô OM18 xay trong ca: 100.000 kg (Bồn: 60.000 kg | Ghe: 40.000 kg)',
      '- Số lượng gạo sầy trong ca: 68.000 kg',
      '- Bình quân: 18.182 kg/h',
      '- Số lượng trấu thu hồi: 20.000 kg',
    ].join('\n');

    const html = formatLucXayZaloHtml(lucText);
    expect(html).toContain('>09/11/2026<');
    expect(html).toContain('>* LỨC 1:<');
    expect(html).toContain('>KHÔI<');
    expect(html).toContain('>100.000 kg<');
    expect(html).toContain('>68.000 kg<');
    expect(html).toContain('>18.182 kg/h<');
    expect(html).toContain('>20.000 kg<');
  });

  it('formatNhapTrauZaloHtml tô màu tiêu đề, tổng lượng, xe/ghe và hạn hợp đồng', () => {
    const trauText = [
      'Dạ em gửi báo cáo xuất trấu ngày 22/12/2026',
      'Tổng lượng: 118.673 kg',
      'Xuất HĐ: 97.190 kg',
      'Xuất Cơ sở: 21.483 kg',
      'Xuất Ngoài HĐ: Không xuất',
      '1_Xuất xe: 97.190 kg (14 xe)',
      '    + XNK: 75.800 kg (11 xe)',
      '* Trong đó:',
      'Dạ em gửi báo cáo hợp đồng & xuất trấu:',
      '* Xe Cty:',
      '1_Chị Bé Bảy: 416.779 (kg) x 1.700đ =>(ngày hết HĐ 15/10/2026)',
    ].join('\n');

    const html = formatNhapTrauZaloHtml(trauText);
    expect(html).toContain('<span style="color: rgb(219, 52, 46); font-weight: bold;"><font color="#db342e"><b>Dạ em gửi báo cáo xuất trấu ngày 22/12/2026</b></font></span>');
    expect(html).toContain('<font color="#db342e"><b>Tổng lượng:</b></font></span> <span style="color: rgb(21, 168, 95); font-weight: bold;"><font color="#15a85f"><b>118.673 kg</b></font>');
    expect(html).toContain('<font color="#db342e"><b>Xuất Ngoài HĐ:</b></font></span> <span style="color: rgb(21, 168, 95); font-weight: bold;"><font color="#15a85f"><b>Không xuất</b></font>');
    expect(html).toContain('<font color="#0f172a"><b>1_Xuất xe: 97.190 kg (14 xe)</b></font>');
    expect(html).toContain('&nbsp;&nbsp;&nbsp;&nbsp;+ XNK: 75.800 kg (11 xe)');
    expect(html).toContain('<span style="color: rgb(15, 23, 42); font-weight: bold; font-style: italic; text-decoration: underline;"><font color="#0f172a"><b><u><i>* Trong đó:</i></u></b></font></span>');
    expect(html).toContain('>* Xe Cty:<');
    expect(html).toContain('=&gt;(ngày hết HĐ 15/10/2026)');
  });

  it('formatDangTaiZaloHtml tô màu trạng thái đã cân, chờ cân và loại lúa', () => {
    const dtText = [
      '🚛 BÁO CÁO ĐĂNG TÀI & NHẬP LÚA (CA TRƯA 11H30) - NGÀY 20/11/2026',
      '🏢 Đơn vị: CÔNG TY XNK CHƠN CHÍNH',
      '----------------------------------',
      '• Tổng xe đăng ký: 5 xe (~150,0 tấn ước tính của tài xế)',
      '• Đã cân hoàn tất: 3 xe (Thực cân: 90,0 tấn)',
      '• Đang chờ cân: 2 xe (66C-11111, 66C-22222)',
      '🌾 CHI TIẾT THEO LOẠI LÚA:',
      '  - Lúa OM18: 5 xe (150,0 tấn)',
    ].join('\n');

    const html = formatDangTaiZaloHtml(dtText);
    expect(html).toContain('>NGÀY 20/11/2026<');
    expect(html).toContain('>🏢 Đơn vị: CÔNG TY XNK CHƠN CHÍNH<');
    expect(html).toContain('>3 xe (Thực cân: 90,0 tấn)<');
    expect(html).toContain('>2 xe (66C-11111, 66C-22222)<');
    expect(html).toContain('>🌾 CHI TIẾT THEO LOẠI LÚA:<');
  });

  it('copyRichZaloToClipboard ghi cả text/html và text/plain khi ClipboardItem khả dụng', async () => {
    const writeMock = vi.fn().mockResolvedValue(undefined);
    class MockClipboardItem {
      data: Record<string, Blob>;
      constructor(data: Record<string, Blob>) {
        this.data = data;
      }
    }

    vi.stubGlobal('ClipboardItem', MockClipboardItem);
    vi.stubGlobal('navigator', {
      clipboard: {
        write: writeMock,
        writeText: vi.fn(),
      },
    });

    const ok = await copyRichZaloToClipboard('<div><b>Test</b></div>', 'Test');
    expect(ok).toBe(true);
    expect(writeMock).toHaveBeenCalledTimes(1);
    const passedItems = writeMock.mock.calls[0][0] as MockClipboardItem[];
    expect(passedItems[0].data['text/html']).toBeDefined();
    expect(passedItems[0].data['text/plain']).toBeDefined();
  });

  it('copyRichZaloToClipboard fallback sang writeText khi ClipboardItem ném lỗi', async () => {
    const writeMock = vi.fn().mockRejectedValue(new Error('NotAllowed'));
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    class MockClipboardItem {
      data: Record<string, Blob>;
      constructor(data: Record<string, Blob>) {
        this.data = data;
      }
    }

    vi.stubGlobal('ClipboardItem', MockClipboardItem);
    vi.stubGlobal('navigator', {
      clipboard: {
        write: writeMock,
        writeText: writeTextMock,
      },
    });

    const ok = await copyRichZaloToClipboard('<div><b>Test</b></div>', 'Test');
    expect(ok).toBe(true);
    expect(writeTextMock).toHaveBeenCalledWith('Test');
  });
});
