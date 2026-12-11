// Deploy the CI-built Qubit program from the browser — resumable.
//
// Why this exists: the Playground IDE compiles with anchor-cli 1.1.2 / Solana 3.1,
// which emits sBPF v0, and devnet has rejected v0 since SIMD-0500 activated
// ("Detected sbpf_version required by the executable which are not enabled").
// The IDE's terminal has no curl/wget/python, so this does what
// `solana program deploy` would: fetch the v3 binary CI built and measured, then
// write it through the upgradeable loader.
//
// v2 is resumable. Devnet's public RPC rate-limits, and a 60s confirmation
// timeout used to throw away a whole run — 0.29 SOL of buffer rent and the
// program id with it. Now the program/buffer keypairs are kept in localStorage
// and each run continues where the last one stopped: it reads the buffer back
// off-chain-of-record, writes only the chunks that are wrong or missing, and
// reuses the same program id. Re-running is cheap and safe.
//
// To start over with a brand new program id: `localStorage.removeItem("qubit-devnet-deploy-v1")`.

const BINARY_URL =
  "https://raw.githubusercontent.com/fariztiger/galactic/ci/qubit-programs/ci/qubit_programs.so";
const EXPECTED_SHA256 =
  "76a79b8e37fe04072e79ea419c23ec93aeaa3fdae9eb1f6c18604923908ae09f";
const STORE_KEY = "qubit-devnet-deploy-v1";

const BPF_LOADER_UPGRADEABLE = new web3.PublicKey(
  "BPFLoaderUpgradeab1e11111111111111111111111",
);
const BUFFER_METADATA_SIZE = 37; // UpgradeableLoaderState::Buffer { authority }
const PROGRAM_ACCOUNT_SIZE = 36; // UpgradeableLoaderState::Program { programdata }
const WRITE_CHUNK_SIZE = 1232 - 220 - 44 - 40; // packet, 1 signature, budget ixs
const SEND_DELAY_MS = 150;
const WRITE_ATTEMPTS = 4;

const anyWallet: any = pg.wallet;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- persistence

function loadState(): { program: number[]; buffer: number[] } | null {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveState(program: web3.Keypair, buffer: web3.Keypair) {
  try {
    localStorage.setItem(
      STORE_KEY,
      JSON.stringify({
        program: Array.from(program.secretKey),
        buffer: Array.from(buffer.secretKey),
      }),
    );
  } catch {
    // no localStorage in this context: still works, just not resumable
  }
}

function clearState() {
  try {
    localStorage.removeItem(STORE_KEY);
  } catch {}
}

// ------------------------------------------------------------------ sending

async function confirmSig(signature: string, timeoutMs = 90000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const { value } = await pg.connection.getSignatureStatuses([signature], {
      searchTransactionHistory: true,
    });
    const status = value?.[0];
    if (status?.err) throw new Error(`tx failed on-chain: ${JSON.stringify(status.err)}`);
    if (
      status &&
      (status.confirmationStatus === "confirmed" ||
        status.confirmationStatus === "finalized")
    ) {
      return;
    }
    await sleep(1200);
  }
  throw new Error(`unconfirmed after ${timeoutMs}ms: ${signature}`);
}

async function send(tx: any, extraSigners: any[] = []) {
  tx.feePayer = pg.wallet.publicKey;
  tx.recentBlockhash = (
    await pg.connection.getLatestBlockhash("confirmed")
  ).blockhash;
  if (extraSigners.length) tx.partialSign(...extraSigners);

  const payer = anyWallet.payer ?? anyWallet.keypair;
  if (payer) tx.partialSign(payer);
  else if (typeof anyWallet.signTransaction === "function")
    tx = await anyWallet.signTransaction(tx);
  else throw new Error("no way to sign with the Playground wallet");

  const signature = await pg.connection.sendRawTransaction(tx.serialize(), {
    skipPreflight: false,
    maxRetries: 5,
  });
  await confirmSig(signature);
  return signature;
}

/** Send, but treat "we never heard back" as inconclusive rather than fatal. */
async function sendTolerant(tx: any, extraSigners: any[] = []) {
  try {
    return await send(tx, extraSigners);
  } catch (error: any) {
    const message = String(error?.message ?? error);
    if (message.includes("unconfirmed after")) {
      console.log(`  (uncertain) ${message} — will verify from account state`);
      return null;
    }
    if (message.includes("429") || message.includes("Too many requests")) {
      console.log("  rate limited, waiting 10s");
      await sleep(10000);
      return null;
    }
    throw error;
  }
}

// --------------------------------------------------------------------- main

