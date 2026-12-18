import type { Metadata } from 'next';
import { LegalPage, type LegalSection } from '../../../components/legal-page';

export const metadata: Metadata = { title: 'Privacy policy' };

const SECTIONS: readonly LegalSection[] = [
  {
    heading: 'What we collect',
    body: [
      'Account details: your display name, username and avatar. If you sign in with Google or GitHub we receive your name, email address and profile picture from them, and nothing else. If you sign in with an email link we store your email address. Guest accounts store only the display name you choose.',
      'What you create: rooms you host or join, chat messages, reactions, polls, watchlists, watch parties and RSVPs, and game moves.',
      'Technical data: sign-in sessions (refresh tokens are stored hashed), a one-way hash of your IP address for abuse prevention, and anonymous call-quality measurements such as freezes and audio dropouts.',
      'If you use Go Live multistreaming, the stream keys you enter are encrypted before they are stored.',
    ],
  },
  {
    heading: 'What we do not collect',
    body: [
      'We do not record your video calls. Audio and video travel through our media provider (LiveKit) to the other people in the room and are not stored. Rooms marked end-to-end encrypted use a key that stays in the room link and never reaches our servers.',
      'We never see your Netflix, Prime, Disney+ or other streaming passwords. Sync Mode only shares play, pause and seek.',
      'We do not sell your data or use it for advertising.',
    ],
  },
  {
    heading: 'How we use it',
    body: [
      'To run the service: sign you in, show your rooms and lists, deliver chat, sync playback, send sign-in emails and the reminders you ask for, recommend titles, and keep rooms safe from abuse.',
    ],
  },
  {
    heading: 'Who processes it',
    body: [
      'We use these providers to host the service: Vercel (website), Render (API servers and cache), Neon (database), Cloudflare R2 (uploaded files and backups), LiveKit (video calls and streaming), and an email provider for sign-in links. Movie information comes from TMDB and OMDb; we do not send them your personal data.',
    ],
  },
  {
    heading: 'How long we keep it',
    body: [
      'We keep your account data while your account exists. Database backups are kept for 30 days. Expired sessions and sign-in links stop working automatically.',
    ],
  },
  {
    heading: 'Your choices',
    body: [
      'You can edit your profile at any time. To get a copy of your data or delete your account, contact us using the link below and we will act on it within 30 days.',
      'Cookies: we use one essential cookie that keeps you signed in. We do not use advertising or tracking cookies.',
    ],
  },
  {
    heading: 'Children',
    body: ['WatchAlong is not meant for children under 13.'],
  },
  {
    heading: 'Changes',
    body: ['If this policy changes, we will update the date at the top of this page.'],
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy policy"
      intro="WatchAlong lets friends watch, talk and play together. This page explains what data that needs, and what we do with it."
      sections={SECTIONS}
    />
  );
}
