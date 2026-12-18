#!/usr/bin/env node
/**
 * Spike: a read-only MCP server over stdio (newline-delimited JSON-RPC 2.0).
 *
 * Tools: get_account_balances, read_contract.
 * It has NO signing or submitting code path: there is no secret-key handling, `read_contract`
 * only calls simulateTransaction, and its transactions are built from a throwaway key and never sent.
 */
import { Contract, Horizon, Keypair, Account, TransactionBuilder, nativeToScVal, scValToNative, Address, StrKey } from "@stellar/stellar-sdk";
import * as rpc from "@stellar/stellar-sdk/rpc";
import { createInterface } from "node:readline";

const NETWORKS = {
  testnet: {
    horizon: "https://horizon-testnet.stellar.org",
    rpc: "https://soroban-testnet.stellar.org",
    passphrase: "Test SDF Network ; September 2015",
  },
  mainnet: {
    horizon: "https://horizon.stellar.org",
    rpc: "https://mainnet.sorobanrpc.com",
    passphrase: "Public Global Stellar Network ; September 2015",
  },
};
const networkOf = (args) => {
  const n = NETWORKS[args.network ?? process.env.STELLAR_NETWORK ?? "testnet"];
  if (!n) throw new Error('network must be "testnet" or "mainnet"');
  return n;
};

const TOOLS = [
  {
    name: "get_account_balances",
    description: "Read the balances of a Stellar account (read-only).",
    inputSchema: {
      type: "object",
      properties: {
        address: { type: "string", description: "Account address (G...)" },
        network: { type: "string", enum: ["testnet", "mainnet"] },
      },
      required: ["address"],
    },
  },
  {
    name: "read_contract",
    description: "Simulate a read-only Soroban contract call and return the decoded result. Never submits.",
    inputSchema: {
      type: "object",
      properties: {
        contractId: { type: "string", description: "Contract address (C...)" },
        method: { type: "string" },
        args: {
          type: "array",
          description: 'Arguments. Strings starting with G or C that are valid addresses are sent as addresses; all else as native values.',
          items: {},
        },
        network: { type: "string", enum: ["testnet", "mainnet"] },
      },
      required: ["contractId", "method"],
    },
  },
];

const toScVal = (a) =>
  typeof a === "string" && (StrKey.isValidEd25519PublicKey(a) || StrKey.isValidContract(a))
    ? new Address(a).toScVal()
    : nativeToScVal(a);

const jsonSafe = (v) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x), 2);

async function callTool(name, args = {}) {
  const net = networkOf(args);
  if (name === "get_account_balances") {
    if (!StrKey.isValidEd25519PublicKey(args.address)) throw new Error("address must be a valid G... account");
    const account = await new Horizon.Server(net.horizon).loadAccount(args.address);
    return account.balances.map((b) => ({
      asset: b.asset_type === "native" ? "XLM" : `${b.asset_code}:${b.asset_issuer}`,
      balance: b.balance,
    }));
  }
  if (name === "read_contract") {
    if (!StrKey.isValidContract(args.contractId)) throw new Error("contractId must be a valid C... contract");
    const source = new Account(Keypair.random().publicKey(), "0");
    const tx = new TransactionBuilder(source, { fee: "100", networkPassphrase: net.passphrase })
      .addOperation(new Contract(args.contractId).call(args.method, ...(args.args ?? []).map(toScVal)))
      .setTimeout(30)
      .build();
    const sim = await new rpc.Server(net.rpc).simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new Error(`Simulation failed: ${sim.error}`);
    return sim.result ? scValToNative(sim.result.retval) : null;
  }
  throw new Error(`Unknown tool: ${name}`);
}

const send = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);

async function handle(req) {
  const { id, method, params } = req;
  if (id === undefined) return; // notifications (e.g. notifications/initialized) need no reply
  try {
    switch (method) {
      case "initialize":
        return send({
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: params?.protocolVersion ?? "2024-11-05",
            capabilities: { tools: {} },
            serverInfo: { name: "stellar-readonly", version: "0.0.0" },
          },
        });
      case "ping":
        return send({ jsonrpc: "2.0", id, result: {} });
      case "tools/list":
        return send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
      case "tools/call": {
        try {
          const out = await callTool(params?.name, params?.arguments);
          return send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: jsonSafe(out) }] } });
        } catch (e) {
          return send({ jsonrpc: "2.0", id, result: { isError: true, content: [{ type: "text", text: String(e.message ?? e) }] } });
        }
      }
      default:
        return send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (e) {
    send({ jsonrpc: "2.0", id, error: { code: -32603, message: String(e.message ?? e) } });
  }
}

createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line.trim()) return;
  let req;
  try {
    req = JSON.parse(line);
  } catch {
    return send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
  }
  void handle(req);
});
