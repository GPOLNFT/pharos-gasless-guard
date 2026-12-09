# SUBMISSION PROOF — Pharos Gasless Guard & Flight Recorder (Track 2)

- **Generated:** 2026-12-09T15:29:17.967Z
- **Network:** Pharos Atlantic Testnet (v0.19.0) (Chain ID `688689`)
- **Mode:** `live`
- **Overall Verification:** **ALL PASSED**
- **Explorer:** https://atlantic.pharosscan.xyz

## 1. Initial Pool & Account Snapshots (Block `34260379`)

| Pool | Address | Locked Balance | Max Gas Cap | Water Level | State |
| --- | --- | --- | --- | --- | --- |
| ChallengeSponsor (Step 2 A/B/C) | `0xfa219F1493D5ee63cEbC266327E40F0A299D431B` | 409.999794 PROS | 20 gwei | ABOVE | ACTIVE |
| FaucetSponsor (Warmup) | `0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356` | 999.985688 PROS | 20 gwei | ABOVE | ACTIVE |
| TargetedSponsor (Allowlisted Apps) | `0x78e4F60a08118F57b63f063bAC296cC38a4adA66` | 999.999963 PROS | 20 gwei | ABOVE | ACTIVE |

| Account | Address | Native Balance | ChallengeSponsor Budget |
| --- | --- | --- | --- |
| Account A (Experiments) | `0x761902Ff435612955C3fE6e32539C286495f612b` | 0.019979 PROS | 0.02 PROS |
| Account B (Control) | `0xB16F792FAA12985f783d91964905D5670D9A891b` | 0.019979 PROS | 0.01 PROS |
| Account C (Zero Quota) | `0x5282B5938652cFdFBcD2fbfB16696e2055485CB9` | 0.019979 PROS | 0 PROS |

## 2. Boundary & Control Verification Results

| Case ID | Category | Result | Evidence | Summary |
| --- | --- | --- | --- | --- |
| `case-a-spoof` | CASE_A_ISOLATION | **PASS** | [0xa6a48a05...](https://atlantic.pharosscan.xyz/tx/0xa6a48a05166fd9d1471f94861adb1a4313ac0ded9b60dfac75968ba77f89a16e) | Preflight BLOCKED [PAYER_DATA_SPOOF, QUOTA_EXHAUSTED, REVERT_PRONE_QUOTA_BURN]. On-chain 0x53 declined (SPONSOR_DECLINED_AT_EXECUTION); Account C paid 0.00002912 PROS; Account A budget untouched (0.02 PROS). |
| `case-a-value-tamper` | CASE_A_ISOLATION | **PASS** | [0xbe4166d7...](https://atlantic.pharosscan.xyz/tx/0xbe4166d73d1e5154f896006084470b339b85be6803d6377030def4e47aae4476) | Preflight BLOCKED [UNAUTHORIZED_VALUE, UNAUTHORIZED_VALUE, REVERT_PRONE_QUOTA_BURN]. On-chain 0x53 declined (SPONSOR_DECLINED_AT_EXECUTION); Account A paid 0.00002739 PROS; A sponsorship budget remained untouched. |
| `case-b-fee-attribution` | CASE_B_ATTRIBUTION | **PASS** | [0x88504ea8...](https://atlantic.pharosscan.xyz/tx/0x88504ea8ae87e846aa103d93a0c2fb8839a80fa935fe9d70c92532a31d1330d6) | Preflight intercepted run(0) (REVERT_PRONE_QUOTA_BURN: Target Call Will Revert — Sponsor Quota Burn Prevented). On-chain proof: reverted 0x53 billed 0.00003423 PROS to sponsor (sender delta 0 PROS), while direct 0x02 billed 0.00002996 PROS to Account A. |
| `control-account-b` | CONTROL_ACCOUNT_B | **PASS** | [0x5cebbed1...](https://atlantic.pharosscan.xyz/tx/0x5cebbed1fc88b85c54172af3b394bf419a4b0db3be33068c5423f28d739708f4) | Account B control 0x53 succeeded (0.00003426 PROS paid by ChallengeSponsor; sender balance delta 0 PROS). |

## 3. Per-Transaction Fee Attribution

| Tx Hash | Type | Status | Actual Payer | Verdict | Fee (PROS) | Sender Delta (PROS) |
| --- | --- | --- | --- | --- | --- | --- |
| [0xa6a48a0516...](https://atlantic.pharosscan.xyz/tx/0xa6a48a05166fd9d1471f94861adb1a4313ac0ded9b60dfac75968ba77f89a16e) | `0x53` | REVERTED | **SENDER** | `SPONSOR_DECLINED_AT_EXECUTION` | 0.00002912 | -0.00002912 |
| [0xbe4166d73d...](https://atlantic.pharosscan.xyz/tx/0xbe4166d73d1e5154f896006084470b339b85be6803d6377030def4e47aae4476) | `0x53` | REVERTED | **SENDER** | `SPONSOR_DECLINED_AT_EXECUTION` | 0.00002739 | -0.00002739 |
| [0x88504ea8ae...](https://atlantic.pharosscan.xyz/tx/0x88504ea8ae87e846aa103d93a0c2fb8839a80fa935fe9d70c92532a31d1330d6) | `0x53` | REVERTED | **SPONSOR_POOL** | `SPONSOR_DRAINED_BY_APP_REVERT` | 0.00003423 | 0 |
| [0x5158741458...](https://atlantic.pharosscan.xyz/tx/0x51587414588f420037411a356b7d628bc7e077cff10fdc500b47af86bdb51c92) | `0x2` | SUCCESS | **SENDER** | `SENDER_SELF_PAID` | 0.00002996 | -0.00002996 |
| [0x5cebbed1fc...](https://atlantic.pharosscan.xyz/tx/0x5cebbed1fc88b85c54172af3b394bf419a4b0db3be33068c5423f28d739708f4) | `0x53` | SUCCESS | **SPONSOR_POOL** | `SPONSOR_PAID_SUCCESS` | 0.00003426 | 0 |

## 4. Reproducible Commands

```bash
cp .env.example .env   # Populate PHAROS_RPC_URL and A/B/C private keys (never commit .env)
npm install
npm run build && npm test
npm run doctor
npm run verify:live
```