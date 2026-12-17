import type { Metadata } from 'next';
import { AuthShell } from '../../../../components/auth-shell';
import { MagicLinkVerify } from '../../../../components/magic-link-verify';

export const metadata: Metadata = { robots: { index: false }, referrer: 'no-referrer' };

export default function MagicLinkPage() {
  return (
    <AuthShell>
      <MagicLinkVerify />
    </AuthShell>
  );
}
