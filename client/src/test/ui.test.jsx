import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Badge, SeverityBadge, StatusBadge } from '../components/ui/Badge.jsx';
import { Button } from '../components/ui/Button.jsx';
import { StatCard } from '../components/ui/Card.jsx';
import { EmptyState, ErrorState } from '../components/ui/Feedback.jsx';
import { Toggle } from '../components/ui/Form.jsx';
import { Modal } from '../components/ui/Modal.jsx';

describe('badges', () => {
  it('renders status labels in title case', () => {
    render(
      <div>
        <StatusBadge status="online" />
        <SeverityBadge severity="critical" />
        <Badge tone="gold">Warning</Badge>
      </div>
    );
    expect(screen.getByText('Online')).toBeInTheDocument();
    expect(screen.getByText('Critical')).toBeInTheDocument();
    expect(screen.getByText('Warning')).toBeInTheDocument();
  });
});

describe('Button', () => {
  it('calls onClick and exposes a disabled loading state', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { rerender } = render(<Button onClick={onClick}>Start run</Button>);
    await user.click(screen.getByRole('button', { name: 'Start run' }));
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(<Button loading>Start run</Button>);
    expect(screen.getByRole('button', { name: /start run/i })).toBeDisabled();
  });
});

describe('Toggle', () => {
  it('reports the next checked value', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Toggle
        label="Email alerts"
        description="Send critical alerts."
        checked={false}
        onChange={onChange}
      />
    );
    await user.click(screen.getByRole('checkbox', { name: /email alerts/i }));
    expect(onChange).toHaveBeenCalledWith(true);
  });
});

describe('feedback states', () => {
  it('renders an empty state with a call to action', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <EmptyState
        title="No devices yet"
        description="Register your first device."
        action={<Button onClick={onClick}>Add device</Button>}
      />
    );
    expect(screen.getByText('No devices yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add device' }));
    expect(onClick).toHaveBeenCalled();
  });

  it('renders a structured error message', () => {
    render(
      <ErrorState
        error={{ data: { error: { message: 'Database unavailable.' } } }}
        title="Diagnostics failed"
      />
    );
    expect(screen.getByText('Diagnostics failed')).toBeInTheDocument();
    expect(screen.getByText('Database unavailable.')).toBeInTheDocument();
  });
});

describe('StatCard', () => {
  it('renders the label, value and hint', () => {
    render(<StatCard label="Active devices" value={42} suffix="online" hint="Across 4 zones" />);
    expect(screen.getByText('Active devices')).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText('online')).toBeInTheDocument();
    expect(screen.getByText('Across 4 zones')).toBeInTheDocument();
  });
});

describe('Modal', () => {
  it('closes on escape and renders in a portal', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Archive device" description="This can be reversed.">
        <p>Body content</p>
      </Modal>
    );
    expect(screen.getByRole('dialog', { name: 'Archive device' })).toBeInTheDocument();
    expect(screen.getByText('Body content')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
});
