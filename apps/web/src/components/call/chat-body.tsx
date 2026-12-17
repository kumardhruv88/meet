'use client';

import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import type { ChatNode } from '../../lib/chat-format';

/** Renders parsed chat text as React elements: never as HTML. */
export function ChatBody({
  nodes,
  myUsername,
  onTime,
}: {
  nodes: ChatNode[];
  myUsername?: string | undefined;
  onTime?: ((seconds: number) => void) | undefined;
}) {
  return <>{nodes.map((node, i) => renderNode(node, i, myUsername, onTime))}</>;
}

function renderNode(
  node: ChatNode,
  key: number,
  myUsername: string | undefined,
  onTime: ((seconds: number) => void) | undefined,
): ReactNode {
  const children = (nodes: ChatNode[]) => nodes.map((n, i) => renderNode(n, i, myUsername, onTime));
  switch (node.type) {
    case 'text':
      return node.text;
    case 'break':
      return <br key={key} />;
    case 'code':
      return (
        <code key={key} className="rounded bg-white/10 px-1 py-px font-mono text-[0.9em]">
          {node.text}
        </code>
      );
    case 'bold':
      return (
        <strong key={key} className="font-semibold">
          {children(node.children)}
        </strong>
      );
    case 'italic':
      return <em key={key}>{children(node.children)}</em>;
    case 'spoiler':
      return (
        <Spoiler key={key} hidden={plainText(node.children)}>
          {children(node.children)}
        </Spoiler>
      );
    case 'link':
      return (
        <a
          key={key}
          href={node.href}
          target="_blank"
          rel="noopener noreferrer nofollow ugc"
          className="break-all text-accent underline underline-offset-2 hover:text-white"
        >
          {node.text}
        </a>
      );
    case 'mention':
      return (
        <span
          key={key}
          className={
            node.username === myUsername
              ? 'rounded bg-accent/25 px-0.5 font-medium text-white'
              : 'font-medium text-accent'
          }
        >
          @{node.username}
        </span>
      );
    case 'time':
      return onTime === undefined ? (
        <span key={key} className="font-medium tabular-nums text-accent">
          {node.text}
        </span>
      ) : (
        <button
          key={key}
          type="button"
          onClick={() => {
            onTime(node.seconds);
          }}
          className="font-medium tabular-nums text-accent underline underline-offset-2 hover:text-white"
        >
          {node.text}
        </button>
      );
  }
}

function plainText(nodes: ChatNode[]): string {
  return nodes
    .map((n) => {
      switch (n.type) {
        case 'text':
        case 'code':
        case 'link':
        case 'time':
          return n.text;
        case 'mention':
          return `@${n.username}`;
        case 'break':
          return ' ';
        default:
          return plainText(n.children);
      }
    })
    .join('');
}

/**
 * Blurred until the reader chooses to see it (docs/09 §2). While hidden it shows
 * only plain text, so no link inside can be clicked by accident.
 */
export function Spoiler({ hidden, children }: { hidden: string; children: ReactNode }) {
  const t = useTranslations('call');
  const [shown, setShown] = useState(false);
  if (shown) return <span className="rounded bg-white/[0.06] px-0.5">{children}</span>;
  return (
    <button
      type="button"
      aria-label={t('chat_spoilerHidden')}
      onClick={() => {
        setShown(true);
      }}
      className="rounded bg-white/15 px-0.5 align-baseline text-transparent [filter:blur(4px)] hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-accent"
    >
      <span aria-hidden>{hidden}</span>
    </button>
  );
}
