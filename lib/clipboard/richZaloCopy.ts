/**
 * Helper sao chép văn bản có định dạng màu sắc (Rich Text HTML + Plain Text)
 * để dán trực tiếp vào Zalo PC giữ nguyên màu chữ, in đậm, in nghiêng.
 */

export function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Sao chép đồng thời cả `text/html` và `text/plain` vào Clipboard.
 * - Khi dán vào Zalo PC (Ctrl + V hoặc Chuột phải -> Dán giữ định dạng): giữ nguyên màu, đậm, nghiêng.
 * - Khi dán vào nơi chỉ nhận chữ thuần (Zalo Mobile, Notepad): tự động lấy bản `text/plain` sạch sẽ.
 */
export async function copyRichZaloToClipboard(
  html: string,
  plainText: string
): Promise<boolean> {
  // 1. Ưu tiên Clipboard API chuẩn hỗ trợ cả text/html & text/plain
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.write === 'function' &&
    typeof ClipboardItem !== 'undefined'
  ) {
    try {
      const item = new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plainText], { type: 'text/plain' }),
      });
      await navigator.clipboard.write([item]);
      return true;
    } catch {
      // Thử phương án fallback bằng contenteditable selection bên dưới
    }
  }

  // 2. Fallback qua contenteditable DOM selection (vẫn giữ text/html trên nhiều trình duyệt)
  if (typeof document !== 'undefined') {
    const container = document.createElement('div');
    container.setAttribute('contenteditable', 'true');
    container.style.position = 'fixed';
    container.style.left = '-99999px';
    container.style.top = '0';
    container.style.opacity = '0';
    container.innerHTML = html;
    document.body.appendChild(container);

    try {
      const selection = window.getSelection();
      if (selection) {
        selection.removeAllRanges();
        const range = document.createRange();
        range.selectNodeContents(container);
        selection.addRange(range);
        const ok = document.execCommand('copy');
        selection.removeAllRanges();
        if (ok) {
          document.body.removeChild(container);
          return true;
        }
      }
    } catch {
      // Tiếp tục thử plain text fallback
    } finally {
      if (container.parentNode) {
        container.parentNode.removeChild(container);
      }
    }
  }

  // 3. Fallback cuối cùng: copy text thuần
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(plainText);
      return true;
    } catch {
      // ignore
    }
  }

  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = plainText;
      textarea.style.position = 'fixed';
      textarea.style.left = '-99999px';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }

  return false;
}
