import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { AuthShell } from '../../../components/auth-shell';
import { SignInPanel } from '../../../components/sign-in-panel';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth');
  return { title: t('title'), robots: { index: false } };
}

export default function SignInPage() {
  return (
    <AuthShell>
      <Suspense>
        <SignInPanel />
      </Suspense>
    </AuthShell>
  );
}
