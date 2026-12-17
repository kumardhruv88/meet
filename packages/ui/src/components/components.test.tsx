import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '../test/axe.js';
import { Avatar, initials } from './Avatar.js';
import { Badge, LiveBadge } from './Badge.js';
import { Button } from './Button.js';
import { Chip } from './Chip.js';
import { IconButton } from './IconButton.js';
import { Input } from './Input.js';
import { ListRow } from './ListRow.js';
import { Panel } from './Panel.js';
import { Skeleton } from './Skeleton.js';
import { Slider } from './Slider.js';
import { Toggle } from './Toggle.js';

const Icon = () => <svg data-testid="icon" />;

describe('Button', () => {
  it('renders a non-submitting button that handles clicks', async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Start party</Button>);
    const button = screen.getByRole('button', { name: 'Start party' });
    expect(button).toHaveAttribute('type', 'button');
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('keeps an explicit submit type', () => {
    render(<Button type="submit">Save</Button>);
    expect(screen.getByRole('button')).toHaveAttribute('type', 'submit');
  });

  it('is busy and not clickable while loading', async () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick} icon={<Icon />}>
        Saving
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Saving' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByTestId('spinner')).toBeInTheDocument();
    expect(screen.queryByTestId('icon')).not.toBeInTheDocument();
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('applies the primary variant styles', () => {
    render(<Button variant="primary">Go</Button>);
    expect(screen.getByRole('button')).toHaveClass('bg-accent-solid', 'text-white');
  });

  it('renders its child element when asChild is set', () => {
    render(
      <Button asChild variant="primary">
        <a href="/home">Home</a>
      </Button>,
    );
    const link = screen.getByRole('link', { name: 'Home' });
    expect(link).toHaveClass('bg-accent-solid');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('lets callers override classes', () => {
    render(<Button className="h-20">Tall</Button>);
    const button = screen.getByRole('button');
    expect(button).toHaveClass('h-20');
    expect(button).not.toHaveClass('h-11');
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<Button variant="primary">Watch together</Button>);
    await expectNoA11yViolations(container);
  });
});

describe('IconButton', () => {
  it('exposes its label and pressed state', async () => {
    function MicButton() {
      const [muted, setMuted] = useState(false);
      return (
        <IconButton
          label="Mute microphone"
          icon={<Icon />}
          pressed={muted}
          onClick={() => {
            setMuted((m) => !m);
          }}
        />
      );
    }
    render(<MicButton />);
    const button = screen.getByRole('button', { name: 'Mute microphone' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
  });

  it('hides the icon from assistive technology', async () => {
    const { container } = render(<IconButton label="Leave" tone="accent" icon={<Icon />} />);
    expect(screen.getByTestId('icon').parentElement).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('button')).toHaveClass('bg-accent-solid');
    await expectNoA11yViolations(container);
  });
});

describe('Badge', () => {
  it.each(['neutral', 'accent', 'success', 'warning', 'info', 'violet'] as const)(
    'renders the %s tone',
    (tone) => {
      render(<Badge tone={tone}>Host</Badge>);
      expect(screen.getByText('Host').className).toMatch(/text-/);
    },
  );

  it('renders a live badge with a timer', async () => {
    const { container } = render(<LiveBadge time="00:32:51" />);
    expect(container).toHaveTextContent('LIVE00:32:51');
    await expectNoA11yViolations(container);
  });

  it('renders a live badge without a timer', () => {
    const { container } = render(<LiveBadge />);
    expect(container).toHaveTextContent(/^LIVE$/);
  });
});

describe('Chip', () => {
  it('toggles selection', async () => {
    const onSelectedChange = vi.fn();
    render(
      <Chip selected={false} onSelectedChange={onSelectedChange}>
        Sci-Fi
      </Chip>,
    );
    const chip = screen.getByRole('button', { name: 'Sci-Fi' });
    expect(chip).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(chip);
    expect(onSelectedChange).toHaveBeenCalledWith(true);
  });

  it('lets onClick cancel the toggle', async () => {
    const onSelectedChange = vi.fn();
    render(
      <Chip
        selected
        onSelectedChange={onSelectedChange}
        onClick={(e) => {
          e.preventDefault();
        }}
      >
        Drama
      </Chip>,
    );
    await userEvent.click(screen.getByRole('button'));
    expect(onSelectedChange).not.toHaveBeenCalled();
  });
});

describe('Toggle', () => {
  it('is a labelled switch that toggles with mouse and keyboard', async () => {
    const onCheckedChange = vi.fn();
    render(
      <Toggle
        label="Pause for buffering"
        description="Everyone waits if someone buffers"
        onCheckedChange={onCheckedChange}
      />,
    );
    const toggle = screen.getByRole('switch', { name: 'Pause for buffering' });
    expect(toggle).toHaveAccessibleDescription('Everyone waits if someone buffers');
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    expect(onCheckedChange).toHaveBeenLastCalledWith(true);
    expect(toggle).toBeChecked();
    await userEvent.keyboard(' ');
    expect(onCheckedChange).toHaveBeenLastCalledWith(false);
  });

  it('can hide its label visually but not from screen readers', async () => {
    const { container } = render(<Toggle label="Twitch" hideLabel defaultChecked />);
    expect(screen.getByRole('switch', { name: 'Twitch' })).toBeChecked();
    await expectNoA11yViolations(container);
  });

  it('respects disabled', async () => {
    const onCheckedChange = vi.fn();
    render(<Toggle label="Locked" disabled onCheckedChange={onCheckedChange} />);
    await userEvent.click(screen.getByRole('switch'));
    expect(onCheckedChange).not.toHaveBeenCalled();
  });
});

describe('Slider', () => {
  it('is a labelled slider operable with the keyboard', async () => {
    const onValueChange = vi.fn();
    render(
      <Slider
        label="Movie volume"
        defaultValue={50}
        step={5}
        onValueChange={onValueChange}
        formatValue={(v) => `${v} percent`}
      />,
    );
    const slider = screen.getByRole('slider', { name: 'Movie volume' });
    expect(slider).toHaveAttribute('aria-valuenow', '50');
    expect(slider).toHaveAttribute('aria-valuetext', '50 percent');
    slider.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(onValueChange).toHaveBeenLastCalledWith(55);
    expect(slider).toHaveAttribute('aria-valuetext', '55 percent');
    await userEvent.keyboard('{End}');
    expect(onValueChange).toHaveBeenLastCalledWith(100);
  });

  it('supports controlled values and dims when muted', async () => {
    const { container } = render(<Slider label="Game audio" value={30} muted />);
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '30');
    expect(container.firstElementChild).toHaveClass('opacity-50');
    await expectNoA11yViolations(container);
  });
});

describe('Input', () => {
  it('connects label, hint and error for assistive technology', async () => {
    const { container } = render(
      <Input label="Room name" hint="Shown to invited friends" error="Name is required" />,
    );
    const input = screen.getByRole('textbox', { name: 'Room name' });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Name is required Shown to invited friends');
    expect(screen.getByRole('alert')).toHaveTextContent('Name is required');
    await expectNoA11yViolations(container);
  });

  it('accepts typing and an explicit id', async () => {
    render(<Input label="Search" hideLabel id="search" leading={<Icon />} placeholder="Titles…" />);
    const input = screen.getByRole('textbox', { name: 'Search' });
    expect(input).toHaveAttribute('id', 'search');
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).not.toHaveAttribute('aria-describedby');
    await userEvent.type(input, 'Dune');
    expect(input).toHaveValue('Dune');
  });
});

