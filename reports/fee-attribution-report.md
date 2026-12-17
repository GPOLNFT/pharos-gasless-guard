# SUBMISSION PROOF — Pharos Gasless Guard & Flight Recorder (Track 2)

- **Generated:** 2026-12-17T11:42:35.050Z
- **Network:** Pharos Atlantic Testnet v0.19.0 (Starter Kit v0.20.0 aligned) (Chain ID `688689`)
- **Mode:** `live`
- **Overall Verification:** **ALL PASSED**
- **Outcome Legend:** `INCLUDED` indicates on-chain block inclusion (matching Starter Kit v0.20.0), not execution success; negative boundary cases deliberately bypass `PreflightGuard` client-side after recording its `BLOCK` verdict to produce on-chain `status=0x0` proof.
- **Attribution Rule:** Derived per transaction from `receipt.type`, `gasUsed * effectiveGasPrice`, sender balance delta (`block N-1 -> N`), `ChallengeSponsor.remainingBudgetWei` delta (`block N-1 -> N`), and decoded `QuotaReserved` logs (independent of shared Vault balance noise).
- **Explorer:** https://atlantic.pharosscan.xyz

## 1. Initial Pool & Account Snapshots (Block `34855757`)

| Pool | Address | Locked Balance | Max Gas Cap | Water Level | State |
| --- | --- | --- | --- | --- | --- |
| ChallengeSponsor (Step 2 A/B/C) | `0xfa219F1493D5ee63cEbC266327E40F0A299D431B` | 409.988421 PROS | 20 gwei | ABOVE | ACTIVE |
| FaucetSponsor (Warmup) | `0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356` | 999.948592 PROS | 20 gwei | ABOVE | ACTIVE |
| TargetedSponsor (Allowlisted Apps) | `0x78e4F60a08118F57b63f063bAC296cC38a4adA66` | 999.981657 PROS | 20 gwei | ABOVE | ACTIVE |

| Account | Address | Native Balance | ChallengeSponsor Budget |
| --- | --- | --- | --- |
| Account A (Experiments) | `0x761902Ff435612955C3fE6e32539C286495f612b` | 0.019864 PROS | 0.01208 PROS |
| Account B (Control) | `0xB16F792FAA12985f783d91964905D5670D9A891b` | 0.019979 PROS | 0.0093 PROS |
| Account C (Zero Quota) | `0x5282B5938652cFdFBcD2fbfB16696e2055485CB9` | 0.01992 PROS | 0 PROS |

## 2. Boundary & Control Verification Results

