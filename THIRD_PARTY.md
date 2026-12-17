# Upstream attribution

## Knowledge base diagnostics

The product study links to public [Cherry Studio RAG issues](https://github.com/CherryHQ/cherry-studio/issues?q=is%3Aissue%20label%3Arag). The issue summaries and categories are independent annotations created with Codex assistance. No Cherry Studio code, attachments, or customer documents are included. The three-page test PDF is a generated fixture.

The browser loads the following dependencies from this project's own static files, reproduced by `tools/vendor.mjs` with the versions in `package-lock.json`.

- [Mozilla PDF.js](https://github.com/mozilla/pdf.js) 6.5.438, [Apache 2.0](docs/pdfjs/LICENSE), with [Adobe CMaps](docs/pdfjs/cmaps/LICENSE), [Foxit fonts](docs/pdfjs/standard_fonts/LICENSE_FOXIT) and [Liberation fonts](docs/pdfjs/standard_fonts/LICENSE_LIBERATION).
- [Tesseract.js](https://github.com/naptha/tesseract.js) 7.0.0, [Apache 2.0](docs/ocr/LICENSE.md), and [Tesseract.js Core](https://github.com/naptha/tesseract.js-core), [Apache 2.0](docs/ocr/LICENSE). The upstream [worker notices](docs/ocr/worker.min.js.LICENSE.txt) and [runtime notice](docs/ocr/tesseract.min.js.LICENSE.txt) are included.
- The English and Simplified Chinese 4.0.0_best_int model binaries are from [naptha/tessdata](https://github.com/naptha/tessdata), [Apache 2.0](https://github.com/naptha/tessdata/blob/master/LICENSE). The npm distribution packages are @tesseract.js-data/eng and @tesseract.js-data/chi_sim, version 1.0.0.

## Customer service sandbox

This project adapts the OpenAI Agents SDK's customer service example at [`af9f721`](https://github.com/openai/openai-agents-python/blob/af9f7219785bd6dd4dcce589b75709c566eb178b/examples/customer_service/main.py). Copyright (c) 2025 OpenAI. The applicable MIT license is preserved in [LICENSE](LICENSE).

The example's triage-to-specialist handoff and context-aware tool pattern are used in `support_relay/live.py`. The SaaS scenarios, policy and SLA logic, approval interface, HTTP endpoints, and test fixtures were implemented for Support Relay.
