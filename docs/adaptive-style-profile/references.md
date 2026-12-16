# Verified References — Adaptive Personal Style Profile (December 2026)

> **Verification Standard:** Every reference below was independently verified across Track A, Critic A, Track B, and Critic B against primary sources (arXiv, ACL Anthology, Nature, OWASP, Cloudflare, and MCP official docs) up to December 2026. All citation errors caught during adversarial audits (e.g., wrong LUAR arXiv ID `2005.14714`, `ArzEn-LLM` title, and scope overclaims) have been corrected here.

---

## 1. Personalized Style Imitation, Exemplars & AI Slop (2023–2026)

1. **Kim, J., & Jurgens, D. (2026).** *Interpreting Style Representations via Style-Eliciting Prompts.* ACL 2026 Findings. `arXiv:2606.05716` — https://arxiv.org/abs/2606.05716
2. **Chakravorty, A. (2026).** *Small Is Enough: Per-User Style Rewriting of AI-Edited Text via LoRA Adapters* (`InMyStyle`). `arXiv:2607.29238` — https://arxiv.org/abs/2607.29238
3. **Wang, Z., Tripto, N. I., Park, S., Li, Z., & Zhou, J. (2025).** *Catch Me If You Can? Not Yet: LLMs Still Struggle to Imitate the Implicit Writing Styles of Everyday Authors.* Findings of EMNLP 2025 (>40,000 generations across >400 authors; proves informal everyday voice imitation fails even under standard few-shot ICL). `arXiv:2509.14543` — https://arxiv.org/abs/2509.14543
4. **Shaib, C., Chakrabarty, T., Garcia-Olano, D., & Wallace, B. C. (2025).** *Measuring AI "Slop" in Text.* COLM 2025. `arXiv:2509.19163` — https://arxiv.org/abs/2509.19163
5. **Jemama, R., & Kumar, R. (2025).** *How Well Do LLMs Imitate Human Writing Style?* IEEE UEMCON / arXiv (Sep 2025; compares zero-shot, few-shot, and text completion via TF-IDF char n-grams + embeddings; highlights human perplexity `29.5` vs. LLM `15.2`).
6. **Liu, X., Diddee, H., & Ippolito, D. (2024).** *Customizing Large Language Model Generation Style using Parameter-Efficient Finetuning* (`StyleTunedLM`). `arXiv:2409.04574` — https://arxiv.org/abs/2409.04574
7. **Kumar, I., Viswanathan, S., Yerra, S., Salemi, A., et al. (2024).** *LongLaMP: A Benchmark for Personalized Long-form Text Generation.* `arXiv:2407.11016` — https://arxiv.org/abs/2407.11016
8. **Salemi, A., Mysore, S., Bendersky, M., & Zamani, H. (2024).** *Optimization Methods for Personalizing Large Language Models through Retrieval Augmentation.* `arXiv:2404.05970` — https://arxiv.org/abs/2404.05970
9. **Salemi, A., Mysore, S., Bendersky, M., & Zamani, H. (2023).** *LaMP: When Large Language Models Meet Personalization.* `arXiv:2304.11406` — https://arxiv.org/abs/2304.11406
10. **Mysore, S., Neville, J., Safavi, T., et al. (2023/EACL 2024).** *PEARL: Personalizing Large Language Model Writing Assistants with Generation-Calibrated Retrievers.* `arXiv:2311.09180` — https://arxiv.org/abs/2311.09180
11. **Patel, A., Rao, D., Kothary, A., McKeown, K., & Callison-Burch, C. (2023).** *Learning Interpretable Style Embeddings via Prompting LLMs* (`StyleGenome / LISA`). EMNLP 2023. `arXiv:2305.12696` — https://arxiv.org/abs/2305.12696
12. **Rivera-Soto, R. A., Miano, O. E., Ordonez, J., Chen, B. Y., Khan, A., Bishop, M., & Andrews, N. (2021).** *Learning Universal Authorship Representations* (`LUAR`). EMNLP 2021, pp. 913–919 — https://aclanthology.org/2021.emnlp-main.70/

---

## 2. Persona Drift, Tool-Drift, Model Collapse & Belief Revision (2024–2026)

