import type { Metadata, Viewport } from 'next';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import Providers from '@/components/Providers';
import './globals.css';

export const metadata: Metadata = {
  title: 'Rigueiro · CRM',
  description: 'Rigueiro Negocios Inmobiliarios — contactos, seguimientos y propiedades',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0d2537',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-AR" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="min-h-screen font-sans text-[13.5px] leading-[1.45]">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
