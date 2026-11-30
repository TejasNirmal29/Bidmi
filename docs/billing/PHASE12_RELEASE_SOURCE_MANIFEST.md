# Phase 12 Proposed Release Source Manifest

## Scope and release status

This manifest fingerprints the migration SQL present in the current working tree. It does not establish deployment history in any database. It is a proposed release inventory only; the checkout is not release-ready.

- Repository revision at inspection: `5ac9a39da5aa045d1e3a7ec76167725da3843f55`.
- Migration directories present: 80.
- Tracked migration SQL files: 67; staged or modified tracked SQL files: 0.
- Untracked migration directories: 13; these are not part of the current committed release source.
- Migration lock SHA-256: `99836963713b4f5b269ad49af0ed3d7b0b2e336115c2f92dc9ac683d139d0900`.
- Each listed SHA-256 is over the exact bytes of that directory's `migration.sql`.

A reviewer must approve the intended 13 untracked migration directories, reconcile them to the authoritative release commit, and regenerate this manifest from that clean release source before deployment. Historical migrations must not be renamed, reordered, rewritten, or removed.

## Migration manifest

| Migration | Git source state | migration.sql SHA-256 |
|---|---|---|
| `20260611042802_init` | tracked, unchanged | `d15071526d7532e001c426558c247b9c962b6ddb377f8aa67fa044dae1df6673` |
| `20260613120000_entity_counter_notification_fk` | tracked, unchanged | `bf6de860b7e45b645529ded84e96f30e0ba5a8a0375fdd072b4d3d37a13989e0` |
| `20260614120000_schema_v2_fields` | tracked, unchanged | `0bec60fde965f850e14c4416db5998c1489b48e18e1a0569cbbd73dd4a79c475` |
| `20260614130000_private_bidding_fields` | tracked, unchanged | `6dce07c9154cd07335b499d5f63971ce9cd7cb235e35f56d2f8e2a7a192fa1c7` |
| `20260614173336_private_bidding_fields` | tracked, unchanged | `11185ee892a46ceb94855b0076a8334dccb8bc0ecf7ae1ca88cfb520b83841a7` |
| `20260614180000_perf_indexes` | tracked, unchanged | `4eea3a348b8f3bf81e4028072a736ae4e2c44533ae91939a1e2ebbbc63f142df` |
| `20260614180000_rfq_document_requirements` | tracked, unchanged | `1ee997943f94b5b9880d0e1658f4877e7776a730b5267b5436fb3e20753bdc9c` |
| `20260614180000_user_mfa_platform_policy` | tracked, unchanged | `e76e555a977dd700680f2d7a3bc10d46f9c61b7c483e86b8f88936dce1ca18d1` |
| `20260614200000_enterprise_bid_rounds` | tracked, unchanged | `a74c45a85d97e69442b35dbd81704ceb1c79b5a95ae359c93f6d34d93d5ef5f8` |
| `20260614210000_vendor_profile_enterprise` | tracked, unchanged | `07fcf3380f7fa927f61bd2a7c8b4d39b5fe36ab5e06e58d86f10bdbbaf8c9e78` |
| `20260615120000_quotation_line_warranty` | tracked, unchanged | `bbde7f54cd5898ee71c2917cb852d3a2515544c75bd532344bc1a2e7e5e97e9b` |
| `20260615130000_bid_ranking_vendor_fk` | tracked, unchanged | `fbeded0db1bea7cc172a11f88656819bb145f0c1efa024233a8b0a79a22fafc6` |
| `20260615140000_vendor_evaluation_ranking` | tracked, unchanged | `fa744f14a16c77163cf0a23b24aad1b4446d71f29a138ae63d6e4ed14c218f28` |
| `20260616130000_deactivate_viewer_buyers` | tracked, unchanged | `ed640f532d7dd566c00b4ddb410986084cf75d523fd6e645dd5eb2647009be63` |
| `20260616140000_phase_b_bid_rounds_approvals` | tracked, unchanged | `732f500c1454df57695c05502c41a94d39ef9951b205a546cdcceed2f99983b8` |
| `20260813150000_add_vendor_filter_indexes` | tracked, unchanged | `e1a8703f585ea8d11977a18563a8263f4ee0cba6a35d9e22375e2ae65a3e8ffe` |
| `20260813220000_rfq_line_item_delete_fks` | tracked, unchanged | `e9e883c128e49f8b361df42e730edba3c6041797844e4a8d0dac46a44066c057` |
| `20260814120000_vendor_secondary_email` | tracked, unchanged | `2432d2b2d7784b28f4641cb75718da4c5ba0a6373f246f70e1db6104e233e477` |
| `20260814140000_platform_rfq_lists` | tracked, unchanged | `590805b467a408210ac9e3c3cfe030d3fef7f73a62aeba1cc6e7778ffb82c184` |
| `20260814150000_department_budgets` | tracked, unchanged | `c1f8263ce9447f981edd79691baac474bf1aabda62cdd5c261eb57dd6c134247` |
| `20260814160000_budget_scope_separate` | tracked, unchanged | `871f34c6606cd064dcf3372c4196518ed2d67b2138de4c39ad615a2713e2e9d2` |
| `20260814160000_department_categories` | tracked, unchanged | `871f34c6606cd064dcf3372c4196518ed2d67b2138de4c39ad615a2713e2e9d2` |
| `20260814170000_department_categories` | tracked, unchanged | `9649a60319e67e21412a0e6d13291e632ac5512f366d16c45f613e35d8cbb633` |
| `20260814180000_rfq_budget_amount` | tracked, unchanged | `70d8d4782a5a6ab82e449df3489c954824ab7337a60a4c0aabaa074f02879f30` |
| `20260814190000_rfq_leaderboard_enabled` | tracked, unchanged | `28d94041b77fc49d707cfe44e14864703d0574f2663061be5559627110d89e18` |
| `20260814200000_po_bill_ship_addresses` | tracked, unchanged | `82e374eae4357fadc219702713941c60992e9007d51fe8a484b0a5fdebb07543` |
| `20260814210000_po_pdf_legacy_branding` | tracked, unchanged | `a0d19e5568a0db9e98892a719be7b795615c9847b1148a95215e34e575c9c88c` |
| `20260814220000_po_approval_workflow` | tracked, unchanged | `03d4e187e3ffbf5f20a03423c553a9d74b79d164ee32e68588e65f1f10ecd855` |
| `20260815010000_po_terms_and_conditions` | tracked, unchanged | `ae86a3c15026a00de5f3343b9ea7207852c2c15faa02ded2d1d566c1906f7980` |
| `20260815020000_po_default_terms` | tracked, unchanged | `79159028e92fab3959fc17e58f784d653f00d57545885f4a96abaf4f166b5f3d` |
| `20260815030000_po_document_vendor_pack` | tracked, unchanged | `f178d8fe07c8b8a8700470be448a67909284ec06451f73a68e7abe619becdfb6` |
| `20260815140000_po_line_description_active_unique` | tracked, unchanged | `8fc8538fb8051de7bc5f2657efbd07c20dfd14731825c0482e52ac4c6e8ca499` |
| `20260817120000_drop_weighted_evaluation_scores` | tracked, unchanged | `a87ae3ecbd700cd40e1dfd5d1be06ef572b0b4bcf83cb856928914b6665910f6` |
| `20260817140000_drop_clarifications_open_negotiations` | tracked, unchanged | `46cac0e5d5322dd7f51c3464c9d07a75e2042c68390106adffef7df491baac5c` |
| `20260817180000_allow_negotiations_drop_timeline_api` | tracked, unchanged | `7fc1dfbaf5dd4e5061ea008c2db053aa530811bc672b31b9a37a34d35b01d452` |
| `20260817190000_live_bid_offers_minutes_terms` | tracked, unchanged | `abcb0fd1bfa7533b84a735416c77eff6388955fb6b31da3d29357093d941734e` |
| `20260818120000_bid_ranking_source_round` | tracked, unchanged | `b07e160b8e3828f1b87c35f992a6be9495d89bcfb0b245d5f22978f99a4736e7` |
| `20260818130000_leaderboard_visibility` | tracked, unchanged | `780697d34e02c39d5fbbe485f03343e58b03358e6cdb7305fd3b07acbc0a89ac` |
| `20260819120000_remove_bid_rounds` | tracked, unchanged | `c0ca227614044a52ce55f80df999c70afcf69a0ef245d44139ac72298556a5d0` |
| `20260819140000_price_revision_declined_status` | tracked, unchanged | `e06534db45e77dfba9e210ea68376662c44acb4298f7a9bfb952cb40144b2b45` |
| `20260819160000_budget_transactions` | tracked, unchanged | `7399c31e6d4fa22b98a5455388e6b4808cd819a0e3cc34cae4622cf682b6d588` |
| `20260819180000_company_address_fields` | tracked, unchanged | `7ad7aaa3307fdd6caa9116c88e9e02c08f4f3a89e1d761cb18349b2e0904b0b2` |
| `20260826120000_saas_tenancy_plans` | tracked, unchanged | `46ba98b6584a5776fdb1fb3a66c0d84791d644cc11b9f9ea7c685e78ceda66a2` |
| `20260827120000_isolation_hardening` | tracked, unchanged | `cef696302f97d552fac18fdccff6982cfd1a5c04c2230f974eb2134288db3988` |
| `20260827140000_cuid_to_uuid` | tracked, unchanged | `ff38b94485961d958a9d9b3311fbc5b8cf488f861ca90f4611bb0519bfd01ebe` |
| `20260827141000_audit_entity_uuid_sync` | tracked, unchanged | `f39842d13fa59c093f51fd1c1c0fd229bc945a543c08f4c30a9ffc601410c78f` |
| `20260831100540_scale_indexes` | tracked, unchanged | `8402ed31814ca69e7aade1413fdc1c8831eeb401375a47bf8d34571fba492b90` |
| `20260831101500_restore_price_revision_expiry_index` | tracked, unchanged | `a3470ffa370abde5bd89ac879d3ad057b7650b10d9f58932b58f03dbe518ccb8` |
| `20260902120000_bidding_timer_expires_at` | tracked, unchanged | `1d795a1a8de21d1dd7e4edc4c70e8f83723ae9ae56f883b4a6db10fec6282f36` |
| `20260902121000_password_reset_jti` | tracked, unchanged | `9d0080aee120de6e816c901575a9406ab24606cc50c619b2fe63c6d82ecb0fe3` |
| `20260902122000_pgcrypto_extension` | tracked, unchanged | `a998ed7d2ca6a2c1960eb31bbbcf8edd592713b31708efe7657ce5359ac73e0f` |
| `20260902130000_po_fk_setnull_submitted_by` | tracked, unchanged | `d905ab96ad494f064467d9b4d4995a20cfc6b62e9ba4a48f2db881cc1bcf1f3e` |
| `20260903120000_po_submitter_fks_spend_unique` | tracked, unchanged | `2f8092f6b2bde7a71d80f3df25c4f3b9cd42a05fb8dc6189e209cb289dfcfc8c` |
| `20260903140000_spend_unique_dedupe` | tracked, unchanged | `7d4a81f5a32b3e6591466e13fb35893640fb26db313dbfe179f61851c4fc23fa` |
| `20260907120000_vendor_supply_categories` | tracked, unchanged | `5af3b9cb01c6a1f888c3f44d8c93a84ec3a91475341cad465d79002562e1bf05` |
| `20260907123000_drop_vendor_supply_category` | tracked, unchanged | `2b699b1b006e2957e0bcfcf2b1f3503f217a578751584ab90e9d4a4eebdcc1ae` |
| `20260907140000_actor_user_fks` | tracked, unchanged | `bc89b23ad87798a3ded389b6ca6be0eb330f0d40b879c0a79da3742a0b7faa42` |
| `20260907141000_org_soft_delete_restrict` | tracked, unchanged | `69f07cba995d52342b80d080d93eec60ee2c23addb41bc8075d9a2cccc4b9ffc` |
| `20260907150000_org_company_website` | tracked, unchanged | `9a7186f932edd68a219fc56f747831c1137dc9399a036aac1778bb5acdf42f59` |
| `20260909120000_rfq_vendor_closing_reminder` | tracked, unchanged | `0eff9d770d8110f2f2e98f00142992e068f631fc061d9576c2b757ce87326dfe` |
| `20260909133000_rfq_vendor_closing_reminder_claim` | tracked, unchanged | `8c544683f987a50ae06751612192c36d4feb574c15e2f63ca41e914d6ef9fbcd` |
| `20261013120000_iravya_procurement` | tracked, unchanged | `1995e6d2aa91f10c87a1d6d87ada1d41ab1cb2ff9a524f40baed390c43ca1430` |
| `20261016120000_iravya_offer_privacy_and_messages` | tracked, unchanged | `8f28452a5e6d738799053dfffb3fc245a94640973ab311afccabf51fdcd3790d` |
| `20261016180000_iravya_webhook_replay_protection` | tracked, unchanged | `d4f6bd9de93ff74ca4d957ea1374018a8993baa2472324b878f232c3a9e52ab5` |
| `20261016190000_iravya_offer_tier_snapshot` | tracked, unchanged | `d1c47f7696d044ba75643b638a3491b31a361b6c8fa8c1bacb608c8e906f6836` |
| `20261017120000_iravya_subscription_sync_outbox` | tracked, unchanged | `809d176246c88dafeb1dbbd569cfd86a93e01bfaefc573f57d9187a6b209eac6` |
| `20261018120000_iravya_offer_attachment_publish_state` | tracked, unchanged | `45be44c2ee463383c2ef6eab1d626e1fa32796dfbf77e26e58ed5cd00df9a94e` |
| `20261019120000_platform_procurement_offer_controls` | untracked | `295a0327ebe731555d4955af95f0f74bb596967efc9dc816d21a758ba18d4ce9` |
| `20261019130000_bidmi_owned_procurement` | untracked | `264a92cf72a43b50f26be73d4a4082884ad7b4bde56d26dca96b499904512261` |
| `20261019160000_item_level_procurement_offers` | untracked | `ffc439e378469f68bad7efd5c6933bdbbd1952aaa0403f05aeac127a8bb4d27d` |
| `20261020120000_iravya_vendor_sourcing` | untracked | `f010f6d5e0023a2449a1b49755b37e2cc6fca340e22ff0810cbfbfbcaa669f32` |
| `20261020130000_iravya_vendor_gst` | untracked | `c4dfb6b6612788bfdcb8718d2d10afc9c6f54e6cd37a129314e24229e94816cb` |
| `20261020140000_iravya_vendor_isolation` | untracked | `555f27e1be822db17f190c007272275d418dad1087bda47c6a55b62d1386a1a9` |
| `20261020160000_iravya_vendor_directory_indexes` | untracked | `1df795d85b5acf2f88665ffee12c25d9d8c008079dce88449e323745086ec9e0` |
| `20261020170000_persistent_iravya_catalogs` | untracked | `3fd1dc2d157b295e4b8ff335e01d010c49cb45265ca64c5acba574345eae2dc4` |
| `20261023120000_iravya_vendor_name_visibility` | untracked | `bb05c4f038cd59ce6e6571c1fc7952eda0b1da41a83e1d78c791a99758a3b0aa` |
| `20261025120000_bidmi_core_billing` | untracked | `25999acb021095f193a862e8b195204978ebaab12e760d2d20cdaf3963fd89d6` |
| `20261025130000_billing_provider_operations_inbox_leases` | untracked | `e30f98b61db09930bde6b45a54e2530a4274eb8c3102778b8637bb600495fc60` |
| `20261026120000_billing_product_ownership` | untracked | `d7c30343e27599191837dbcb1a3111fc28a90eb0aab3f179debee0fad839d3a6` |
| `20261027120000_core_billing_lifecycle` | untracked | `59e3743097b1d30ea8064e0fe86a520f9bf991ca040c0ee38726c48cc2578a73` |