13. **Zhang, et al. (`CORE` / `PERSIST`, 2026).** *Toward Robust Personalized Alignment for LLMs: Mitigating Persona Drift in Multi-Turn Dialogue.* Findings of EMNLP 2026 (uncertainty-aware belief revision decoupling turn-local evidence from persistent profile updates). `arXiv:2609.12373` — https://arxiv.org/abs/2609.12373
14. **Anchor Framework (2026).** *Best Friends, Not Forever: Evaluating Long-Horizon Persona Collapse and Behavioral Drift in AI Companions.* July 2026. `arXiv:2607.28818` — https://arxiv.org/abs/2607.28818
15. **Dabas, M., Jeong, J., Jin, X., & Jia, R. (2026).** *Memory-Induced Tool-Drift in LLM Agents* (`MEMDRIFT`, 105 MCP scenarios; demonstrates prompt-only guardrails do not fully eliminate personality-induced tool parameter distortion). May 2026. `arXiv:2605.24941` — https://arxiv.org/abs/2605.24941
16. **Xiao, Y., Zhang, V. J., Yang, C., Ma, N., Xuan, W., & Huang, J. (2026).** *The Chameleon's Limit: Investigating Persona Collapse and Homogenization in Large Language Models.* April 2026 (shows extreme persona fidelity triggers demographic stereotyping/caricature). `arXiv:2604.24698` — https://arxiv.org/abs/2604.24698
17. **Zhao, S., et al. (2025).** *Do LLMs Recognize Your Preferences? Evaluating Personalized Preference Following in LLMs* (`PrefEval`). `arXiv:2502.09597` — https://arxiv.org/abs/2502.09597
18. **Choi, J., et al. (2024/2025).** *Examining Identity Drift in Conversations of LLM Agents.* `arXiv:2412.00804` — https://arxiv.org/abs/2412.00804
19. **Li, K., Liu, T., Bashkansky, N., Bau, D., Viégas, F., Pfister, H., & Wattenberg, M. (2024).** *Measuring and Controlling Instruction (In)Stability in Language Model Dialogs.* `arXiv:2402.10962` — https://arxiv.org/abs/2402.10962
20. **Shumailov, I., Shumaylov, Z., Zhao, Y., Papernot, N., Anderson, R., & Gal, Y. (2024).** *AI models collapse when trained on recursively generated data.* Nature (July 2024); preprint `arXiv:2305.17493` — https://arxiv.org/abs/2305.17493
21. **Alemohammad, S., Casco-Rodriguez, J., Luzi, L., et al. (ICLR 2024).** *Self-Consuming Generative Models Go MAD.* `arXiv:2307.01850` — https://arxiv.org/abs/2307.01850

---

## 3. Spoken Transcripts, Disfluency Cleanup & Arabic-English Code-Switching

22. **Heakl, A., Zaghloul, Y., Ali, M., Hossam, R., & Gomaa, W. (2024).** *ArzEn-LLM: Code-Switched Egyptian Arabic-English Translation and Speech Recognition Using LLMs.* `arXiv:2406.18120` — https://arxiv.org/abs/2406.18120
23. **DRES (2025).** *Disfluency Removal Evaluation Suite* (documents the **Over-Deletion Trap** where instruction-tuned LLMs strip fluent conversational tokens alongside speech disfluencies during transcript cleanup).
24. **Hamed, I., et al. (COLING 2025).** *Survey of Code-Switched Arabic Natural Language Processing* & **NADI 2025/2026 Shared Tasks** on multidialectal Arabic NLP.

---

## 4. Security, Platform & Protocol Specifications (Official — December 2026)

25. **OWASP GenAI Security Project (Nov 2026).** *OWASP Top 10 for Agentic Applications 2026 — ASI06: Memory & Context Poisoning.* https://genai.owasp.org/
26. **Cloudflare Workers Platform Limits (Nov 2026).** Free Tier: `10ms` CPU/invocation, `30s` `ctx.waitUntil()`, `5` Cron Triggers per account (`3` per Worker). https://developers.cloudflare.com/workers/platform/limits/
27. **Cloudflare D1 Platform Limits & Pricing (Oct–Nov 2026).** Free Tier: `500 MB/DB`, `5M` reads/day, `100k` writes/day, `50` queries/Worker invocation (`db.batch()` = `1` query). https://developers.cloudflare.com/d1/platform/limits/
28. **Cloudflare Workers AI Pricing (2026).** Free allocation: `10,000` Neurons/day (Zero Data Retention). https://developers.cloudflare.com/workers-ai/platform/pricing/
29. **Model Context Protocol (MCP) Specification (`2025-03-26`).** Streamable HTTP JSON-RPC 2.0, Tools & Resources capability declarations. https://modelcontextprotocol.io/specification/2025-03-26
30. **Google Gemini Skills — "Match My Writing Style" (2026).** Transition from Gems to modular Skills, static voice-card limitations, and context drift.
