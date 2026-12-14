// Groth16 worker for the Zeptoverse window receipts (see server/zeptoProver.ts).
// Plain JavaScript in its own process: snarkjs keeps its thread pool here, proving never
// blocks the web server, and it runs the same under `tsx` and `node`.
import fs from 'fs';
import * as snarkjs from 'snarkjs';

const vkeys = new Map();
const vkey = (p) => {
  if (!vkeys.has(p)) vkeys.set(p, JSON.parse(fs.readFileSync(p, 'utf-8')));
  return vkeys.get(p);
};

process.on('message', async (msg) => {
  const { id, op } = msg;
  try {
    let result;
    if (op === 'prove') {
      result = await snarkjs.groth16.fullProve(msg.input, msg.wasm, msg.zkey);
    } else if (op === 'verify') {
      result = await snarkjs.groth16.verify(vkey(msg.vkey), msg.publicSignals, msg.proof);
    } else {
      throw new Error(`unknown op ${op}`);
    }
    process.send({ id, ok: true, result });
  } catch (error) {
    process.send({ id, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
});

process.on('disconnect', async () => {
  await globalThis.curve_bn128?.terminate();
  process.exit(0);
});
