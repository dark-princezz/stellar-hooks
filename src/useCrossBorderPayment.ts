import { useCrossBorderPayment } from "@/hooks/useCrossBorderPayment";

export default function SendMoney() {
  const {
    createPayment,
    transaction,
    phase,
    error,
    isCreating,
    isTracking,
    isCompleted,
  } = useCrossBorderPayment({
    apiBaseUrl: process.env.NEXT_PUBLIC_API_URL,
    pollIntervalMs: 5000,
  });

  const handlePayment = async () => {
    try {
      await createPayment({
        anchorId: "nigeria-europe-anchor",
        recipientCountry: "DE",
        amount: "100",
        assetCode: "USDC",
        recipient: {
          name: "John Doe",
          bank_name: "Example Bank",
          account_number: "1234567890",
        },
      });
    } catch (err) {
      console.error("Payment creation failed:", err);
    }
  };

  return (
    <div>
      <h2>Cross-Border Payment</h2>

      <button
        onClick={handlePayment}
        disabled={isCreating || isTracking}
      >
        {isCreating ? "Creating Payment..." : "Send Money"}
      </button>

      {phase && <p>Payment status: {phase}</p>}

      {transaction && (
        <div>
          <p>Transaction ID: {transaction.id}</p>
          <p>Anchor status: {transaction.status}</p>

          {transaction.amount_out && (
            <p>Receiving amount: {transaction.amount_out}</p>
          )}

          {transaction.stellar_transaction_id && (
            <p>
              Stellar Transaction:
              {transaction.stellar_transaction_id}
            </p>
          )}
        </div>
      )}

      {isTracking && <p>Tracking payment progress...</p>}

      {isCompleted && (
        <p>Payment successfully completed!</p>
      )}

      {error && <p>Error: {error}</p>}
    </div>
  );
}
