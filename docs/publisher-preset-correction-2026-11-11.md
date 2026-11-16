# Publisher starter design correction

The five additional CMS gallery starters now cover NXB Sự thật publishing heritage, classic works, Stbook digital books, academic events and reading culture. All ten Puck starters use publisher-specific copy, the packaged NXB logo and real packaged book/event photography. Legacy starter IDs remain stable for compatibility; saved documents are never regenerated.

The gallery remains ten choices. Existing first-five design generation, published snapshots, connection code and UniFi policy are unchanged. No database migrations or template writes are involved. The live Mẫu 4 baseline is revision `deea09fd-bc46-4ede-a5b6-d4b90dd3efc9`, updated `2026-11-10T15:07:25.418Z`, layout SHA-256 `84e52ea6402ef3f07d6d4e9d50a7db41b730904c9b51f6791d20dcec71ca0788`.

Validation: 64 focused tests passed; typecheck and diff check passed. All ten designs rendered without horizontal overflow at 320px, 390px, 768px and 1440px. Screenshots use disk-only media interception and do not contact authentication/authorization APIs. Gallery thumbnails use desktop layouts to avoid cropping tall mobile screenshots. The browser production gallery smoke intercepts every API request and never creates or publishes a template.

Production release: frontend only, image `wifimarketing:publisher-presets-release-20261111`. Backend, controller, router and active grants are not restarted or mutated.

Post-deployment: production Portal and CMS HTTP 200; production browser rendered exactly ten gallery cards, the five new publisher names and zero JavaScript errors. The served Mẫu 7 thumbnail matched the local file SHA-256. Mẫu 4 revision, timestamp and layout hash matched the baseline after deployment; backend image remained `sha256:5ee1b5a5f18a11da9812fec47fd1762ae314f7f936c2122225e94186544eaed6`. Rollback frontend tag: `wifimarketing:before-publisher-redesign-20261111`.
