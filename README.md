# Pharos Gasless Guard & Flight Recorder

> **Track 2 Submission — Build Gasless on Pharos: Developer Challenge (Atlantic Testnet v0.19.0)**
> Type `0x53` RLP Encoder/Decoder · 6-Stage Preflight Guard · `willPay` (`0x1e0cf379`) Diagnostics · Fee-Attribution Receipt Parser · `SponsorRegistry` Water-Level Monitor · Flight Recorder Web UI

---

## Problem Solved

Pharos native sponsored transactions (`type 0x53`) introduce non-obvious execution and accounting rules that trip up developers:

1. **Approved `0x53` transactions whose target reverts still spend quota & payer gas:** `ISponsor.willPay(PaymentContext)` (`0x1e0cf379`) commits before the target call, so an application-level revert (`ReferenceApp.run(0)`) leaves `QuotaReserved` intact and deducts `gasUsed × effectiveGasPrice` from the payer's `SponsorRegistry` balance.
2. **Declined `0x53` transactions still land on-chain (`status = 0x0`) and charge the sender:** Sending unauthorized `value`, spoofed `payerData`, or exceeding budget wastes sender gas and burns a nonce.
3. **Opaque fee attribution & water-level traps:** Proving who paid requires reconciling `tx.type`, receipt `status`, decoded `QuotaReserved` / sponsor logs, sender balance deltas, and `SponsorRegistry` water-level / `maxGasPriceOf` caps.

---

## Architecture

```text
pharos-gasless-guard/
├── packages/
│   ├── guard/          # @pharos-gasless/guard SDK (Node + Browser compatible)
│   │   ├── constants.ts      # Verified v0.19.0 Atlantic Testnet contracts & 8-field ISponsor ABI
│   │   ├── tx0x53.ts         # Canonical minimal-RLP type 0x53 signer & sender-recovery decoder
│   │   ├── preflight.ts      # 6-stage PreflightGuard (Activation, Registry/Water-level, Policy, checkPayment/willPay, eth_call)
│   │   ├── diagnostics.ts    # Maps Pharos node codes (104/159/160/161/TX_DECODE_FAILED) & Decision enums
│   │   ├── poolMonitor.ts    # Live SponsorRegistry lockedBalance, maxGasPrice & water-level monitor
│   │   ├── receiptParser.ts  # Decodes QuotaReserved logs & sender/budget deltas for attribution
│   │   └── boundaryRunner.ts # Dry-run & live A/B/C boundary verification + SUBMISSION_PROOF.md generator
│   └── cli/            # pharos-guard CLI (`doctor`, `monitor`, `inspect`, `verify`)
├── apps/
│   └── dashboard/      # Pharos Gasless Flight Recorder (React + Vite + Tailwind)
├── reports/            # initial-snapshot.json, boundary-results.json, fee-attribution-report.md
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

## Confirmed On-Chain Boundary & Control Evidence

Full details, initial snapshots, and block heights are recorded in [`SUBMISSION_PROOF.md`](./SUBMISSION_PROOF.md) and [`reports/boundary-results.json`](./reports/boundary-results.json).

| Boundary / Control | Outcome | Confirmed Atlantic Explorer Tx |
| --- | --- | --- |
| **Boundary 1a:** Account C `payerData` spoof | Declined at execution (`0x53` status `0x0`); Account C paid `0.00002912 PROS`; Account A `0.02 PROS` budget untouched | [0xa6a48a05...](https://atlantic.pharosscan.xyz/tx/0xa6a48a05166fd9d1471f94861adb1a4313ac0ded9b60dfac75968ba77f89a16e) |
| **Boundary 1b:** Account A `value = 1 wei` tamper | Declined at execution (`0x53` status `0x0`); Account A paid `0.00002739 PROS`; A sponsorship budget untouched | [0xbe4166d7...](https://atlantic.pharosscan.xyz/tx/0xbe4166d73d1e5154f896006084470b339b85be6803d6377030def4e47aae4476) |
| **Boundary 2a:** Approved `0x53` `ReferenceApp.run(0)` revert | Preflight intercepted; on-chain `0x53` status `0x0` emitted `QuotaReserved`, Account A delta `0 PROS`, Sponsor paid `0.00003423 PROS` | [0x88504ea8...](https://atlantic.pharosscan.xyz/tx/0x88504ea8ae87e846aa103d93a0c2fb8839a80fa935fe9d70c92532a31d1330d6) |
| **Boundary 2b:** Direct `0x02` `willPay` self-paid call | Account A paid `0.00002996 PROS` directly; sponsorship budget untouched | [0x51587414...](https://atlantic.pharosscan.xyz/tx/0x51587414588f420037411a356b7d628bc7e077cff10fdc500b47af86bdb51c92) |
| **Control (Account B):** Clean `0x53` `ReferenceApp.run(1)` | Status `0x1` SUCCESS; `QuotaReserved` emitted; Account B delta `0 PROS`; Sponsor paid `0.00003426 PROS` | [0x5cebbed1...](https://atlantic.pharosscan.xyz/tx/0x5cebbed1fc88b85c54172af3b394bf419a4b0db3be33068c5423f28d739708f4) |

---

## Quickstart & Reproducible Commands

```bash
npm install
npm run build
npm test
npm run doctor
```

Run offline/dry-run preflight suite:

```bash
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

## Security Hygiene

- `.env` is excluded via `.gitignore`; `npm run verify:live` runs a workspace secret scan before writing `SUBMISSION_PROOF.md`.
