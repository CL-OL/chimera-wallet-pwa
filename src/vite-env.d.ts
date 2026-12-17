// eslint-disable-next-line spaced-comment
/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly BASE_URL: string
  readonly VITE_SENTRY_DSN?: string
  readonly VITE_ARK_SERVER?: string
  readonly VITE_DEV_NSEC?: string
  readonly VITE_DELEGATE_ENABLED?: string
  readonly VITE_DELEGATOR_URL?: string
  // Nostr relays for the encrypted backup, comma-separated (required)
  readonly VITE_NOSTR_RELAYS?: string
  // Relays backups used to be written to: only read, and copied from (optional)
  readonly VITE_NOSTR_LEGACY_RELAYS?: string
  // Chimera API
  readonly VITE_CHIMERA_API?: string
  // Arkade wrapped asset IDs (differ per environment)
  readonly VITE_ARKADE_ETH?: string
  readonly VITE_ARKADE_USDT?: string
  readonly VITE_ARKADE_TRX?: string
  readonly VITE_ARKADE_POL?: string
  readonly VITE_ARKADE_CEXT?: string
  // Verified asset registry overrides (default to the per-network tables in constants.ts)
  readonly VITE_ARKADE_ASSET_REGISTRY_URL?: string
  readonly VITE_CHIMERA_ASSET_REGISTRY_URL?: string
  // ramp-system API (fiat<->crypto on/off-ramp, gift cards)
  readonly VITE_RAMP_API?: string
  // Off-ramp — company Ark wallet where user funds are sent before payout
  readonly VITE_BANK_WITHDRAW_WALLET?: string
  // App URLs
  readonly VITE_GIFT_CARDS_URL?: string
  readonly VITE_GIFT_CARDS_BUY_URL?: string
  readonly VITE_GIFT_CARDS_REDEEM_URL?: string
  readonly VITE_CARD_RESERVATION_URL?: string
  readonly VITE_STATEMENT_URL?: string
  readonly VITE_REFERRAL_URL?: string
  // KYC/IDFlow URLs
  readonly VITE_KYC_WEBVIEW_URL?: string
  readonly VITE_KYC_API_URL?: string
  // ChatWoot
  readonly VITE_CHATWOOT_WEBSITE_TOKEN?: string
  readonly VITE_CHATWOOT_BASE_URL?: string
  // Third-party integrations
  readonly VITE_LENDASAT_IFRAME_URL?: string
  readonly VITE_LENDASWAP_IFRAME_URL?: string
  // TGE countdown (StakingBanner) — ISO date string; countdown is hidden if unset/invalid
  readonly VITE_TGE_DATE?: string
  // Wirex card/wallet integration feature flag ('true'|'false', no default)
  readonly VITE_WIREX_ENABLED?: string
  // @wirexapp/wpay-baas-sdk config — required only when VITE_WIREX_ENABLED is 'true'.
  // Client-visible (unlike WIREX_CLIENT_ID/SECRET, which are server-only — see api/wirex/).
  readonly VITE_WIREX_SDK_ENV?: string
  // Card top-up from Chimera balances ('true' to enable). Requires
  // VITE_WIREX_DEPOSIT_CHAIN: the Arkade Wrap chain id the payout lands on (Base).
  readonly VITE_WIREX_TOPUP_ENABLED?: string
  readonly VITE_WIREX_DEPOSIT_CHAIN?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

interface Navigator {
  standalone?: boolean
}

// Build-time constants injected by Vite
declare const __BUILD_TIME__: string
