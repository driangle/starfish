import { defineConfig } from "vitepress";

export default defineConfig({
  base: "/starfish/",
  title: "Starfish",
  description:
    "Transport-neutral realtime protocol for creative coding",

  // srcExclude removes files from VitePress's markdown *page* compilation
  // (they are not treated as site pages), without affecting the verbatim copy
  // of docs/public/.
  //   - internal/**: internal-only docs (e.g. competing-software positioning),
  //     never wired into the nav/sidebar below.
  //   - public/**: generated SDK API references live under docs/public/api/ and
  //     are served as static assets. Some generators (e.g. TypeDoc) emit .md
  //     files into their output; those must NOT be compiled as VitePress pages
  //     or the build fails on their raw HTML. They still ship as static files.
  srcExclude: ["internal/**", "public/**"],

  themeConfig: {
    nav: [
      { text: "Guide", link: "/guide/" },
      { text: "Cookbook", link: "/cookbook/" },
      { text: "Scenarios", link: "/scenarios/" },
      { text: "Reference", link: "/reference/" },
      {
        // Generated SDK API references live under docs/public/api/<lang>/ and
        // are served as static sites. They open in a new tab so the browser
        // navigates to them directly instead of VitePress's SPA router.
        text: "SDK API",
        items: [
          { text: "Overview", link: "/reference/sdk-api" },
          { text: "TypeScript", link: "/api/typescript/", target: "_blank" },
          { text: "Go", link: "/api/go/", target: "_blank" },
          { text: "Python", link: "/api/python/", target: "_blank" },
          { text: "Swift", link: "/api/swift/", target: "_blank" },
          { text: "JVM / Kotlin", link: "/api/jvm/", target: "_blank" },
        ],
      },
      { text: "Adapters", link: "/adapters/" },
      { text: "Bridge", link: "/bridge/" },
    ],

    sidebar: {
      "/guide/": [
        {
          text: "Getting Started",
          items: [
            { text: "Introduction", link: "/guide/" },
            { text: "Installation", link: "/guide/installation" },
            { text: "Quick Start", link: "/guide/quick-start" },
          ],
        },
        {
          text: "Essentials",
          items: [
            { text: "Projects", link: "/guide/projects" },
            { text: "Core Concepts", link: "/guide/core-concepts" },
            { text: "Configuration", link: "/guide/configuration" },
            { text: "Authentication", link: "/guide/authentication" },
            { text: "API Overview", link: "/guide/api-overview" },
          ],
        },
        {
          text: "In Depth",
          items: [
            { text: "Architecture", link: "/guide/architecture" },
            { text: "Common Workflows", link: "/guide/workflows" },
            { text: "Best Practices", link: "/guide/best-practices" },
            { text: "Troubleshooting", link: "/guide/troubleshooting" },
          ],
        },
      ],
      "/cookbook/": [
        {
          text: "Cookbook",
          items: [
            { text: "Overview", link: "/cookbook/" },
          ],
        },
        {
          text: "Getting Connected",
          items: [
            { text: "Automatic Reconnection", link: "/cookbook/auto-reconnect" },
            { text: "Connection State Changes", link: "/cookbook/connection-state" },
          ],
        },
        {
          text: "Sessions & Presence",
          items: [
            { text: "Track Who's Online", link: "/cookbook/presence" },
          ],
        },
        {
          text: "Messaging",
          items: [
            { text: "Publish/Subscribe", link: "/cookbook/pub-sub" },
            { text: "Reliable vs Unreliable", link: "/cookbook/reliable-vs-unreliable" },
            { text: "Targeted Messaging", link: "/cookbook/targeted-messaging" },
            { text: "Request/Reply Pattern", link: "/cookbook/request-reply" },
          ],
        },
        {
          text: "Matchmaking",
          items: [
            { text: "Matchmaking as a Policy", link: "/cookbook/matchmaking-as-policy" },
            { text: "Auto Pairing", link: "/cookbook/pool-auto-pairing" },
            { text: "Attribute Filtering", link: "/cookbook/pool-filtered-matching" },
            { text: "Delegated Matchmaker", link: "/cookbook/pool-delegated-matchmaker" },
            { text: "Re-pairing on Disconnect", link: "/cookbook/pool-repaired-on-disconnect" },
          ],
        },
        {
          text: "Data & State",
          items: [
            { text: "Shared State", link: "/cookbook/shared-state" },
          ],
        },
        {
          text: "Advanced",
          items: [
            { text: "Event Filtering", link: "/cookbook/event-filtering" },
            { text: "WebRTC Data Channels", link: "/cookbook/webrtc-data-channels" },
            { text: "Realtime Media", link: "/cookbook/realtime-media" },
          ],
        },
      ],
      "/scenarios/": [
        {
          text: "Scenarios",
          items: [
            { text: "Overview", link: "/scenarios/" },
            { text: "Constellation", link: "/scenarios/constellation" },
            { text: "Duet", link: "/scenarios/duet" },
            { text: "The Long Mural", link: "/scenarios/the-long-mural" },
            { text: "Chorus", link: "/scenarios/chorus" },
            { text: "Wander", link: "/scenarios/wander" },
          ],
        },
      ],
      "/reference/": [
        {
          text: "Reference",
          items: [
            { text: "Overview", link: "/reference/" },
            { text: "Project Provisioning API", link: "/reference/projects" },
            { text: "Pool Matchmaking API", link: "/reference/pool" },
            { text: "Realtime Media API", link: "/reference/media" },
          ],
        },
        {
          text: "SDK API Reference",
          items: [
            { text: "Overview", link: "/reference/sdk-api" },
            // Static generated sites — open in a new tab (see nav above).
            { text: "TypeScript", link: "/api/typescript/", target: "_blank" },
            { text: "Go", link: "/api/go/", target: "_blank" },
            { text: "Python", link: "/api/python/", target: "_blank" },
            { text: "Swift", link: "/api/swift/", target: "_blank" },
            { text: "JVM / Kotlin", link: "/api/jvm/", target: "_blank" },
            { text: "Conventions", link: "/reference/sdk-api-conventions" },
          ],
        },
      ],
      "/adapters/": [
        {
          text: "Adapters",
          items: [
            { text: "Overview", link: "/adapters/" },
          ],
        },
      ],
      "/bridge/": [
        {
          text: "Signal Bridge",
          items: [
            { text: "Overview", link: "/bridge/" },
          ],
        },
      ],
    },

    search: {
      provider: "local",
    },

    socialLinks: [
      { icon: "github", link: "https://github.com/driangle/starfish" },
    ],
  },
});
