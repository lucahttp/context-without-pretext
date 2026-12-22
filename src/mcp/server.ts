#!/usr/bin/env node
import { errorMessage } from "../core/types.js";
import { startMcpServer } from "./app.js";

startMcpServer().catch((err) => {
  console.error(`[context-router] fatal: ${errorMessage(err)}`);
  process.exit(1);
});
