import type { NextConfig } from 'next';

function getUpstashOrigin(): string {
  const raw = process.env.UPSTASH_REDIS_REST_URL?.trim();
  if (!raw) return '';
  try {
    return new URL(raw).origin;
  } catch {
    return '';
  }
}

const isDev = process.env.NODE_ENV !== 'production';
const upstashOrigin = getUpstashOrigin();

const nextConfig: NextConfig = {
  experimental: {
    agentUpgrade: 'security',
  },

  outputFileTracingIncludes: {
    '/api/contracts/export': ['./templates/**/*'],
  },

  // ✅ Bảo mật: HTTP Security Headers
  async headers() {
    const connectSources = [
      "'self'",
      ...(upstashOrigin ? [upstashOrigin] : []),
      'https://generativelanguage.googleapis.com',
    ].join(' ');

    return [
      {
        source: '/(.*)',
        headers: [
          // Chống Clickjacking
          { key: 'X-Frame-Options', value: 'DENY' },
          // Chống MIME sniffing
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // Kiểm soát Referrer
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          // Hạn chế quyền trình duyệt
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          // HSTS (chỉ hiệu lực trên HTTPS/production)
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          // Content Security Policy cơ bản
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob:",
              "font-src 'self'",
              `connect-src ${connectSources}`,
              "frame-ancestors 'none'",
              "form-action 'self'",
              "base-uri 'self'",
            ].join('; '),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
