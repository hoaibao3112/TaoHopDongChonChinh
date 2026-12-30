/**
 * Nén ảnh trên trình duyệt trước khi gửi lên API để:
 * 1. Giảm kích thước ảnh từ 5-12MB xuống còn ~200-350KB.
 * 2. Tốc độ upload và AI Gemini đọc siêu nhanh (chỉ 1-2 giây thay vì 15-20 giây).
 * 3. Tránh hoàn toàn lỗi 504 Gateway Timeout trên Vercel.
 */
export async function compressImageForOcr(file: File, maxDimension: number = 1600): Promise<Blob> {
  if (typeof window === 'undefined' || !file.type.startsWith('image/')) {
    return file;
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(file);
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (blob && blob.size < file.size) {
              resolve(blob);
            } else {
              resolve(file);
            }
          },
          'image/jpeg',
          0.85
        );
      };
      img.onerror = () => resolve(file);
      img.src = e.target?.result as string;
    };
    reader.onerror = () => resolve(file);
    reader.readAsDataURL(file);
  });
}

export function filterImageFiles(files: FileList | File[] | null | undefined): File[] {
  if (!files) return [];
  return Array.from(files).filter(
    (f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic)$/i.test(f.name)
  );
}

/**
 * Trích xuất ảnh khi người dùng Copy từ Zalo / Snipping Tool (items) hoặc Copy file ảnh từ Explorer (files).
 */
export function extractImageFilesFromClipboard(clipboardData: DataTransfer | null): File[] {
  if (!clipboardData) return [];
  const results: File[] = [];

  if (clipboardData.items) {
    for (let i = 0; i < clipboardData.items.length; i++) {
      const item = clipboardData.items[i];
      if (item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (blob) {
          results.push(
            new File([blob], blob.name || `dan-anh-${Date.now()}-${i}.png`, {
              type: blob.type || 'image/png',
            })
          );
        }
      }
    }
  }

  if (results.length === 0 && clipboardData.files) {
    return filterImageFiles(clipboardData.files);
  }

  return results;
}

