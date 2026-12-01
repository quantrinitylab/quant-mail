import type { Metadata, Viewport } from 'next';
import './globals.css';
import '../styles/mail.css';
import '../styles/thread.css';
import '../styles/compose.css';
import '../styles/settings.css';

export const metadata: Metadata = {
  title: 'QuantMail - Sovereign Email',
  description:
    'QuantMail sovereign webmail: multi-account inbox, smart classification, phishing audit, and an integrated transactional email developer platform.',
  applicationName: 'QuantMail',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: '#000000',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
