import type { Metadata } from 'next';
import '@fontsource-variable/hanken-grotesk';
import './globals.css';

export const metadata: Metadata = {
  title: 'Udukku Music Room · Member & Team Portal',
  description: 'A welcoming space to return to your music practice.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
