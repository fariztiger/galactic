// Deploy the CI-built Qubit program from the browser.
//
// Why this exists: the Playground IDE compiles with anchor-cli 1.1.2 / Solana 3.1,
// which emits sBPF v0, and devnet has rejected v0 deployments since SIMD-0500
// activated (error: "Detected sbpf_version required by the executable which are
// not enabled"). The IDE's own terminal has no curl/wget/python, so this script
// does the same job `solana program deploy` would: fetch the v3 binary that CI
// built and measured, then write it through the upgradeable loader.
//
// Paste this over the contents of `client.ts` in the Playground and run it.
// It uses the Playground globals: `pg` (wallet + connection) and `web3`.

const BINARY_URL =
  "https://raw.githubusercontent.com/fariztiger/galactic/ci/qubit-programs/ci/qubit_programs.so";
const EXPECTED_SHA256 =
  "76a79b8e37fe04072e79ea419c23ec93aeaa3fdae9eb1f6c18604923908ae09f";
const BPF_LOADER_UPGRADEABLE = new web3.PublicKey(
  "BPFLoaderUpgradeab1e11111111111111111111111",
);
const CHUNK_SIZE = 850;
const BUFFER_METADATA_SIZE = 37; // UpgradeableLoaderState::Buffer, Some(authority)
const PROGRAM_ACCOUNT_SIZE = 36; // UpgradeableLoaderState::Program (tag + programdata pubkey)

const anyWallet: any = pg.wallet;

async function send(tx: any, extraSigners: any[] = []) {
  tx.feePayer = pg.wallet.publicKey;
  tx.recentBlockhash = (
    await pg.connection.getLatestBlockhash("confirmed")
  ).blockhash;
  if (extraSigners.length) tx.partialSign(...extraSigners);

  // Playground wallets present either a NodeWallet (with .payer) or an adapter
  // (with .signTransaction). Handle both rather than assuming.
  const payer = anyWallet.payer ?? anyWallet.keypair;
  if (payer) {
    tx.partialSign(payer);
  } else if (typeof anyWallet.signTransaction === "function") {
    tx = await anyWallet.signTransaction(tx);
  } else {
    throw new Error("no way to sign with the Playground wallet");
  }

  const signature = await pg.connection.sendRawTransaction(tx.serialize(), {
    skipPreflight: false,
    maxRetries: 5,
  });
  await pg.connection.confirmTransaction(signature, "confirmed");
  return signature;
}

