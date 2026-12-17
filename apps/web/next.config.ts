import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Barrel packages: import only the icons/components a page uses.
  experimental: { optimizePackageImports: ['lucide-react', '@watchalong/ui'] },
};

export default withNextIntl(config);
