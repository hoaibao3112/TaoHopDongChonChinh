import crypto from 'crypto';

function getSigningSecret(): string {
  return (
    process.env.SHIP_CHECKIN_SECRET ||
    process.env.AUTH_SECRET ||
    process.env.JWT_SECRET ||
    'chonchinh-ship-checkin-2026-secret'
  );
}

/**
 * Tạo mã xác thực cố định theo từng ID tàu (HMAC-SHA256 rút gọn 16 ký tự).
 * Giúp link của mỗi tàu cố định vĩnh viễn cho tài công lớn tuổi lưu dùng lại,
 * nhưng vẫn chặn việc đoán mò ID tàu.
 */
export function computeShipCheckinToken(vehicleId: string): string {
  return crypto
    .createHmac('sha256', getSigningSecret())
    .update(String(vehicleId || '').trim())
    .digest('hex')
    .slice(0, 16);
}

export function verifyShipCheckinToken(vehicleId: string, token: string): boolean {
  const cleanId = String(vehicleId || '').trim();
  const cleanToken = String(token || '').trim();
  if (!cleanId || !cleanToken) return false;

  const expected = computeShipCheckinToken(cleanId);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(cleanToken, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