(async () => {
  const wallet = pg.wallet.publicKey.toBase58();
  const balance = await pg.connection.getBalance(pg.wallet.publicKey);
  console.log(`deploying from ${wallet} (${balance / web3.LAMPORTS_PER_SOL} SOL)`);

  // 1. fetch the exact artifact CI built and measured
  const response = await fetch(BINARY_URL);
  if (!response.ok) throw new Error(`fetch failed: HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const sha256 = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  console.log(`binary: ${bytes.length} bytes, sha256 ${sha256}`);
  if (sha256 !== EXPECTED_SHA256) {
    throw new Error(
      `sha256 mismatch — refusing to deploy. expected ${EXPECTED_SHA256}, got ${sha256}`,
    );
  }

  const programKeypair = web3.Keypair.generate();
  const bufferKeypair = web3.Keypair.generate();
  const programId = programKeypair.publicKey;
  console.log(`program id: ${programId.toBase58()}`);

  // 2. buffer account: rent-exempt, owned by the loader, then initialized
  const bufferSpace = bytes.length + BUFFER_METADATA_SIZE;
  const bufferLamports =
    await pg.connection.getMinimumBalanceForRentExemption(bufferSpace);
  const initializeBuffer = new web3.TransactionInstruction({
    programId: BPF_LOADER_UPGRADEABLE,
    keys: [
      { pubkey: bufferKeypair.publicKey, isSigner: true, isWritable: true },
      { pubkey: pg.wallet.publicKey, isSigner: true, isWritable: false },
    ],
    data: Uint8Array.from([0, 0, 0, 0]), // InitializeBuffer
  });
  await send(
    new web3.Transaction().add(
      web3.SystemProgram.createAccount({
        fromPubkey: pg.wallet.publicKey,
        newAccountPubkey: bufferKeypair.publicKey,
        lamports: bufferLamports,
        space: bufferSpace,
        programId: BPF_LOADER_UPGRADEABLE,
      }),
      initializeBuffer,
    ),
    [bufferKeypair],
  );
  console.log("buffer account created");

  // 3. write the ELF in chunks: u32 tag(1) ‖ u32 offset ‖ u64 len ‖ bytes
  let written = 0;
  while (written < bytes.length) {
    const chunk = bytes.slice(written, written + CHUNK_SIZE);
    const data = new Uint8Array(16 + chunk.length);
    const view = new DataView(data.buffer);
    view.setUint32(0, 1, true); // Write
    view.setUint32(4, written, true); // offset
    view.setBigUint64(8, BigInt(chunk.length), true);
    data.set(chunk, 16);

    await send(
      new web3.Transaction().add(
        new web3.TransactionInstruction({
          programId: BPF_LOADER_UPGRADEABLE,
          keys: [
            { pubkey: bufferKeypair.publicKey, isSigner: true, isWritable: true },
            { pubkey: pg.wallet.publicKey, isSigner: true, isWritable: false },
          ],
          data,
        }),
      ),
      [bufferKeypair],
    );

    written += chunk.length;
    if (written % (CHUNK_SIZE * 10) === 0 || written === bytes.length) {
      console.log(`written ${written} / ${bytes.length} bytes`);
    }
  }

  // 4. create the program account, then hand the buffer to the loader.
  //
  // `DeployWithMaxDataLen` does NOT create the program account — it expects a
  // 36-byte account at the program id, already owned by the loader, and fills in
  // the programdata PDA itself. Omitting this yields the loader's
  // "invalid account data for instruction". Playground's own deployer does the
  // same two instructions in one transaction.
  const programdata = web3.PublicKey.findProgramAddressSync(
    [programId.toBuffer()],
    BPF_LOADER_UPGRADEABLE,
  )[0];
  const programAccountLamports =
    await pg.connection.getMinimumBalanceForRentExemption(PROGRAM_ACCOUNT_SIZE);

  const deployData = new Uint8Array(12);
  const deployView = new DataView(deployData.buffer);
  deployView.setUint32(0, 2, true); // DeployWithMaxDataLen
  deployView.setBigUint64(4, BigInt(bytes.length), true);

  const deployIx = new web3.TransactionInstruction({
    programId: BPF_LOADER_UPGRADEABLE,
    keys: [
      { pubkey: pg.wallet.publicKey, isSigner: true, isWritable: true }, // payer
      { pubkey: programdata, isSigner: false, isWritable: true },
      { pubkey: programId, isSigner: false, isWritable: true },
      { pubkey: bufferKeypair.publicKey, isSigner: false, isWritable: true },
      { pubkey: web3.SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: web3.SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: web3.SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: pg.wallet.publicKey, isSigner: true, isWritable: false }, // authority
    ],
    data: deployData,
  });

  await send(
    new web3.Transaction().add(
      web3.SystemProgram.createAccount({
        fromPubkey: pg.wallet.publicKey,
        newAccountPubkey: programId,
        lamports: programAccountLamports,
        space: PROGRAM_ACCOUNT_SIZE,
        programId: BPF_LOADER_UPGRADEABLE,
      }),
      deployIx,
    ),
    [programKeypair],
  );

  // 5. the buffer's rent is still locked up; close it and take it back
  try {
    await send(
      new web3.Transaction().add(
        new web3.TransactionInstruction({
          programId: BPF_LOADER_UPGRADEABLE,
          keys: [
            { pubkey: bufferKeypair.publicKey, isSigner: false, isWritable: true },
            { pubkey: pg.wallet.publicKey, isSigner: false, isWritable: true },
            { pubkey: pg.wallet.publicKey, isSigner: true, isWritable: false },
          ],
          data: Uint8Array.from([5, 0, 0, 0]), // Close: [buffer, recipient, authority]
        }),
      ),
      [bufferKeypair],
    );
    console.log("buffer closed, rent reclaimed");
  } catch (error) {
    console.log(`buffer not closed (harmless): ${error}`);
  }

  const deployed = await pg.connection.getAccountInfo(programId, "confirmed");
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
});