| Case ID | Category | Outcome | Result | Evidence | Summary |
| --- | --- | --- | --- | --- | --- |
| `case-a-spoof` | CASE_A_ISOLATION | `INCLUDED` | **PASS** | [0x220b09a1...](https://atlantic.pharosscan.xyz/tx/0x220b09a17d124457754aa643b301016e81c371565bb97600246dadcc1cb1bf73) | PreflightGuard returned BLOCK [PAYER_DATA_SPOOF, QUOTA_EXHAUSTED, REVERT_PRONE_QUOTA_BURN] pre-broadcast; then deliberately broadcast raw 0x53 as proof -> included (status=0x0) & declined on-chain at blk 34852103; Account C delta -0.00002912 PROS; Account A remainingBudgetWei 16040000000000000 -> 16040000000000000 (untouched). |
| `case-a-value-tamper` | CASE_A_ISOLATION | `INCLUDED` | **PASS** | [0x319188d4...](https://atlantic.pharosscan.xyz/tx/0x319188d47f4f2cc68843348eed5beea3e9e3cfd010c13eaca3c415f474579aea) | PreflightGuard returned BLOCK [UNAUTHORIZED_VALUE, REVERT_PRONE_QUOTA_BURN] pre-broadcast; then deliberately broadcast raw 0x53 as proof -> included (status=0x0) & declined on-chain at blk 34852113; Account A paid 0.00002739 PROS; remainingBudgetWei 16040000000000000 -> 16040000000000000 (delta 0). |
| `case-b-fee-attribution` | CASE_B_ATTRIBUTION | `INCLUDED` | **PASS** | [0x6838e129...](https://atlantic.pharosscan.xyz/tx/0x6838e1294b1b2f00477a92ed5609477ac889a344ba44e55f03ea5d66a9c7a9c1) | PreflightGuard returned BLOCK (REVERT_PRONE_QUOTA_BURN: Target Call Will Revert — Sponsor Quota Burn Prevented) pre-broadcast; then deliberately bypassed guard to prove Pharos revert behavior -> included (status=0x0) at blk 34852121->34852122, emitted QuotaReserved, sender delta 0 PROS, remainingBudgetWei 16040000000000000 -> 15040000000000000 (-1000000000000000); direct 0x02 billed 0.00002996 PROS to Account A with budget delta 0. |
| `case-d-gas-bloat` | CASE_D_GAS_SIZING | `INCLUDED` | **PASS** | [0xc0e439ce...](https://atlantic.pharosscan.xyz/tx/0xc0e439ce0d26a4db6b22e5ac47aa45dbb38fea20b42fac43d212a1258d684a70) | Bloated gasLimit (250000) deducted 0.0025 PROS from remainingBudgetWei upfront even though actual settlement was 0.00003426 PROS; PreflightGuard +20% sizing (46000 gas) cut quota burn to 0.00046 PROS. |
| `case-e-multi-sponsor` | CASE_E_MULTI_SPONSOR | `INCLUDED` | **PASS** | [0x0cdef65e...](https://atlantic.pharosscan.xyz/tx/0x0cdef65e5fff0ab369a7314dd0f169eb0ec56f7f3a91617255d5ed35a8f619fd) | Verified live 0x53 sponsorship across FaucetSponsor (0.00006052 PROS, sender delta 0) and TargetedSponsor (0.00003657 PROS, sender delta 0) with independent log decoding. |
| `control-account-b` | CONTROL_ACCOUNT_B | `INCLUDED` | **PASS** | [0x5cebbed1...](https://atlantic.pharosscan.xyz/tx/0x5cebbed1fc88b85c54172af3b394bf419a4b0db3be33068c5423f28d739708f4) | Account B control 0x53 succeeded at blk 34260413 (0.00003426 PROS paid by ChallengeSponsor; sender delta 0 PROS; remainingBudgetWei 10000000000000000 -> 9300000000000000). |

## 3. Per-Transaction Fee Attribution & `remainingBudgetWei` Provenance

| Tx Hash | Blocks (`N-1 -> N`) | Type / Status | Actual Payer (`Verdict`) | Settled Fee (PROS) | Sender Delta (PROS) | `remainingBudgetWei` (`Before -> After`, `Delta`) | Attribution Provenance |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [0x220b09a1...](https://atlantic.pharosscan.xyz/tx/0x220b09a17d124457754aa643b301016e81c371565bb97600246dadcc1cb1bf73) | `34852102 -> 34852103` | `0x53` / REVERTED | **SENDER** (`SPONSOR_DECLINED_AT_EXECUTION`) | 0.00002912 | -0.00002912 | `0` -> `0` (`0`) | receipt.type=0x53 + gasUsed(29120)*effPrice(1000000000) + senderDelta(-0.00002912)@blk(34852102->34852103) + no_sponsor_approval_log + remainingBudgetWei(0->0) |
| [0x319188d4...](https://atlantic.pharosscan.xyz/tx/0x319188d47f4f2cc68843348eed5beea3e9e3cfd010c13eaca3c415f474579aea) | `34852112 -> 34852113` | `0x53` / REVERTED | **SENDER** (`SPONSOR_DECLINED_AT_EXECUTION`) | 0.00002739 | -0.00002739 | `16040000000000000` -> `16040000000000000` (`0`) | receipt.type=0x53 + gasUsed(27399)*effPrice(1000000000) + senderDelta(-0.00002739)@blk(34852112->34852113) + no_sponsor_approval_log + remainingBudgetWei(16040000000000000->16040000000000000) |
| [0x6838e129...](https://atlantic.pharosscan.xyz/tx/0x6838e1294b1b2f00477a92ed5609477ac889a344ba44e55f03ea5d66a9c7a9c1) | `34852121 -> 34852122` | `0x53` / REVERTED | **SPONSOR_POOL** (`SPONSOR_DRAINED_BY_APP_REVERT`) | 0.00003423 | 0 | `16040000000000000` -> `15040000000000000` (`-1000000000000000`) | receipt.type=0x53 + gasUsed(34233)*effPrice(1000000000) + senderDelta(0)@blk(34852121->34852122) + CHALLENGE_QUOTA_RESERVED(reserved=1000000000000000) + remainingBudgetWei(16040000000000000->15040000000000000) |
| [0x51e86101...](https://atlantic.pharosscan.xyz/tx/0x51e86101131da3a187b3ce88f90b1548ee86248c9fb287a080262972619763af) | `34852129 -> 34852130` | `0x2` / SUCCESS | **SENDER** (`SENDER_SELF_PAID`) | 0.00002996 | -0.00002996 | `15040000000000000` -> `15040000000000000` (`0`) | receipt.type=0x2 + gasUsed(29962)*effPrice(1000000000) + senderDelta(-0.00002996)@blk(34852129->34852130) + no_sponsor_approval_log + remainingBudgetWei(15040000000000000->15040000000000000) |
| [0xc0e439ce...](https://atlantic.pharosscan.xyz/tx/0xc0e439ce0d26a4db6b22e5ac47aa45dbb38fea20b42fac43d212a1258d684a70) | `34852139 -> 34852140` | `0x53` / SUCCESS | **SPONSOR_POOL** (`SPONSOR_PAID_SUCCESS`) | 0.00003426 | 0 | `15040000000000000` -> `12540000000000000` (`-2500000000000000`) | receipt.type=0x53 + gasUsed(34266)*effPrice(1000000000) + senderDelta(0)@blk(34852139->34852140) + CHALLENGE_QUOTA_RESERVED(reserved=2500000000000000) + remainingBudgetWei(15040000000000000->12540000000000000) |
| [0x76caec70...](https://atlantic.pharosscan.xyz/tx/0x76caec70ecd47cb4a546d9ee6e26d6929e35d965c991e6a3415ed4d8102cc00b) | `34852146 -> 34852147` | `0x53` / SUCCESS | **SPONSOR_POOL** (`SPONSOR_PAID_SUCCESS`) | 0.00003426 | 0 | `12540000000000000` -> `12080000000000000` (`-460000000000000`) | receipt.type=0x53 + gasUsed(34266)*effPrice(1000000000) + senderDelta(0)@blk(34852146->34852147) + CHALLENGE_QUOTA_RESERVED(reserved=460000000000000) + remainingBudgetWei(12540000000000000->12080000000000000) |
| [0xb47b69de...](https://atlantic.pharosscan.xyz/tx/0xb47b69de693b0bbe0e6d6759033e8a08419e52034891a2616d8875d97f931757) | `34852153 -> 34852154` | `0x53` / SUCCESS | **SPONSOR_POOL** (`SPONSOR_PAID_SUCCESS`) | 0.00006052 | 0 | n/a | receipt.type=0x53 + gasUsed(60527)*effPrice(1000000000) + senderDelta(0)@blk(34852153->34852154) + QUOTA_SPONSOR_LOG(reserved=93320000000000) |
| [0x0cdef65e...](https://atlantic.pharosscan.xyz/tx/0x0cdef65e5fff0ab369a7314dd0f169eb0ec56f7f3a91617255d5ed35a8f619fd) | `34852161 -> 34852162` | `0x53` / SUCCESS | **SPONSOR_POOL** (`SPONSOR_PAID_SUCCESS`) | 0.00003657 | 0 | n/a | receipt.type=0x53 + gasUsed(36575)*effPrice(1000000000) + senderDelta(0)@blk(34852161->34852162) + TARGETED_SPONSOR_LOG(target=0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983) |
| [0x5cebbed1...](https://atlantic.pharosscan.xyz/tx/0x5cebbed1fc88b85c54172af3b394bf419a4b0db3be33068c5423f28d739708f4) | `34260412 -> 34260413` | `0x53` / SUCCESS | **SPONSOR_POOL** (`SPONSOR_PAID_SUCCESS`) | 0.00003426 | 0 | `10000000000000000` -> `9300000000000000` (`-700000000000000`) | receipt.type=0x53 + gasUsed(34266)*effPrice(1000000000) + senderDelta(0)@blk(34260412->34260413) + CHALLENGE_QUOTA_RESERVED(reserved=700000000000000) + remainingBudgetWei(10000000000000000->9300000000000000) |

## 4. Reproducible Commands

```bash
cp .env.example .env   # Populate PHAROS_RPC_URL and A/B/C private keys (never commit .env)
npm ci
npm run build && npm test
npm run doctor
npm run verify:live
```