describe('Panel', () => {
  it('is a region named by its title', async () => {
    const { container } = render(
      <Panel title="Audio mixer" action={<IconButton label="Add source" icon={<Icon />} />}>
        content
      </Panel>,
    );
    expect(screen.getByRole('region', { name: 'Audio mixer' })).toHaveTextContent('content');
    await expectNoA11yViolations(container);
  });

  it('renders without a header and supports the tinted style', () => {
    const { container } = render(<Panel tinted>bare</Panel>);
    expect(container.querySelector('header')).toBeNull();
    expect(container.firstElementChild).toHaveClass('bg-surface-tint');
  });

  it('renders an action without a title', () => {
    render(<Panel action={<button type="button">More</button>}>x</Panel>);
    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument();
  });
});

describe('ListRow', () => {
  it('shows value and shortcut and reports selection', async () => {
    const onClick = vi.fn();
    const { container } = render(
      <div>
        <ListRow icon={<Icon />} value="1080p" onClick={onClick}>
          Resolution
        </ListRow>
        <ListRow selected shortcut="⌘1" trailing={<Badge tone="accent">Live</Badge>}>
          Game only
        </ListRow>
      </div>,
    );
    const resolution = screen.getByRole('button', { name: /Resolution/ });
    expect(resolution).toHaveTextContent('1080p');
    expect(resolution).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(resolution);
    expect(onClick).toHaveBeenCalledOnce();
    const selected = screen.getByRole('button', { name: /Game only/ });
    expect(selected).toHaveAttribute('aria-pressed', 'true');
    expect(selected.querySelector('kbd')).toHaveTextContent('⌘1');
    await expectNoA11yViolations(container);
  });
});

describe('Avatar', () => {
  it.each([
    ['Priya Sharma', 'PS'],
    ['aarav', 'A'],
    ['  Meera   K  Rao ', 'MR'],
    ['Élodie Durand', 'ÉD'],
    ['', ''],
  ])('initials(%j) = %j', (name, expected) => {
    expect(initials(name)).toBe(expected);
  });

  it('falls back to named initials and marks speaking state', async () => {
    const { container } = render(<Avatar name="Priya Sharma" speaking />);
    expect(screen.getByRole('img', { name: 'Priya Sharma' })).toHaveTextContent('PS');
    expect(container.firstElementChild).toHaveAttribute('data-speaking', 'true');
    await expectNoA11yViolations(container);
  });

  it('is not marked speaking by default', () => {
    const { container } = render(<Avatar name="Rohan" src="https://example.com/a.png" size="lg" />);
    expect(container.firstElementChild).not.toHaveAttribute('data-speaking');
  });
});

describe('Skeleton', () => {
  it('is hidden from assistive technology', () => {
    const { container } = render(<Skeleton className="h-4 w-20" />);
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    expect(container.firstElementChild).toHaveClass('h-4', 'w-20');
  });
});
