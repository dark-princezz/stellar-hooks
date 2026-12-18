import { useState } from "react";
import { Address } from "@stellar/stellar-sdk";
import {
  StellarProvider,
  VestingTimeline,
  useFreighter,
  useSorobanContract,
  useSorobanRead,
} from "stellar-hooks";

/**
 * Assumed vesting contract interface (adapt to yours):
 *   get_schedule(beneficiary: Address) -> { total: i128, claimed: i128, start: u64, cliff: u64, end: u64 }
 *   claim(beneficiary: Address)
 */
interface Schedule {
  total: bigint;
  claimed: bigint;
  start: bigint;
  cliff: bigint;
  end: bigint;
}

function vestedAt(s: Schedule, now: bigint): bigint {
  if (now < s.cliff) return 0n;
  if (now >= s.end || s.end <= s.start) return s.total;
  return (s.total * (now - s.start)) / (s.end - s.start);
}

function ScheduleCard({ contractId, account }: { contractId: string; account: string }) {
  const { data, isLoading, error, refetch } = useSorobanRead<Schedule>(contractId, "get_schedule", [
    new Address(account).toScVal(),
  ]);
  const contract = useSorobanContract(contractId);

  if (isLoading) return <div className="card">Loading {contractId.slice(0, 8)}…</div>;
  if (error) return <div className="card error">{error.message}</div>;
  if (!data) return null;

  const now = BigInt(Math.floor(Date.now() / 1000));
  const claimable = vestedAt(data, now) - data.claimed;

  async function claim() {
    await contract.write("claim", [new Address(account).toScVal()]);
    await refetch(); // re-read the schedule so the timeline reflects what was just claimed
  }

  return (
    <div className="card">
      <h3>{contractId.slice(0, 8)}…{contractId.slice(-4)}</h3>
      <VestingTimeline
        total={data.total}
        claimed={data.claimed}
        start={Number(data.start)}
        cliff={Number(data.cliff)}
        end={Number(data.end)}
      />
      <button disabled={claimable <= 0n || contract.isLoading} onClick={() => void claim()}>
        {claimable > 0n ? `Claim ${claimable}` : "Nothing to claim"}
      </button>
      {contract.error && <p className="error">{contract.error.message}</p>}
    </div>
  );
}

function Dashboard() {
  const { publicKey, connect, isConnected } = useFreighter();
  const [input, setInput] = useState("");
  const [contracts, setContracts] = useState<string[]>([]);

  return (
    <main>
      <h1>Team token vesting</h1>
      {!isConnected ? (
        <button onClick={() => void connect()}>Connect Freighter</button>
      ) : (
        <p>Connected: {publicKey}</p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const id = input.trim();
          if (id && !contracts.includes(id)) setContracts([...contracts, id]);
          setInput("");
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Vesting contract ID (C...)"
          size={56}
        />
        <button type="submit">Add</button>
      </form>
      {publicKey &&
        contracts.map((id) => <ScheduleCard key={id} contractId={id} account={publicKey} />)}
    </main>
  );
}

export default function App() {
  return (
    <StellarProvider network="testnet">
      <Dashboard />
    </StellarProvider>
  );
}
