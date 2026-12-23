import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { Caveat, Geist } from 'next/font/google'
import { Toaster } from '@/components/ui/sonner'
import './globals.css'

const geist = Geist({ subsets: ['latin'], variable: '--font-geist' })
const caveat = Caveat({ subsets: ['latin'], weight: ['500', '700'], variable: '--font-caveat' })

export const metadata: Metadata = {
  title: 'Cartoon Story Studio · create character-led videos',
  description: 'Turn an idea and your character art into narrated cartoon story videos, with editable scene cues, subtitles and downloadable SRT captions.',
  robots: { index: false, follow: false },
}

export const viewport: Viewport = {
  themeColor: '#212b3d',
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${geist.variable} ${caveat.variable} bg-background`}>
      <body className="antialiased">
        {children}
        <Toaster position="bottom-center" />
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
