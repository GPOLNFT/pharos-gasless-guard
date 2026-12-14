# SUBMISSION PROOF — Pharos Gasless Guard & Flight Recorder (Track 2)

- **Generated:** 2026-12-14T21:19:25.854Z
- **Network:** Pharos Atlantic Testnet v0.19.0 (Starter Kit v0.20.0 aligned) (Chain ID `688689`)
- **Mode:** `live`
- **Overall Verification:** **ALL PASSED**
- **Outcome Legend:** `INCLUDED` indicates on-chain block inclusion (matching Starter Kit v0.20.0), not execution success; negative boundary cases deliberately bypass `PreflightGuard` client-side after recording its `BLOCK` verdict to produce on-chain `status=0x0` proof.
- **Attribution Rule:** Derived per transaction from `receipt.type`, `gasUsed * effectiveGasPrice`, sender balance delta (`block N-1 -> N`), `ChallengeSponsor.remainingBudgetWei` delta (`block N-1 -> N`), and decoded `QuotaReserved` logs (independent of shared Vault balance noise).
- **Explorer:** https://atlantic.pharosscan.xyz

## 1. Initial Pool & Account Snapshots (Block `34654744`)

| Pool | Address | Locked Balance | Max Gas Cap | Water Level | State |
| --- | --- | --- | --- | --- | --- |
| ChallengeSponsor (Step 2 A/B/C) | `0xfa219F1493D5ee63cEbC266327E40F0A299D431B` | 409.99171 PROS | 20 gwei | ABOVE | ACTIVE |
| FaucetSponsor (Warmup) | `0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356` | 999.950001 PROS | 20 gwei | ABOVE | ACTIVE |
| TargetedSponsor (Allowlisted Apps) | `0x78e4F60a08118F57b63f063bAC296cC38a4adA66` | 999.997398 PROS | 20 gwei | ABOVE | ACTIVE |

| Account | Address | Native Balance | ChallengeSponsor Budget |
| --- | --- | --- | --- |
| Account A (Experiments) | `0x761902Ff435612955C3fE6e32539C286495f612b` | 0.019921 PROS | 0.01604 PROS |
| Account B (Control) | `0xB16F792FAA12985f783d91964905D5670D9A891b` | 0.019979 PROS | 0.0093 PROS |
| Account C (Zero Quota) | `0x5282B5938652cFdFBcD2fbfB16696e2055485CB9` | 0.019949 PROS | 0 PROS |

## 2. Boundary & Control Verification Results

