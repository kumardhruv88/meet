import type { Metadata } from 'next';
import { AuthShell } from '../../../../components/auth-shell';
import { OAuthHandoff } from '../../../../components/oauth-handoff';

export const metadata: Metadata = { robots: { index: false }, referrer: 'no-referrer' };

export default function OAuthPage() {
  return (
    <AuthShell>
      <OAuthHandoff />
    </AuthShell>
  );
}
