import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AuthShell } from '../../../../components/auth-shell';
import { PrimaryLink } from '../../../../components/primary-link';

export const metadata: Metadata = { robots: { index: false } };

export default async function AuthErrorPage() {
  const t = await getTranslations('auth');
  return (
    <AuthShell>
      <h1 className="text-2xl font-semibold tracking-[-0.025em]">{t('oauthFailedTitle')}</h1>
      <p className="mt-3 leading-relaxed text-fg-2">{t('oauthFailedBody')}</p>
      <PrimaryLink href="/sign-in" className="mt-8 w-full">
        {t('tryAgain')}
      </PrimaryLink>
    </AuthShell>
  );
}