| Case ID | Category | Outcome | Result | Evidence | Summary |
| --- | --- | --- | --- | --- | --- |
| `case-a-spoof` | CASE_A_ISOLATION | `INCLUDED` | **PASS** | [0xa6a48a05...](https://atlantic.pharosscan.xyz/tx/0xa6a48a05166fd9d1471f94861adb1a4313ac0ded9b60dfac75968ba77f89a16e) | PreflightGuard returned BLOCK [PAYER_DATA_SPOOF, QUOTA_EXHAUSTED, REVERT_PRONE_QUOTA_BURN] pre-broadcast; then deliberately broadcast raw 0x53 as proof -> included (status=0x0) & declined on-chain at blk 34260381; Account C delta -0.00002912 PROS; Account A remainingBudgetWei 20000000000000000 -> 20000000000000000 (untouched). |
| `case-a-value-tamper` | CASE_A_ISOLATION | `INCLUDED` | **PASS** | [0xbe4166d7...](https://atlantic.pharosscan.xyz/tx/0xbe4166d73d1e5154f896006084470b339b85be6803d6377030def4e47aae4476) | PreflightGuard returned BLOCK [UNAUTHORIZED_VALUE, REVERT_PRONE_QUOTA_BURN] pre-broadcast; then deliberately broadcast raw 0x53 as proof -> included (status=0x0) & declined on-chain at blk 34260390; Account A paid 0.00002739 PROS; remainingBudgetWei 20000000000000000 -> 20000000000000000 (delta 0). |
| `case-b-fee-attribution` | CASE_B_ATTRIBUTION | `INCLUDED` | **PASS** | [0x88504ea8...](https://atlantic.pharosscan.xyz/tx/0x88504ea8ae87e846aa103d93a0c2fb8839a80fa935fe9d70c92532a31d1330d6) | PreflightGuard returned BLOCK (REVERT_PRONE_QUOTA_BURN: Target Call Will Revert — Sponsor Quota Burn Prevented) pre-broadcast; then deliberately bypassed guard to prove Pharos revert behavior -> included (status=0x0) at blk 34260397->34260398, emitted QuotaReserved, sender delta 0 PROS, remainingBudgetWei 20000000000000000 -> 19000000000000000 (-1000000000000000); direct 0x02 billed 0.00002996 PROS to Account A with budget delta 0. |
| `case-d-gas-bloat` | CASE_D_GAS_SIZING | `INCLUDED` | **PASS** | [0x855623bd...](https://atlantic.pharosscan.xyz/tx/0x855623bdd15adebbf6ae9bdbe5b34d8b3d651052d9050506308fca7cd7e1ff08) | Bloated gasLimit (250000) deducted 0.0025 PROS from remainingBudgetWei upfront even though actual settlement was 0.00003426 PROS; PreflightGuard +20% sizing (46000 gas) cut quota burn to 0.00046 PROS. |
| `control-account-b` | CONTROL_ACCOUNT_B | `INCLUDED` | **PASS** | [0x5cebbed1...](https://atlantic.pharosscan.xyz/tx/0x5cebbed1fc88b85c54172af3b394bf419a4b0db3be33068c5423f28d739708f4) | Account B control 0x53 succeeded at blk 34260413 (0.00003426 PROS paid by ChallengeSponsor; sender delta 0 PROS; remainingBudgetWei 10000000000000000 -> 9300000000000000). |

## 3. Per-Transaction Fee Attribution & `remainingBudgetWei` Provenance

| Tx Hash | Blocks (`N-1 -> N`) | Type / Status | Actual Payer (`Verdict`) | Settled Fee (PROS) | Sender Delta (PROS) | `remainingBudgetWei` (`Before -> After`, `Delta`) | Attribution Provenance |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [0xa6a48a05...](https://atlantic.pharosscan.xyz/tx/0xa6a48a05166fd9d1471f94861adb1a4313ac0ded9b60dfac75968ba77f89a16e) | `34260380 -> 34260381` | `0x53` / REVERTED | **SENDER** (`SPONSOR_DECLINED_AT_EXECUTION`) | 0.00002912 | -0.00002912 | `0` -> `0` (`0`) | receipt.type=0x53 + gasUsed(29120)*effPrice(1000000000) + senderDelta(-0.00002912)@blk(34260380->34260381) + no_QuotaReserved_log + remainingBudgetWei(0->0) |
| [0xbe4166d7...](https://atlantic.pharosscan.xyz/tx/0xbe4166d73d1e5154f896006084470b339b85be6803d6377030def4e47aae4476) | `34260389 -> 34260390` | `0x53` / REVERTED | **SENDER** (`SPONSOR_DECLINED_AT_EXECUTION`) | 0.00002739 | -0.00002739 | `20000000000000000` -> `20000000000000000` (`0`) | receipt.type=0x53 + gasUsed(27399)*effPrice(1000000000) + senderDelta(-0.00002739)@blk(34260389->34260390) + no_QuotaReserved_log + remainingBudgetWei(20000000000000000->20000000000000000) |
| [0x88504ea8...](https://atlantic.pharosscan.xyz/tx/0x88504ea8ae87e846aa103d93a0c2fb8839a80fa935fe9d70c92532a31d1330d6) | `34260397 -> 34260398` | `0x53` / REVERTED | **SPONSOR_POOL** (`SPONSOR_DRAINED_BY_APP_REVERT`) | 0.00003423 | 0 | `20000000000000000` -> `19000000000000000` (`-1000000000000000`) | receipt.type=0x53 + gasUsed(34233)*effPrice(1000000000) + senderDelta(0)@blk(34260397->34260398) + QuotaReserved(reserved=1000000000000000) + remainingBudgetWei(20000000000000000->19000000000000000) |
| [0x51587414...](https://atlantic.pharosscan.xyz/tx/0x51587414588f420037411a356b7d628bc7e077cff10fdc500b47af86bdb51c92) | `34260403 -> 34260404` | `0x2` / SUCCESS | **SENDER** (`SENDER_SELF_PAID`) | 0.00002996 | -0.00002996 | `19000000000000000` -> `19000000000000000` (`0`) | receipt.type=0x2 + gasUsed(29962)*effPrice(1000000000) + senderDelta(-0.00002996)@blk(34260403->34260404) + no_QuotaReserved_log + remainingBudgetWei(19000000000000000->19000000000000000) |
| [0x855623bd...](https://atlantic.pharosscan.xyz/tx/0x855623bdd15adebbf6ae9bdbe5b34d8b3d651052d9050506308fca7cd7e1ff08) | `34569558 -> 34569559` | `0x53` / SUCCESS | **SPONSOR_POOL** (`SPONSOR_PAID_SUCCESS`) | 0.00003426 | 0 | `19000000000000000` -> `16500000000000000` (`-2500000000000000`) | receipt.type=0x53 + gasUsed(34266)*effPrice(1000000000) + senderDelta(0)@blk(34569558->34569559) + QuotaReserved(reserved=2500000000000000) + remainingBudgetWei(19000000000000000->16500000000000000) |
| [0xdb7fa263...](https://atlantic.pharosscan.xyz/tx/0xdb7fa2638f00df1c5d0c4ec575eec213b242310664383d534b6e7c3a683c9a88) | `34569565 -> 34569566` | `0x53` / SUCCESS | **SPONSOR_POOL** (`SPONSOR_PAID_SUCCESS`) | 0.00003426 | 0 | `16500000000000000` -> `16040000000000000` (`-460000000000000`) | receipt.type=0x53 + gasUsed(34266)*effPrice(1000000000) + senderDelta(0)@blk(34569565->34569566) + QuotaReserved(reserved=460000000000000) + remainingBudgetWei(16500000000000000->16040000000000000) |
| [0x5cebbed1...](https://atlantic.pharosscan.xyz/tx/0x5cebbed1fc88b85c54172af3b394bf419a4b0db3be33068c5423f28d739708f4) | `34260412 -> 34260413` | `0x53` / SUCCESS | **SPONSOR_POOL** (`SPONSOR_PAID_SUCCESS`) | 0.00003426 | 0 | `10000000000000000` -> `9300000000000000` (`-700000000000000`) | receipt.type=0x53 + gasUsed(34266)*effPrice(1000000000) + senderDelta(0)@blk(34260412->34260413) + QuotaReserved(reserved=700000000000000) + remainingBudgetWei(10000000000000000->9300000000000000) |

## 4. Reproducible Commands

```bash
cp .env.example .env   # Populate PHAROS_RPC_URL and A/B/C private keys (never commit .env)
npm ci
npm run build && npm test
npm run doctor
npm run verify:live
```