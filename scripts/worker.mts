// Background worker: document extraction (and, in later stages, research and exports).
// Run:  npm run worker      (add --once to drain the queue and exit)
import "dotenv/config";
import { runWorker } from "@/worker";

await runWorker({ once: process.argv.includes("--once") });
process.exit(0);
