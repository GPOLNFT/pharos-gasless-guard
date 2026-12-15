# Pharos Gasless Guard & Flight Recorder

**In one sentence:** A preflight safety guard and visual receipt inspector that stops Pharos `0x53` gasless transactions from wasting sponsor quotas before broadcast — and proves in plain English who actually paid the gas afterward.

[![CI](https://github.com/GPOLNFT/pharos-gasless-guard/actions/workflows/ci.yml/badge.svg)](https://github.com/GPOLNFT/pharos-gasless-guard/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)

**Live Demo:** https://gpolnft.github.io/pharos-gasless-guard/ · **Track 2 Submission:** Pharos Build Gasless Developer Challenge

---

## 30-Second Overview

- **The Problem:** On Pharos, a gasless `0x53` transaction that reverts inside an app *still* burns the sponsor's quota, an oversized `gasLimit` locks up ~5× more budget than needed, and declined requests quietly charge the user's own wallet.
- **Our Solution:** An SDK (`@pharos-gasless/guard`), CLI (`pharos-guard`), and interactive **Flight Recorder** dashboard that simulate every call pre-broadcast, auto-size gas (+20%), monitor sponsor vault water levels, and explain on-chain fee receipts clearly.
- **Proven Live:** All 5 boundary cases + Account B control verified on Pharos Atlantic Testnet (`7` real tx hashes, `17` unit tests, cross-checked against Starter Kit `v0.20.0`).

---

## Scope & Limitations

- **Target Network & Alignment:** Built for **Pharos Atlantic Testnet `v0.19.0`** (`Chain ID: 688689`, token `PROS`), aligned with **Starter Kit `v0.20.0`** (`ISponsor.PaymentContext` selector `0x1e0cf379`, outcome vocabulary `INCLUDED` / `REJECTED_BEFORE_INCLUSION` / `INCONCLUSIVE_TIMEOUT`, and `policyPreview`).
- **On-Chain Evidence Scope:** All 7 live boundary & control transactions in [`SUBMISSION_PROOF.md`](./SUBMISSION_PROOF.md) were executed against **`ChallengeSponsor` (`0xfa219F1493D5ee63cEbC266327E40F0A299D431B`)** and **`ReferenceApp` (`0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`)**. `FaucetSponsor` and `TargetedSponsor` are continuously monitored read-only via `SponsorRegistry` (`npm run doctor` / `PoolStrip`), without executing separate live transactions against those two sponsors.
- **Keyless vs. Keyed Commands:** Offline unit tests (`npm test`), dry-run simulations (`npm run verify:dry`), secret scanning (`npm run secret-scan`), and live RPC telemetry/receipt inspection (`npm run doctor`, `pharos-guard monitor`, `pharos-guard inspect --tx <hash>`) require **zero private keys**. Only `npm run verify:live` requires `.env` keys to broadcast new transactions.
- **Niche by Design:** Purpose-built for Pharos native `0x53` sponsored transactions and `SponsorRegistry` accounting (not a generic ERC-4337 bundler).

---

## Problem Solved

Pharos native sponsored transactions (`type 0x53`) introduce non-obvious execution and quota rules that trap developers:

1. **Approved `0x53` transactions whose target reverts still spend quota & payer gas:** `ISponsor.willPay(PaymentContext)` (`0x1e0cf379`) commits before the target call, so an application-level revert (`ReferenceApp.run(0)`) keeps `QuotaReserved` and deducts `gasUsed × effectiveGasPrice` from the payer's `SponsorRegistry` balance.
2. **Declined `0x53` transactions still land on-chain (`status = 0x0`) and charge the sender:** Sending unauthorized `value`, spoofed `payerData`, or zero-budget calls wastes sender gas and consumes a nonce.
3. **Upfront `gasLimit × maxFeePerGas` reservation burns excess quota:** Inside `willPay`, `gasUsed` is unknown, so bloated `gasLimit` values permanently deduct excess quota from `remainingBudgetWei` even though end-of-block settlement only charges `gasUsed × effectiveGasPrice`.
4. **Opaque fee attribution & water-level traps:** Proving who paid requires reconciling `receipt.type`, `gasUsed × effectiveGasPrice`, sender balance deltas (`block N-1 -> N`), `ChallengeSponsor.remainingBudgetWei` deltas (`block N-1 -> N`), and decoded `QuotaReserved` logs — **never relying on shared `SponsorRegistry` Vault balance deltas alone**.

---

## Flight Recorder Web Dashboard

| 6-Stage Preflight Guard Lab | Fee Attribution Waterfall (`QuotaReserved` + Deltas) |
| :---: | :---: |
| ![Preflight Guard Lab](./docs/screenshots/01-preflight-guard.png) | ![Fee Attribution Waterfall](./docs/screenshots/02-fee-attribution-waterfall.png) |

| Boundary Suite & Section 7 Report Exporter |
| :---: |
| ![Boundary Suite](./docs/screenshots/03-boundary-suite.png) |

---

## Architecture

```text
pharos-gasless-guard/
├── packages/
│   ├── guard/          # @pharos-gasless/guard SDK (Node + Browser compatible)
│   │   ├── constants.ts      # Verified Atlantic Testnet contracts & 8-field ISponsor ABI (0x1e0cf379)
│   │   ├── tx0x53.ts         # Canonical minimal-RLP type 0x53 signer & sender-recovery decoder
│   │   ├── preflight.ts      # 6-stage PreflightGuard + ChallengeSponsor.checkPayment() preview
│   │   ├── diagnostics.ts    # Maps Pharos node codes (104/159/160/161/TX_DECODE_FAILED) & Decision enums
│   │   ├── poolMonitor.ts    # Live SponsorRegistry lockedBalance, maxGasPrice & water-level monitor
│   │   ├── receiptParser.ts  # Decodes QuotaReserved logs & block N-1->N sender/budget deltas
│   │   ├── boundaryRunner.ts # Dry-run & live A/B/C boundary verification + SUBMISSION_PROOF.md generator
│   │   └── test/*.test.ts    # Unit test suites (tx0x53, preflight, receiptParser, poolMonitor)
│   └── cli/            # pharos-guard CLI (`doctor`, `monitor`, `inspect`, `verify`, `secret-scan`)
├── apps/
│   └── dashboard/      # Pharos Gasless Flight Recorder (React + Vite + Tailwind)
├── docs/
│   ├── CROSS_CHECK.md  # Side-by-side verification against Starter Kit v0.20.0 (`./lab inspect`)
│   └── screenshots/    # Verified UI screenshots
├── reports/            # initial-snapshot.json, boundary-results.json, fee-attribution-report.md, b-control.json
└── SUBMISSION_PROOF.md # Confirmed on-chain Atlantic Testnet proof & reproduction guide
```

### Verified Atlantic Testnet Contracts (`Chain ID: 688689`)

| Contract | Address |
| --- | --- |
| `ChallengeSponsor` (Step 2 A/B/C) | `0xfa219F1493D5ee63cEbC266327E40F0A299D431B` |
| `ReferenceApp` (`run(n>0)` ok, `run(0)` reverts) | `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983` |
| `SponsorRegistry` | `0x6971878d08a820dcd2ac83a879752788ade4f6c5` |
| `FaucetSponsor` (Warmup) | `0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356` |
| `TargetedSponsor` (Allowlisted Apps) | `0x78e4F60a08118F57b63f063bAC296cC38a4adA66` |

---

## Confirmed On-Chain Boundaries & Fee Attribution Provenance

> **How to read this table:**
> - **Two-step verification for negative cases (`1a`, `1b`, `2a`):** `PreflightGuard` first evaluated each request and returned **`BLOCK`** pre-broadcast. Then our verification harness **deliberately bypassed the guard** to broadcast the raw `0x53` transaction on-chain purely to capture Atlantic Testnet proof (`receipt.status=0x0`).
> - **`Outcome: INCLUDED`:** Matches Starter Kit `v0.20.0` terminology meaning *included in a mined block* (as opposed to `REJECTED_BEFORE_INCLUSION`), **not** execution success (`status=0x1`).

All 7 live transactions below were verified via `parseFeeAttribution` (`block N-1 -> N` balance & `remainingBudgetWei` reads + `QuotaReserved` log decoding) and independently cross-checked with Starter Kit `v0.20.0` ([`docs/CROSS_CHECK.md`](./docs/CROSS_CHECK.md)). Full evidence lives in [`SUBMISSION_PROOF.md`](./SUBMISSION_PROOF.md) and [`reports/boundary-results.json`](./reports/boundary-results.json).

| Boundary / Control | Preflight Verdict | On-Chain Outcome (`Status`) | Blocks (`N-1 -> N`) | Settled Fee & Sender Δ | `remainingBudgetWei` (`Before -> After`) | Attribution Provenance | Confirmed Tx |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **1a. Account C `payerData` spoof** *(deliberate bypass)* | `BLOCK` (`PAYER_DATA_SPOOF`, `QUOTA_EXHAUSTED`) | `INCLUDED` (`0x0` declined) | `34260380 -> 34260381` | `0.00002912 PROS` (Sender Δ `-0.00002912`) | **A:** `20000000000000000 -> 20000000000000000` (`0`) | `receipt.type=0x53`, `no_QuotaReserved_log`, `senderDelta` | [0xa6a48a05...](https://atlantic.pharosscan.xyz/tx/0xa6a48a05166fd9d1471f94861adb1a4313ac0ded9b60dfac75968ba77f89a16e) |
| **1b. Account A `value=1 wei` tamper** *(deliberate bypass)* | `BLOCK` (`UNAUTHORIZED_VALUE`) | `INCLUDED` (`0x0` declined) | `34260389 -> 34260390` | `0.00002739 PROS` (Sender Δ `-0.00002739`) | **A:** `20000000000000000 -> 20000000000000000` (`0`) | `receipt.type=0x53`, `no_QuotaReserved_log`, `senderDelta` | [0xbe4166d7...](https://atlantic.pharosscan.xyz/tx/0xbe4166d73d1e5154f896006084470b339b85be6803d6377030def4e47aae4476) |
| **2a. Approved `0x53` `run(0)` revert** *(deliberate bypass)* | `BLOCK` (`REVERT_PRONE_QUOTA_BURN`) | `INCLUDED` (`0x0` reverted) | `34260397 -> 34260398` | `0.00003423 PROS` (Sender Δ `0`) | **A:** `20000000000000000 -> 19000000000000000` (`-0.001 PROS`) | `receipt.type=0x53`, `QuotaReserved(0.001)`, `remainingBudgetWei Δ` | [0x88504ea8...](https://atlantic.pharosscan.xyz/tx/0x88504ea8ae87e846aa103d93a0c2fb8839a80fa935fe9d70c92532a31d1330d6) |
| **2b. Direct `0x02` `willPay` self-paid** | `n/a` (`0x2` control) | `INCLUDED` (`0x1` success) | `34260403 -> 34260404` | `0.00002996 PROS` (Sender Δ `-0.00002996`) | **A:** `19000000000000000 -> 19000000000000000` (`0`) | `receipt.type=0x2`, `no_QuotaReserved_log`, `senderDelta` | [0x51587414...](https://atlantic.pharosscan.xyz/tx/0x51587414588f420037411a356b7d628bc7e077cff10fdc500b47af86bdb51c92) |
| **3a. Gas bloat (`250,000` limit)** *(deliberate bloat)* | `ALLOW` (warns excess reserve) | `INCLUDED` (`0x1` success) | `34569558 -> 34569559` | `0.00003426 PROS` (Sender Δ `0`) | **A:** `19000000000000000 -> 16500000000000000` (`-0.0025 PROS`) | `QuotaReserved(0.0025)` vs `gasUsed*effPrice(0.00003426)` | [0x855623bd...](https://atlantic.pharosscan.xyz/tx/0x855623bdd15adebbf6ae9bdbe5b34d8b3d651052d9050506308fca7cd7e1ff08) |
| **3b. Tight `+20%` Guard (`46,000` limit)** | `ALLOW` | `INCLUDED` (`0x1` success) | `34569565 -> 34569566` | `0.00003426 PROS` (Sender Δ `0`) | **A:** `16500000000000000 -> 16040000000000000` (`-0.00046 PROS`) | **5.43× lower upfront quota burn** (`0.00046` vs `0.0025 PROS`) | [0xdb7fa263...](https://atlantic.pharosscan.xyz/tx/0xdb7fa2638f00df1c5d0c4ec575eec213b242310664383d534b6e7c3a683c9a88) |
| **Control. Account B clean `run(1)`** | `ALLOW` | `INCLUDED` (`0x1` success) | `34260412 -> 34260413` | `0.00003426 PROS` (Sender Δ `0`) | **B:** `10000000000000000 -> 9300000000000000` (`-0.0007 PROS`) | `receipt.type=0x53`, `QuotaReserved(0.0007)`, `senderDelta=0` | [0x5cebbed1...](https://atlantic.pharosscan.xyz/tx/0x5cebbed1fc88b85c54172af3b394bf419a4b0db3be33068c5423f28d739708f4) |

---

## Quickstart & Reproducible Commands

```bash
npm ci
npm run build
npm test
npm run secret-scan
npm run doctor
npm run verify:dry
```

Run live Atlantic Testnet verification (after configuring `.env` from `.env.example`):

```bash
cp .env.example .env
# Add ACCOUNT_A_PRIVATE_KEY, ACCOUNT_B_PRIVATE_KEY, ACCOUNT_C_PRIVATE_KEY (never commit .env!)
npm run verify:live
```

Launch the **Gasless Flight Recorder** dashboard (`http://localhost:4173`):

```bash
npm run dev
```

---

## License & Security

- Licensed under **Apache-2.0** ([`LICENSE`](./LICENSE)).
- Secret hygiene is enforced in [`packages/cli/src/bin.ts`](./packages/cli/src/bin.ts) (`scanForSecrets` / `npm run secret-scan`) and run automatically inside CI and before writing `SUBMISSION_PROOF.md`. `.env` is ignored via `.gitignore`.
