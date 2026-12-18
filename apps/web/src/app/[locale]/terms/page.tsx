import type { Metadata } from 'next';
import { LegalPage, type LegalSection } from '../../../components/legal-page';

export const metadata: Metadata = { title: 'Terms of service' };

const SECTIONS: readonly LegalSection[] = [
  {
    heading: 'Using WatchAlong',
    body: [
      'WatchAlong is a free service for watching, talking and playing together. By using it you agree to these terms. You must be at least 13 years old.',
    ],
  },
  {
    heading: 'Content you share',
    body: [
      'Only share content you have the right to watch. Sync Mode has each person play from their own account; screen sharing is meant for small private groups of friends. Do not use WatchAlong to broadcast copyrighted content publicly.',
      'You are responsible for what you post in chat and what you stream with Go Live, including following the rules of Twitch, YouTube or Kick when you multistream.',
    ],
  },
  {
    heading: 'Behaviour',
    body: [
      'No harassment, hate, spam, illegal content or attempts to break or overload the service. Hosts can remove people from their rooms, and we may suspend accounts that break these rules.',
    ],
  },
  {
    heading: 'Your account',
    body: [
      'Keep your sign-in methods secure. You can stop using WatchAlong at any time and ask us to delete your account.',
    ],
  },
  {
    heading: 'No warranty',
    body: [
      'WatchAlong is provided as is. We work to keep it running well but cannot promise it will always be available or free of errors, and we are not liable for losses from using it, to the extent the law allows.',
    ],
  },
  {
    heading: 'Changes',
    body: [
      'We may update these terms. If we do, we will change the date at the top of this page. Continuing to use WatchAlong means you accept the updated terms.',
    ],
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of service"
      intro="The short version: be kind, only share what you are allowed to watch, and use WatchAlong for watching together with people you know."
      sections={SECTIONS}
    />
  );
}
