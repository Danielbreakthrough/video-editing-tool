/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ['@napi-rs/canvas', 'ffmpeg-static', 'ffprobe-static', 'msedge-tts'],
  outputFileTracingIncludes: {
    '/api/**/*': [
      './lib/engine/fonts/**/*',
      './node_modules/ffmpeg-static/**/*',
      './node_modules/ffprobe-static/**/*',
      './node_modules/@napi-rs/canvas/**/*',
    ],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ]
  },
}

export default nextConfig
