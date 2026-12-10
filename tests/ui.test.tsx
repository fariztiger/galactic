/**
 * End-to-end UI tests.
 *
 * These click the real buttons in a real DOM and wait for real post-quantum
 * signatures to be produced. If the demo path breaks, these fail.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../src/App';

beforeEach(() => {
  globalThis.localStorage.clear();
});

afterEach(cleanup);

async function armFalcon() {
  const button = await screen.findByRole('button', { name: /Arm Falcon-512/i });
  fireEvent.click(button);
  return button;
}

describe('vault', () => {
  it('starts unprotected and arms a slot with a clean verification report', async () => {
    render(<App />);

    expect(screen.getByText(/no post-quantum backup/i)).toBeTruthy();

    await armFalcon();

    await waitFor(() => expect(screen.getByText(/Registration receipt/i)).toBeTruthy(), {
      timeout: 20_000,
    });
    expect(await screen.findByText(/all rules pass/i)).toBeTruthy();
    // checks are revealed progressively, so wait for the substantive ones
    expect(await screen.findByText(/Proof of possession of PQ key/i)).toBeTruthy();
    expect(await screen.findByText(/Signed message matches the fields/i)).toBeTruthy();

    // The wallet card should now report lattice-only coverage.
    expect(screen.getAllByText(/lattice/i).length).toBeGreaterThan(0);
  }, 40_000);

  it('shows the real transaction footprint for Falcon-512', async () => {
    render(<App />);
    await armFalcon();
    await waitFor(() => expect(screen.getByText(/Registration receipt/i)).toBeTruthy(), {
      timeout: 20_000,
    });

    fireEvent.click(screen.getByRole('button', { name: /Wire & size/i }));

    // 1,590 B of instruction data -> needs transaction v1.
    expect(screen.getAllByText(/Needs transaction v1/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/instruction data/i).length).toBeGreaterThan(0);
  }, 40_000);
});

describe('curve-break drill', () => {
  it('rejects classical transfers, then recovers the account with the PQ key', async () => {
    render(<App />);
    await armFalcon();
    await waitFor(() => expect(screen.getByText(/Registration receipt/i)).toBeTruthy(), {
      timeout: 20_000,
    });

    fireEvent.click(screen.getByRole('button', { name: /Curve-break drill/i }));

    // Withdraw the classical scheme from the network's accepted list.
    fireEvent.click(await screen.findByRole('button', { name: /Withdraw Ed25519/i }));

    fireEvent.click(screen.getByRole('button', { name: /Submit 1.25 SOL transfer/i }));
    await waitFor(() =>
      expect(screen.getByText(/Transaction rejected: the network no longer accepts Ed25519/i)).toBeTruthy(),
    );

    fireEvent.click(screen.getByRole('button', { name: /Run recovery/i }));

    await waitFor(() => expect(screen.getByText(/Authority recovered\./i)).toBeTruthy(), {
      timeout: 20_000,
    });
    expect(screen.getAllByText(/emergency/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/New authority seed phrase/i)).toBeTruthy();
  }, 60_000);
});

describe('after a recovery', () => {
  it('lets the consumed scheme be re-armed under the new authority', async () => {
    render(<App />);
    await armFalcon();
    await waitFor(() => expect(screen.getByText(/Registration receipt/i)).toBeTruthy(), {
      timeout: 20_000,
    });

    // Run the drill.
    fireEvent.click(screen.getByRole('button', { name: /Curve-break drill/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Withdraw Ed25519/i }));
    fireEvent.click(screen.getByRole('button', { name: /Run recovery/i }));
    await waitFor(() => expect(screen.getByText(/Authority recovered\./i)).toBeTruthy(), {
      timeout: 20_000,
    });

    // The slot is spent, so the scheme must be re-armable.
    fireEvent.click(screen.getByRole('button', { name: /Re-arm under new authority/i }));
    const rearm = await screen.findByRole('button', { name: /Re-arm Falcon/i });
    fireEvent.click(rearm);

    await waitFor(() => expect(screen.getByText(/Registration receipt/i)).toBeTruthy(), {
      timeout: 20_000,
    });
    // The new slot is live: the drill's act 1 should see 1 active slot again.
    fireEvent.click(screen.getByRole('button', { name: /Curve-break drill/i }));
    await waitFor(() => expect(document.body.textContent).toContain('1 live slot'));
  }, 60_000);
});

describe('readiness', () => {
  it('shows SLH-DSA cannot fit in one transaction', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /^Readiness$/i }));

    expect(
      screen.getByText(/SLH-DSA-128s does not fit in one transaction, even under v1/i),
    ).toBeTruthy();
  });
});
