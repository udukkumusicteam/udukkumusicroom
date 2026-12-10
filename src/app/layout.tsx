import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Udukku Music Room · Member preview',
  description: 'A welcoming space to return to your music practice.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
