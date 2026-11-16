/** Read on every use so rotation invalidates both admin and Portal sessions. */
export function signingSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.trim() === 'change-me-in-production' || Buffer.byteLength(secret.trim(), 'utf8') < 32) {
    throw new Error('Máy chủ chưa cấu hình JWT_SECRET hợp lệ (tối thiểu 32 byte).');
  }
  return secret;
}
