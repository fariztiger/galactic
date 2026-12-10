# Support

## Before asking

Run the thing:

```bash
npm install
npm test
npx bobquantum drill falcon-512
```

`drill` prints the canonical message, every rule that ran, the transaction size at each step, and three attacks that must fail. Most questions about how the protocol behaves are answered by its output.

## Where to ask

- **Bug or protocol question** — open an issue with the version, the command, and the output.
- **Security issue** — do not open a public issue; see `SECURITY.md`.
- **"Does scheme X fit?"** — run `bobquantum size X`. The answer is measured, not remembered.

## Scope

In scope: the seven providers, the wire format, the rule engine, the size budgets, the scanner, the simulator, the CLI.

Out of scope: an on-chain program, RPC integration, transaction building, key custody, and audits. BobQuantum is the client and rule half of recovery keys; the network provides the other half in 2027.

## Compatibility promises

- Scheme codes and account layout: permanent.
- `DEFAULT_DOMAIN`: changing it is a breaking change, because signatures only verify under one domain.
- Rule additions: a new required rule is a minor-version change with a changelog entry; the failure labels are stable.
