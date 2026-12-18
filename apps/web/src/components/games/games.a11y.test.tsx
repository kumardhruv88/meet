import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '../../test/axe';
import { ClashCardView, PlayingCard } from './cards';
import { Die } from './ludo-board';

describe('game pieces are accessible', () => {
  it('names face-up cards, hides card backs and exposes pressed state', async () => {
    const { container } = render(
      <div>
        <PlayingCard id={0} />
        <PlayingCard id={null} />
        <PlayingCard id={12} selected onClick={() => undefined} />
        <ClashCardView card={{ colour: 'red', kind: 'draw2' } as never} />
        <ClashCardView
          card={{ colour: null, kind: 'wild' } as never}
          playable
          onClick={() => undefined}
        />
        <Die value={5} />
        <Die value={null} />
      </div>,
    );
    expect(screen.getByRole('button', { pressed: true })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '5' })).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