(async () => {
  // 1. the exact artifact CI built and measured
  const response = await fetch(BINARY_URL);
  if (!response.ok) throw new Error(`fetch failed: HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const sha256 = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  if (sha256 !== EXPECTED_SHA256)
    throw new Error(`sha256 mismatch: expected ${EXPECTED_SHA256}, got ${sha256}`);

  const balance = await pg.connection.getBalance(pg.wallet.publicKey);
  console.log(`deploying from ${pg.wallet.publicKey.toBase58()}`);
  console.log(`balance ${balance / web3.LAMPORTS_PER_SOL} SOL`);
  console.log(`binary ${bytes.length} bytes, sha256 ok`);

  // 2. resume an earlier attempt if one is stored, otherwise start fresh
  const saved = loadState();
  let programKeypair: any;
  let bufferKeypair: any;
  let bufferAccount: any = null;

  if (saved) {
    programKeypair = web3.Keypair.fromSecretKey(new Uint8Array(saved.program));
    bufferKeypair = web3.Keypair.fromSecretKey(new Uint8Array(saved.buffer));
    console.log(`resuming attempt with program id ${programKeypair.publicKey.toBase58()}`);
    bufferAccount = await pg.connection.getAccountInfo(bufferKeypair.publicKey);
  } else {
    programKeypair = web3.Keypair.generate();
    bufferKeypair = web3.Keypair.generate();
    console.log(`new attempt, program id ${programKeypair.publicKey.toBase58()}`);
  }
  saveState(programKeypair, bufferKeypair);

  const programId = programKeypair.publicKey;
  const bufferPk = bufferKeypair.publicKey;

  // 3. buffer account: create + initialize if it isn't there yet
  if (!bufferAccount) {
    const bufferSpace = bytes.length + BUFFER_METADATA_SIZE;
    const lamports = await pg.connection.getMinimumBalanceForRentExemption(bufferSpace);
    await send(
      new web3.Transaction().add(
        web3.SystemProgram.createAccount({
          fromPubkey: pg.wallet.publicKey,
          newAccountPubkey: bufferPk,
          lamports,
          space: bufferSpace,
          programId: BPF_LOADER_UPGRADEABLE,
        }),
        new web3.TransactionInstruction({
          programId: BPF_LOADER_UPGRADEABLE,
          keys: [
            { pubkey: bufferPk, isSigner: false, isWritable: true },
            { pubkey: pg.wallet.publicKey, isSigner: false, isWritable: false },
          ],
          data: Uint8Array.from([0, 0, 0, 0]), // InitializeBuffer
        }),
      ),
      [bufferKeypair],
    );
    console.log("buffer account created");
  } else {
    console.log("reusing existing buffer account");
  }

  // 4. write chunks, re-reading the buffer and filling in only what's wrong
  const chunkCount = Math.ceil(bytes.length / WRITE_CHUNK_SIZE);
  const writeChunk = async (index: number) => {
    const offset = index * WRITE_CHUNK_SIZE;
    const chunk = bytes.slice(offset, offset + WRITE_CHUNK_SIZE);
    const data = new Uint8Array(16 + chunk.length);
    const view = new DataView(data.buffer);
    view.setUint32(0, 1, true); // Write
    view.setUint32(4, offset, true);
    view.setBigUint64(8, BigInt(chunk.length), true); // bincode Vec<u8> length
    data.set(chunk, 16);

    return await sendTolerant(
      new web3.Transaction().add(
        new web3.TransactionInstruction({
          programId: BPF_LOADER_UPGRADEABLE,
          keys: [
            { pubkey: bufferPk, isSigner: false, isWritable: true },
            { pubkey: pg.wallet.publicKey, isSigner: true, isWritable: false },
          ],
          data,
        }),
      ),
    );
  };

  const readBack = async (): Promise<Uint8Array | null> => {
    const account = await pg.connection.getAccountInfo(bufferPk, "confirmed");
    if (!account || !account.owner.equals(BPF_LOADER_UPGRADEABLE)) return null;
    return new Uint8Array(
      account.data.subarray(BUFFER_METADATA_SIZE, BUFFER_METADATA_SIZE + bytes.length),
    );
  };

  const equals = (a: Uint8Array, b: Uint8Array) =>
    a.length === b.length && a.every((v, i) => v === b[i]);

  for (let pass = 0; pass < 6; pass++) {
    const onChain = await readBack();
    if (!onChain) throw new Error("buffer account disappeared");

    const missing: number[] = [];
    for (let i = 0; i < chunkCount; i++) {
      const start = i * WRITE_CHUNK_SIZE;
      const end = Math.min(start + WRITE_CHUNK_SIZE, bytes.length);
      if (!equals(onChain.subarray(start, end), bytes.subarray(start, end)))
        missing.push(i);
    }

    if (missing.length === 0) {
      console.log(`buffer verified: all ${bytes.length} bytes match`);
      break;
    }
    console.log(`pass ${pass + 1}: ${missing.length}/${chunkCount} chunks to write`);

    for (const index of missing) {
      for (let attempt = 1; attempt <= WRITE_ATTEMPTS; attempt++) {
        await writeChunk(index);
        const check = await readBack();
        if (check) {
          const start = index * WRITE_CHUNK_SIZE;
          const end = Math.min(start + WRITE_CHUNK_SIZE, bytes.length);
          if (equals(check.subarray(start, end), bytes.subarray(start, end))) break;
        }
        console.log(`  chunk ${index} not landed yet (attempt ${attempt})`);
        await sleep(1500 * attempt);
      }
      await sleep(SEND_DELAY_MS);
    }
  }

  const finalCheck = await readBack();
  if (!finalCheck || !equals(finalCheck, bytes))
    throw new Error("buffer still does not match after retries — run again to resume");
  console.log(`written ${bytes.length} / ${bytes.length} bytes`);

  // 5. program account (36 bytes, loader-owned) then hand over the buffer.
  //    DeployWithMaxDataLen does NOT create this account; it deserializes it as
  //    an uninitialized UpgradeableLoaderState::Program and fails with
  //    "invalid account data" if it is missing.
  const existingProgram = await pg.connection.getAccountInfo(programId, "confirmed");
  if (existingProgram?.executable) {
    console.log(`${programId.toBase58()} is already deployed and executable`);
    clearState();
    return;
  }

  const instructions: any[] = [];
  if (!existingProgram) {
    const programAccountLamports =
      await pg.connection.getMinimumBalanceForRentExemption(PROGRAM_ACCOUNT_SIZE);
    instructions.push(
      web3.SystemProgram.createAccount({
        fromPubkey: pg.wallet.publicKey,
        newAccountPubkey: programId,
        lamports: programAccountLamports,
        space: PROGRAM_ACCOUNT_SIZE,
        programId: BPF_LOADER_UPGRADEABLE,
      }),
    );
  }

  const programdata = web3.PublicKey.findProgramAddressSync(
    [programId.toBuffer()],
    BPF_LOADER_UPGRADEABLE,
  )[0];
  const deployData = new Uint8Array(12);
  const deployView = new DataView(deployData.buffer);
  deployView.setUint32(0, 2, true); // DeployWithMaxDataLen
  deployView.setBigUint64(4, BigInt(bytes.length), true);

  instructions.push(
    new web3.TransactionInstruction({
      programId: BPF_LOADER_UPGRADEABLE,
      keys: [
        { pubkey: pg.wallet.publicKey, isSigner: true, isWritable: true }, // payer
        { pubkey: programdata, isSigner: false, isWritable: true },
        { pubkey: programId, isSigner: false, isWritable: true },
        { pubkey: bufferPk, isSigner: false, isWritable: true },
        { pubkey: web3.SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
        { pubkey: web3.SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
        { pubkey: web3.SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: pg.wallet.publicKey, isSigner: true, isWritable: false }, // authority
      ],
      data: deployData,
    }),
  );

  console.log("deploying...");
  await send(new web3.Transaction().add(...instructions), [programKeypair]);

  // 6. close the buffer and take its rent back
  try {
    await send(
      new web3.Transaction().add(
        new web3.TransactionInstruction({
          programId: BPF_LOADER_UPGRADEABLE,
          keys: [
            { pubkey: bufferPk, isSigner: false, isWritable: true },
            { pubkey: pg.wallet.publicKey, isSigner: false, isWritable: true },
            { pubkey: pg.wallet.publicKey, isSigner: true, isWritable: false },
          ],
          data: Uint8Array.from([5, 0, 0, 0]), // Close: [buffer, recipient, authority]
        }),
      ),
    );
    console.log("buffer closed, rent reclaimed");
  } catch (error) {
    console.log(`buffer not closed (harmless, rent stays locked): ${error}`);
  }

  const deployed = await pg.connection.getAccountInfo(programId, "confirmed");
  clearState();
  console.log("");
  console.log(`PROGRAM_ID=${programId.toBase58()}`);
  console.log(`executable: ${deployed?.executable ?? false}`);
  console.log(
    `explorer: https://explorer.solana.com/address/${programId.toBase58()}?cluster=devnet`,
  );
  console.log("");
  console.log("Send that PROGRAM_ID back. Upgrade authority is your Playground wallet.");
})().catch((error) => {
  console.error("DEPLOY FAILED:", error);
  console.error("State is saved — running again resumes this same buffer and program id.");
});
