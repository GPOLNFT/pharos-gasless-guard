# Pharos Gasless Guard & Flight Recorder

**In one sentence:** A preflight safety guard and visual receipt inspector that stops Pharos `0x53` gasless transactions from wasting sponsor quotas before broadcast — and proves in plain English who actually paid the gas afterward.

[![CI](https://github.com/GPOLNFT/pharos-gasless-guard/actions/workflows/ci.yml/badge.svg)](https://github.com/GPOLNFT/pharos-gasless-guard/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)

**Live Demo:** https://gpolnft.github.io/pharos-gasless-guard/ · **Track 2 Submission:** Pharos Build Gasless Developer Challenge

---

## 30-Second Overview

- **The Problem:** On Pharos, a gasless `0x53` transaction that reverts inside an app *still* burns the sponsor's quota, an oversized `gasLimit` locks up ~5× more budget than needed, and declined requests quietly charge the user's own wallet.
- **Our Solution:** An SDK (`@pharos-gasless/guard`), CLI (`pharos-guard`), and interactive **Flight Recorder** dashboard that simulate every call pre-broadcast, auto-size gas (+20%), monitor sponsor vault water levels, and explain on-chain fee receipts clearly.
- **Proven Live:** All **6 boundary/control scenarios** verified on Pharos Atlantic Testnet across **all 3 official sponsors (`ChallengeSponsor`, `FaucetSponsor`, `TargetedSponsor`)** (`9` confirmed tx hashes, `17` unit tests, cross-checked against Starter Kit `v0.20.0`).

---

## Scope & Limitations

- **Target Network & Alignment:** Built for **Pharos Atlantic Testnet `v0.19.0`** (`Chain ID: 688689`, token `PROS`), aligned with **Starter Kit `v0.20.0`** (`ISponsor.PaymentContext` selector `0x1e0cf379`, outcome vocabulary `INCLUDED` / `REJECTED_BEFORE_INCLUSION` / `INCONCLUSIVE_TIMEOUT`, and `policyPreview`).
- **On-Chain Evidence Scope:** All **9 live boundary & control transactions** in [`SUBMISSION_PROOF.md`](./SUBMISSION_PROOF.md) span **all three Pharos Atlantic sponsors**: **`ChallengeSponsor` (`0xfa21...431B`)**, **`FaucetSponsor` (`0x0873...1356`)**, and **`TargetedSponsor` (`0x78e4...dA66`)**, targeting **`ReferenceApp` (`0x8C8b...0983`)** and `FaucetSponsor.currentPeriod()`.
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

All **9 live transactions** below were verified via `parseFeeAttribution` (`block N-1 -> N` balance & `remainingBudgetWei` reads + `CHALLENGE_QUOTA_RESERVED` / `QUOTA_SPONSOR_LOG` / `TARGETED_SPONSOR_LOG` decoding) and independently cross-checked with Starter Kit `v0.20.0` ([`docs/CROSS_CHECK.md`](./docs/CROSS_CHECK.md)). Full evidence lives in [`SUBMISSION_PROOF.md`](./SUBMISSION_PROOF.md) and [`reports/boundary-results.json`](./reports/boundary-results.json).

| Boundary / Control | Preflight Verdict | On-Chain Outcome (`Status`) | Blocks (`N-1 -> N`) | Settled Fee & Sender Δ | `remainingBudgetWei` (`Before -> After`) | Attribution Provenance | Confirmed Tx |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **1a. Account C `payerData` spoof** *(deliberate bypass)* | `BLOCK` (`PAYER_DATA_SPOOF`, `QUOTA_EXHAUSTED`) | `INCLUDED` (`0x0` declined) | `34852102 -> 34852103` | `0.00002912 PROS` (Sender Δ `-0.00002912`) | **A:** `16040000000000000 -> 16040000000000000` (`0`) | `receipt.type=0x53`, `no_sponsor_approval_log`, `senderDelta` | [0x220b09a1...](https://atlantic.pharosscan.xyz/tx/0x220b09a17d124457754aa643b301016e81c371565bb97600246dadcc1cb1bf73) |
| **1b. Account A `value=1 wei` tamper** *(deliberate bypass)* | `BLOCK` (`UNAUTHORIZED_VALUE`) | `INCLUDED` (`0x0` declined) | `34852112 -> 34852113` | `0.00002739 PROS` (Sender Δ `-0.00002739`) | **A:** `16040000000000000 -> 16040000000000000` (`0`) | `receipt.type=0x53`, `no_sponsor_approval_log`, `senderDelta` | [0x319188d4...](https://atlantic.pharosscan.xyz/tx/0x319188d47f4f2cc68843348eed5beea3e9e3cfd010c13eaca3c415f474579aea) |
| **2a. Approved `0x53` `run(0)` revert** *(deliberate bypass)* | `BLOCK` (`REVERT_PRONE_QUOTA_BURN`) | `INCLUDED` (`0x0` reverted) | `34852121 -> 34852122` | `0.00003423 PROS` (Sender Δ `0`) | **A:** `16040000000000000 -> 15040000000000000` (`-0.001 PROS`) | `receipt.type=0x53`, `CHALLENGE_QUOTA_RESERVED(0.001)`, `remainingBudgetWei Δ` | [0x6838e129...](https://atlantic.pharosscan.xyz/tx/0x6838e1294b1b2f00477a92ed5609477ac889a344ba44e55f03ea5d66a9c7a9c1) |
| **2b. Direct `0x02` `willPay` self-paid** | `n/a` (`0x2` control) | `INCLUDED` (`0x1` success) | `34852129 -> 34852130` | `0.00002996 PROS` (Sender Δ `-0.00002996`) | **A:** `15040000000000000 -> 15040000000000000` (`0`) | `receipt.type=0x2`, `no_sponsor_approval_log`, `senderDelta` | [0x51e86101...](https://atlantic.pharosscan.xyz/tx/0x51e86101131da3a187b3ce88f90b1548ee86248c9fb287a080262972619763af) |
| **3a. Gas bloat (`250,000` limit)** *(deliberate bloat)* | `ALLOW` | `INCLUDED` (`0x1` success) | `34852139 -> 34852140` | `0.00003426 PROS` (Sender Δ `0`) | **A:** `15040000000000000 -> 12540000000000000` (`-0.0025 PROS`) | `CHALLENGE_QUOTA_RESERVED(0.0025)` vs `gasUsed*effPrice(0.00003426)` | [0xc0e439ce...](https://atlantic.pharosscan.xyz/tx/0xc0e439ce0d26a4db6b22e5ac47aa45dbb38fea20b42fac43d212a1258d684a70) |
| **3b. Tight `+20%` Guard (`46,000` limit)** | `ALLOW` | `INCLUDED` (`0x1` success) | `34852146 -> 34852147` | `0.00003426 PROS` (Sender Δ `0`) | **A:** `12540000000000000 -> 12080000000000000` (`-0.00046 PROS`) | **5.43× lower upfront quota burn** (`0.00046` vs `0.0025 PROS`) | [0x76caec70...](https://atlantic.pharosscan.xyz/tx/0x76caec70ecd47cb4a546d9ee6e26d6929e35d965c991e6a3415ed4d8102cc00b) |
| **4a. Multi-sponsor (`FaucetSponsor`)** | `ALLOW` | `INCLUDED` (`0x1` success) | `34852153 -> 34852154` | `0.00006052 PROS` (Sender Δ `0`) | n/a (daily allowance) | `receipt.type=0x53`, `QUOTA_SPONSOR_LOG(period=20804)`, `senderDelta=0` | [0xb47b69de...](https://atlantic.pharosscan.xyz/tx/0xb47b69de693b0bbe0e6d6759033e8a08419e52034891a2616d8875d97f931757) |
| **4b. Multi-sponsor (`TargetedSponsor`)** | `ALLOW` | `INCLUDED` (`0x1` success) | `34852161 -> 34852162` | `0.00003657 PROS` (Sender Δ `0`) | n/a (target allowlist) | `receipt.type=0x53`, `TARGETED_SPONSOR_LOG(ReferenceApp)`, `senderDelta=0` | [0x0cdef65e...](https://atlantic.pharosscan.xyz/tx/0x0cdef65e5fff0ab369a7314dd0f169eb0ec56f7f3a91617255d5ed35a8f619fd) |
| **Control. Account B clean `run(1)`** | `ALLOW` | `INCLUDED` (`0x1` success) | `34260412 -> 34260413` | `0.00003426 PROS` (Sender Δ `0`) | **B:** `10000000000000000 -> 9300000000000000` (`-0.0007 PROS`) | `receipt.type=0x53`, `CHALLENGE_QUOTA_RESERVED(0.0007)`, `senderDelta=0` | [0x5cebbed1...](https://atlantic.pharosscan.xyz/tx/0x5cebbed1fc88b85c54172af3b394bf419a4b0db3be33068c5423f28d739708f4) |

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
