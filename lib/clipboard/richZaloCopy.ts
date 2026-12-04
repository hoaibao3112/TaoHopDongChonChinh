/**
 * Helper sao chép văn bản có định dạng màu sắc (Rich Text HTML + Plain Text + PNG Image)
 * để dán trực tiếp vào Zalo PC giữ nguyên màu chữ, in đậm, in nghiêng.
 */

export type ZaloSegmentColor = 'default' | 'dark' | 'red' | 'orange' | 'green' | 'blue' | 'amber' | 'teal' | 'navy' | 'muted';

export interface StyledSegment {
  text: string;
  color?: ZaloSegmentColor;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

export interface StyledLine {
  isBlank?: boolean;
  segments: StyledSegment[];
}

export const ZALO_COLOR_HEX: Record<ZaloSegmentColor, { hex: string; rgb: string }> = {
  default: { hex: '#1e293b', rgb: 'rgb(30, 41, 59)' },
  dark: { hex: '#0f172a', rgb: 'rgb(15, 23, 42)' },
  red: { hex: '#db342e', rgb: 'rgb(219, 52, 46)' },
  orange: { hex: '#ea580c', rgb: 'rgb(234, 88, 12)' },
  green: { hex: '#15a85f', rgb: 'rgb(21, 168, 95)' },
  blue: { hex: '#1d4ed8', rgb: 'rgb(29, 78, 216)' },
  amber: { hex: '#b45309', rgb: 'rgb(180, 83, 9)' },
  teal: { hex: '#0f766e', rgb: 'rgb(15, 118, 110)' },
  navy: { hex: '#1e3a8a', rgb: 'rgb(30, 58, 138)' },
  muted: { hex: '#64748b', rgb: 'rgb(100, 116, 139)' },
};

export function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderSegmentToHtml(seg: StyledSegment, isFirstSegment: boolean): string {
  if (!seg.text) return '';
  let content = escapeHtml(seg.text);
  // Chỉ bảo toàn khoảng trắng thụt lề ở đầu dòng trong HTML để không chặn xuống dòng giữa các từ
  if (isFirstSegment) {
    content = content.replace(/^ +/, (spaces) => '&nbsp;'.repeat(spaces.length));
  }

  if (seg.italic) content = `<i>${content}</i>`;
  if (seg.underline) content = `<u>${content}</u>`;
  if (seg.bold) content = `<b>${content}</b>`;

  const colorKey = seg.color || 'default';
  if (colorKey !== 'default') {
    const palette = ZALO_COLOR_HEX[colorKey];
    const styleParts = [`color: ${palette.rgb}`];
    if (seg.bold) styleParts.push('font-weight: bold');
    if (seg.italic) styleParts.push('font-style: italic');
    if (seg.underline) styleParts.push('text-decoration: underline');
    return `<span style="${styleParts.join('; ')};"><font color="${palette.hex}">${content}</font></span>`;
  }

  return content;
}

export function renderStyledLinesToHtml(lines: StyledLine[]): string {
  const body = lines
    .map((line) => {
      if (line.isBlank || line.segments.length === 0) {
        return '<div><br></div>';
      }
      return `<div>${line.segments.map((seg, idx) => renderSegmentToHtml(seg, idx === 0)).join('')}</div>`;
    })
    .join('');

  return `<div style="font-family: 'Segoe UI', Arial, sans-serif; font-size: 14px; line-height: 1.55; color: rgb(30, 41, 59);">${body}</div>`;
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

/**
 * Vẽ danh sách StyledLine thành ảnh PNG độ nét cao (2x Retina) trên Canvas
 * và ghi vào Clipboard dưới dạng `image/png` để dán vào Zalo PC/Web/Mobile giữ nguyên 100% màu sắc.
 */
export async function copyStyledLinesAsImage(lines: StyledLine[]): Promise<boolean> {
  if (
    typeof document === 'undefined' ||
    typeof navigator === 'undefined' ||
    !navigator.clipboard ||
    typeof navigator.clipboard.write !== 'function' ||
    typeof ClipboardItem === 'undefined'
  ) {
    return false;
  }

  const maxWidth = 820;
  const paddingX = 28;
  const paddingY = 22;
  const contentWidth = maxWidth - paddingX * 2;
  const fontSize = 15;
  const lineHeight = 23;
  const blankHeight = 12;
  const fontFamily = "'Segoe UI', Arial, sans-serif";

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) return false;

  interface WrappedDrawItem {
    text: string;
    x: number;
    y: number;
    color: string;
    font: string;
    underline?: boolean;
    width: number;
  }

  const buildFont = (seg: StyledSegment): string => {
    const style = seg.italic ? 'italic ' : '';
    const weight = seg.bold ? '700 ' : '400 ';
    return `${style}${weight}${fontSize}px ${fontFamily}`;
  };

  // Tokenize theo từ (giữ khoảng trắng) để ngắt dòng mượt mà không vỡ màu
  const drawItems: WrappedDrawItem[] = [];
  let cursorY = paddingY + fontSize;

  for (const line of lines) {
    if (line.isBlank || line.segments.length === 0) {
      cursorY += blankHeight;
      continue;
    }

    let cursorX = paddingX;
    for (const seg of line.segments) {
      const font = buildFont(seg);
      const color = ZALO_COLOR_HEX[seg.color || 'default'].hex;
      mCtx.font = font;

      const tokens = seg.text.split(/(\s+)/).filter((t) => t.length > 0);
      for (const token of tokens) {
        const w = mCtx.measureText(token).width;
        if (cursorX > paddingX && cursorX + w > paddingX + contentWidth && token.trim() !== '') {
          cursorY += lineHeight;
          cursorX = paddingX;
        }
        if (cursorX === paddingX && token.trim() === '') {
          // Không đặt khoảng trắng thừa ở đầu dòng khi tự xuống dòng (trừ dòng gốc vốn thụt lề)
          if (seg === line.segments[0] && line.segments[0].text.startsWith(' ')) {
            drawItems.push({ text: token, x: cursorX, y: cursorY, color, font, underline: seg.underline, width: w });
            cursorX += w;
          }
          continue;
        }
        drawItems.push({
          text: token,
          x: cursorX,
          y: cursorY,
          color,
          font,
          underline: seg.underline,
          width: w,
        });
        cursorX += w;
      }
    }
    cursorY += lineHeight;
  }

  const totalHeight = Math.max(120, cursorY - lineHeight + paddingY + 8);
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = maxWidth * scale;
  canvas.height = totalHeight * scale;

  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.scale(scale, scale);

  // Nền bo góc dịu nhẹ giống bong bóng tin nhắn Zalo
  ctx.fillStyle = '#eef5ff';
  ctx.fillRect(0, 0, maxWidth, totalHeight);

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#d5e3f8';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(8, 8, maxWidth - 16, totalHeight - 16, 14);
  ctx.fill();
  ctx.stroke();

  ctx.textBaseline = 'alphabetic';
  for (const item of drawItems) {
    ctx.font = item.font;
    ctx.fillStyle = item.color;
    ctx.fillText(item.text, item.x, item.y);
    if (item.underline) {
      ctx.strokeStyle = item.color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(item.x, item.y + 3);
      ctx.lineTo(item.x + item.width, item.y + 3);
      ctx.stroke();
    }
  }

  return new Promise<boolean>((resolve) => {
    canvas.toBlob(async (blob) => {
      if (!blob) {
        resolve(false);
        return;
      }
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        resolve(true);
      } catch {
        resolve(false);
      }
    }, 'image/png');
  });
}
