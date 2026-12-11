# SBF build + end-to-end results

Run: https://github.com/fariztiger/galactic/actions/runs/48870668514
Commit: ab70e20ea6b04f26c76c730104b15a6fbb1bcc28

## Checks and measurements

```
PROGRAM_ID=CkPWjmXz58UGnuEjJEpmTbSyi14ounQbHJRuPkA15AJF
RECORD_PDA=8cXpTgjGZ6iF32HoANEeBnKFsrhjGm9uhBoWodA1ArwM
NTT_ROOT=49
VERDICT=over budget
CHECKS_FAILED=0
RESULT=all checks passed
```

## Build

```
solana-cli 4.4.2 (src:1def29ed; feat:9fd5a0b5, client:Agave)
cargo-build-sbf 4.5.0
Default platform-tools: v1.57
Default Rust: 1.95.0
  Flags:                             0x3, CPU Version: 3
total 48
-rw------- 1 runner runner   231 Dec 11 19:08 qubit_programs-keypair.json
-rwxr-xr-x 1 runner runner 41912 Dec 11 20:37 qubit_programs.so
```

## Errors

```
```

## Harness log (last 400 lines, ANSI stripped)

```
PROGRAM_ID=CkPWjmXz58UGnuEjJEpmTbSyi14ounQbHJRuPkA15AJF
RPC_URL=http://127.0.0.1:8899
PAYER=DKZue1V77xzzNRyzqUZQtxWSy4v9SowPVas5NDfZ6TFb
AUTHORITY=C6G7rtggL8QE2CGoKP3WMttZLhEfK4aEehyAZnycoU7j
RECORD_PDA=8cXpTgjGZ6iF32HoANEeBnKFsrhjGm9uhBoWodA1ArwM
FUNDED DKZue1V77xzzNRyzqUZQtxWSy4v9SowPVas5NDfZ6TFb lamports=2000000000
FUNDED C6G7rtggL8QE2CGoKP3WMttZLhEfK4aEehyAZnycoU7j lamports=2000000000
PASS attestation recorded bytes=128 magic="qubitv1\u0000" nonce=1 digest_matches=true consumed=0
PASS record layout matches the documented 128 bytes
CU_RECORD=10597
PASS repeat nonce rejected (rejected: strictly increasing)
PASS skipped nonce rejected (rejected: strictly increasing)
PASS nonce 2 accepted when it follows 1
PASS mismatched digest rejected (rejected: does not match)
CU_CONSUME=8046
PASS attestation consumed once
PASS replay rejected (rejected: already consumed)
NTT_ROOT=49
CU_BENCH_TX=510058
CU_PER_NTT=255029
CU_BUDGET_PER_INSTRUCTION=200000
VERDICT=over budget
PASS NTT benchmark ran total=510058 cu, per transform ~255029 cu
CHECKS_FAILED=0
RESULT=all checks passed
```
