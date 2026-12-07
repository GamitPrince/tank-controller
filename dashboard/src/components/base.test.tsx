import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Badge from './Badge';
import Button from './Button';
import Card from './Card';
import StatusIndicator from './StatusIndicator';
import TankIllustration from './TankIllustration';
import { stateColor } from '@/theme/colors';
import { renderWithProviders } from '@/test/render';

describe('Card', () => {
  it('renders its children', () => {
    renderWithProviders(<Card>Panel body</Card>);
    expect(screen.getByText('Panel body')).toBeInTheDocument();
  });

  it('gives a titled panel a heading, so the page has an outline', () => {
    renderWithProviders(<Card title="Tank">body</Card>);
    expect(screen.getByRole('heading', { name: 'Tank' })).toBeInTheDocument();
  });

  it('omits the heading row when there is nothing to put in it', () => {
    renderWithProviders(<Card>body</Card>);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('shows an action beside the title', () => {
    renderWithProviders(
      <Card title="Trend" action={<button type="button">1H</button>}>
        body
      </Card>,
    );
    expect(screen.getByRole('button', { name: '1H' })).toBeInTheDocument();
  });
});

describe('Button', () => {
  it('calls back when clicked', async () => {
    const onClick = vi.fn();
    renderWithProviders(<Button onClick={onClick}>Day</Button>);

    await userEvent.click(screen.getByRole('button', { name: 'Day' }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  // A screen reader has to be able to tell which range is showing, not just
  // see a heavier border.
  it('marks the selected choice to assistive technology', () => {
    renderWithProviders(
      <>
        <Button variant="selected">24H</Button>
        <Button>7D</Button>
      </>,
    );
    expect(screen.getByRole('button', { name: '24H' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '7D' })).not.toHaveAttribute('aria-pressed');
  });

  it('does not submit a form it happens to sit in', () => {
    renderWithProviders(<Button>Day</Button>);
    expect(screen.getByRole('button')).toHaveAttribute('type', 'button');
  });
});

describe('Badge', () => {
  it('always shows the word, not only the colour', () => {
    renderWithProviders(<Badge state="fault">Fault</Badge>);
    expect(screen.getByText('Fault')).toBeInTheDocument();
  });

  // Colour is reserved for what is wrong. A green field on a healthy plant is
  // how an operator stops seeing colour at all.
  it('fills only the states that need attention', () => {
    renderWithProviders(
      <>
        <Badge state="good">Normal</Badge>
        <Badge state="warning">Warning</Badge>
        <Badge state="fault">Fault</Badge>
        <Badge state="stale">Stale</Badge>
      </>,
    );

    expect(screen.getByText('Normal')).toHaveAttribute('data-filled', 'false');
    expect(screen.getByText('Stale')).toHaveAttribute('data-filled', 'false');
    expect(screen.getByText('Warning')).toHaveAttribute('data-filled', 'true');
    expect(screen.getByText('Fault')).toHaveAttribute('data-filled', 'true');
  });

  it('takes its colour from the token for the theme on screen', () => {
    renderWithProviders(<Badge state="fault">Fault</Badge>, { theme: 'day' });
    expect(screen.getByText('Fault')).toHaveStyle({
      backgroundColor: stateColor('fault', 'day').color,
    });
  });

  it('follows the theme it is rendered in', () => {
    renderWithProviders(<Badge state="fault">Fault</Badge>, { theme: 'night' });
    expect(screen.getByText('Fault')).toHaveStyle({
      backgroundColor: stateColor('fault', 'night').color,
    });
  });
});

describe('StatusIndicator', () => {
  it('names the state it stands for, so the dot is not the only cue', () => {
    renderWithProviders(<StatusIndicator state="good" label="Normal" />);
    expect(screen.getByRole('img', { name: 'Normal' })).toBeInTheDocument();
  });

  // A dashed edge survives monochrome printing and colour deficiency, which a
  // grey dot on its own does not.
  it('draws a reading that is not current as a dashed outline', () => {
    renderWithProviders(<StatusIndicator state="stale" label="Stale" />);
    const dot = screen.getByRole('img', { name: 'Stale' });
    // jsdom reports "transparent" as rgba(0, 0, 0, 0), so read the property
    // rather than comparing a colour string.
    expect(dot.style.backgroundColor).toBe('transparent');
    expect(dot.style.border).toContain('dashed');
  });

  it('fills a dot whose reading is current', () => {
    renderWithProviders(<StatusIndicator state="good" label="Normal" />);
    const dot = screen.getByRole('img', { name: 'Normal' });
    expect(dot).toHaveStyle({ backgroundColor: stateColor('good', 'day').color });
    expect(dot.style.border).toBe('');
  });

  it('sizes the dot as asked', () => {
    renderWithProviders(
      <>
        <StatusIndicator state="good" label="small" size="sm" />
        <StatusIndicator state="good" label="large" size="lg" />
      </>,
    );
    expect(screen.getByRole('img', { name: 'small' })).toHaveStyle({ width: '8px' });
    expect(screen.getByRole('img', { name: 'large' })).toHaveStyle({ width: '16px' });
  });
});

/** The body the product is drawn in, in the drawing's own coordinates. */
const BODY_HEIGHT = 252;

function productRect(): SVGRectElement | null {
  return document.querySelector('[clip-path="url(#tank-body)"] rect');
}

describe('TankIllustration', () => {
  it('draws the product to the level it is given', () => {
    renderWithProviders(<TankIllustration levelPct={50} levelText="50.0%" />);
    expect(productRect()).toHaveAttribute('height', String(BODY_HEIGHT / 2));
  });

  it('draws no product at all in an empty vessel', () => {
    renderWithProviders(<TankIllustration levelPct={0} levelText="0.0%" />);
    expect(productRect()).toBeNull();
  });

  // An unknown level is drawn empty rather than guessed at, and says so.
  it('says the level is not known rather than drawing one', () => {
    renderWithProviders(<TankIllustration levelPct={null} levelText="—" />);
    expect(screen.getByRole('img', { name: /level not known/ })).toBeInTheDocument();
    expect(productRect()).toBeNull();
  });

  it('keeps the figure off a fill too shallow to print it on', () => {
    renderWithProviders(<TankIllustration levelPct={5} levelText="5.0%" />);
    expect(screen.queryByText('5.0%')).not.toBeInTheDocument();
  });
});
