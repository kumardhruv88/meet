import { SiteFooter, SiteHeader } from './site-chrome';

export interface LegalSection {
  heading: string;
  body: readonly string[];
}

export const LEGAL_UPDATED = '18 December 2026';
export const CONTACT_URL = 'https://github.com/kumardhruv88/meet/issues';

/** Shared layout for the privacy policy and terms. Legal text is English-only. */
export function LegalPage({
  title,
  intro,
  sections,
}: {
  title: string;
  intro: string;
  sections: readonly LegalSection[];
}) {
  return (
    <div className="wa-stage flex min-h-dvh flex-col">
      <SiteHeader />
      <main
        id="main"
        lang="en"
        className="mx-auto w-full max-w-3xl flex-1 px-5 pb-24 pt-10 sm:px-8"
      >
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">
          Last updated {LEGAL_UPDATED}
        </p>
        <h1 className="mt-3 text-4xl font-semibold tracking-[-0.03em] text-fg-1">{title}</h1>
        <p className="mt-4 leading-relaxed text-fg-2">{intro}</p>
        {sections.map((s) => (
          <section key={s.heading} className="mt-10">
            <h2 className="text-xl font-semibold tracking-[-0.02em] text-fg-1">{s.heading}</h2>
            {s.body.map((p) => (
              <p key={p} className="mt-3 leading-relaxed text-fg-2">
                {p}
              </p>
            ))}
          </section>
        ))}
        <p className="mt-12 text-sm text-fg-3">
          Questions or requests:{' '}
          <a
            href={CONTACT_URL}
            className="text-fg-1 underline underline-offset-4 hover:text-accent"
            rel="noreferrer"
          >
            open an issue on GitHub
          </a>
          .
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
