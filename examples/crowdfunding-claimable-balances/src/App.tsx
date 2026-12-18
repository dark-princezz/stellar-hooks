import { CrowdfundingPage } from "./CrowdfundingPage";
import type { Campaign } from "./campaign";

const DAY = 24 * 60 * 60;

/**
 * Demo campaign. Set VITE_CAMPAIGN_OWNER to a testnet account you control to
 * try the owner flow; pledge from a different Freighter account.
 */
const campaign: Campaign = {
  id: "community-garden-2026",
  title: "Community Garden Solar Pump",
  description:
    "Help us install a solar-powered irrigation pump. Pledges are held in Stellar claimable balances: the organiser can only claim them after the deadline, and anything unclaimed can be reclaimed by its backer.",
  owner:
    (import.meta.env.VITE_CAMPAIGN_OWNER as string | undefined) ??
    "GCAMPAIGNOWNERPLACEHOLDERREPLACEWITHYOURTESTNETACCOUNTXXXXXX",
  asset: { type: "native" },
  goal: "5000",
  // Fixed at load time for the demo; real apps store this with the campaign.
  deadline: Math.floor(Date.now() / 1000) + 7 * DAY,
  claimWindowSeconds: 7 * DAY,
};

export function App() {
  return <CrowdfundingPage campaign={campaign} />;
}
