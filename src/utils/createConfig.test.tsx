import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StellarHooksProvider, StellarProvider, useStellarContext } from "../context";
import { StellarConfigError, createConfig } from "./createConfig";
import type { StellarConfig } from "./createConfig";
import { NETWORK_CONFIGS } from "../types";

const customConfig = {
  network: "custom" as const,
  horizonUrl: "https://horizon.example.com",
  sorobanRpcUrl: "https://rpc.example.com",
  networkPassphrase: "Example Network ; 2024",
};

function HorizonProbe() {
  const { config, network } = useStellarContext();
  return <span>{`${network}|${config.horizonUrl}|${config.sorobanRpcUrl}`}</span>;
}

describe("createConfig", () => {
  it("defaults to testnet", () => {
    expect(createConfig().network).toBe("testnet");
    expect(createConfig({ network: "mainnet" }).network).toBe("mainnet");
  });

  it("accepts preset network configs", () => {
    const preset: StellarConfig = NETWORK_CONFIGS.testnet;
    expect(createConfig(preset).network).toBe("testnet");
  });

  it("infers a custom network from customConfig", () => {
    const config = createConfig({ customConfig });
    expect(config.network).toBe("custom");
    expect(config.customConfig).toMatchObject(customConfig);
  });

  it("lets endpoint overrides win over customConfig", () => {
    const config = createConfig({
      customConfig,
      horizonUrl: "https://override.example.com",
      networkPassphrase: "Override ; 2024",
    });
    expect(config.customConfig).toMatchObject({
      horizonUrl: "https://override.example.com",
      sorobanRpcUrl: customConfig.sorobanRpcUrl,
      networkPassphrase: "Override ; 2024",
    });
  });

  it("rejects a preset network combined with customConfig", () => {
    expect(() => createConfig({ network: "testnet", customConfig })).toThrow(StellarConfigError);
  });

  it("rejects incomplete custom networks", () => {
    expect(() => createConfig({ network: "custom", horizonUrl: "https://horizon.example.com" })).toThrow(
      /sorobanRpcUrl, networkPassphrase/,
    );
  });

  it("rejects invalid endpoint URLs", () => {
    expect(() => createConfig({ horizonUrl: "not-a-url" })).toThrow(StellarConfigError);
    expect(() => createConfig({ horizonUrls: ["ftp://example.com"] })).toThrow(StellarConfigError);
    expect(() => createConfig({ sorobanRpcFallbackUrls: ["https://ok.example.com", "nope"] })).toThrow(
      StellarConfigError,
    );
  });

  it("passes the config to the provider", () => {
    const config = createConfig({ customConfig });

    render(
      <StellarProvider config={config}>
        <HorizonProbe />
      </StellarProvider>,
    );

    expect(
      screen.getByText(`custom|${customConfig.horizonUrl}|${customConfig.sorobanRpcUrl}`),
    ).toBeTruthy();
  });

  it("lets provider props override the config", () => {
    const config = createConfig({ customConfig });

    render(
      <StellarHooksProvider config={config} horizonUrl="https://provider.example.com">
        <HorizonProbe />
      </StellarHooksProvider>,
    );

    expect(
      screen.getByText(`custom|https://provider.example.com|${customConfig.sorobanRpcUrl}`),
    ).toBeTruthy();
  });
});
